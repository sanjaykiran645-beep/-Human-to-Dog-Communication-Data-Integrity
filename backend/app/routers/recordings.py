"""Audio upload, analysis, history, and authorized media access."""

from __future__ import annotations

from datetime import datetime, timezone
from collections import defaultdict
import hashlib
import json
import logging
import tempfile
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import BEHAVIOR_MODEL_VERSION, MODEL_VERSION, models
from ..config import MAX_UPLOAD_BYTES
from ..db import get_db
from ..deps import get_current_user, limit_analyze
from ..services import audit, storage
from ..services.audio import AudioError, write_and_decode
from ..services.behavior import estimate_behavior
from ..services.breed_intelligence import resolve_breed_intelligence
from ..services.explain import explain
from ..services.features import extract_features
from ..services.inference import predict_vocalization
from ..services.scenario_intelligence import evaluate_acoustic_scenario
from ..services.source_guard import SOURCE_GUARD_VERSION, assess_audio_source
from ..services.spectrogram import SpectrogramError, compute_spectrogram_from_file
from ..services.viz import ensure_plots, write_plots

log = logging.getLogger("caninesense.recordings")

router = APIRouter(prefix="/api", tags=["recordings"])


def _dog_or_none(db: Session, user: models.User, dog_id: str | None) -> models.Dog | None:
    if not dog_id:
        return None
    dog = db.get(models.Dog, dog_id)
    if dog is None or dog.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dog not found")
    return dog


def _recording_owned(db: Session, user: models.User, recording_id: str) -> models.Recording:
    rec = db.get(models.Recording, recording_id)
    if rec is None or rec.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recording not found")
    return rec


def _dog_profile_summary(dog: models.Dog | None, intel: dict | None = None) -> dict:
    if dog is None and intel is None:
        return {
            "name": "Active Companion",
            "breed": "Mixed Canine",
            "sex": "unknown",
        }
    resolved = intel or resolve_breed_intelligence(
        breed=dog.breed if dog else None,
        weight_kg=dog.weight_kg if dog else None,
        age_years=dog.age_years if dog else None,
        fetch_remote=False,
        sex=dog.sex if dog else "unknown",
    )
    return {
        "id": dog.id if dog else None,
        "name": dog.name if dog else "Active Companion",
        "breed": resolved.get("canonical_breed") or (dog.breed if dog and dog.breed else "Canine"),
        "sex": (dog.sex if dog and dog.sex else "unknown"),
        "avatar_url": dog.avatar_url if dog else None,
        "breed_photo_key": dog.breed_photo_key if dog else None,
        "intelligence_tier": resolved.get("intelligence_tier"),
        "intelligence_rank": resolved.get("intelligence_rank"),
        "temperament": ", ".join((resolved.get("temperament") or [])[:4]),
        "clinical_notes": resolved.get("clinical_notes", ""),
    }


def _serialize_recording(
    rec: models.Recording,
    analysis: models.Analysis | None = None,
    dog: models.Dog | None = None,
) -> dict:
    out = {
        "id": rec.id,
        "dog_id": rec.dog_id,
        "original_filename": rec.original_filename,
        "duration_sec": rec.duration_sec,
        "sample_rate": rec.sample_rate,
        "channels": rec.channels,
        "sha256": rec.sha256,
        "file_size": rec.file_size,
        "quality_status": rec.quality_status,
        "quality": json.loads(rec.quality_json or "{}"),
        "source": rec.source,
        "created_at": rec.created_at.isoformat() if rec.created_at else None,
        "has_analysis": analysis is not None,
        "media_urls": {
            "processed": f"/api/recordings/{rec.id}/media/processed",
            "original": f"/api/recordings/{rec.id}/media/original",
            "waveform": f"/api/recordings/{rec.id}/media/waveform",
            "spectrogram": f"/api/recordings/{rec.id}/media/spectrogram",
            "spectrogram_data": f"/api/recordings/{rec.id}/spectrogram-data",
        },
    }
    if dog is not None:
        out["dog_profile"] = _dog_profile_summary(dog)
    if analysis:
        out["analysis"] = _serialize_analysis(analysis)
        source_guard = out["analysis"].get("source_guard") or {}
        out["source_type"] = source_guard.get("source_type", "unverified")
        out["is_human_imitation"] = bool(source_guard.get("is_human_imitation", False))
        out["human_imitation_detected"] = bool(source_guard.get("human_imitation_detected", False))
        out["human_imitation_score"] = float(source_guard.get("human_imitation_score", 0.0))
    return out


def _serialize_analysis(a: models.Analysis) -> dict:
    behavior = json.loads(a.behavior_json or "{}")
    explanation = json.loads(a.explanation_json or "{}")
    source_guard = explanation.get("source_guard") or {
        "detector": SOURCE_GUARD_VERSION,
        "calibration_status": "not_available_for_legacy_analysis",
        "source_type": "unverified",
        "is_human_imitation": False,
        "human_imitation_detected": False,
        "human_imitation_score": 0.0,
        "flagged": False,
        "flags": [],
        "indicators": [],
        "message": "Source screening was not available when this recording was analyzed.",
    }
    out = {
        "id": a.id,
        "recording_id": a.recording_id,
        "dog_id": a.dog_id,
        "model_version": a.model_version,
        "behavior_model_version": a.behavior_model_version,
        "vocalization": a.vocalization,
        "confidence": a.confidence,
        "model_probability": a.model_probability,
        "quality_factor": a.quality_factor,
        "confidence_basis": a.confidence_basis or "legacy_unvalidated",
        "abstained": a.abstained,
        "probabilities": json.loads(a.probabilities_json or "{}"),
        "alternatives": json.loads(a.alternatives_json or "[]"),
        "features": json.loads(a.features_json or "{}"),
        "behavior": behavior,
        "explanation": explanation,
        "source_guard": source_guard,
        "source_type": source_guard.get("source_type", "unverified"),
        "is_human_imitation": bool(source_guard.get("is_human_imitation", False)),
        "human_imitation_detected": bool(source_guard.get("human_imitation_detected", False)),
        "human_imitation_score": float(source_guard.get("human_imitation_score", 0.0)),
        "limitations": json.loads(a.limitations_json or "[]"),
        "scientific_validation_status": (
            "promoted_supervised_candidate"
            if a.confidence_basis == "supervised_model_probability_adjusted_for_signal_quality"
            else "unvalidated_heuristic"
        ),
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }
    if isinstance(behavior, dict) and behavior.get("scenario"):
        out["scenario"] = behavior["scenario"]
    return out


def _dog_personal_f0_baseline(db: Session | None, dog: models.Dog | None) -> tuple[float | None, float | None]:
    """Compute an individual dog's historical mean and std F0 (Hz) across saved analyses."""
    if db is None or dog is None:
        return None, None
    import math

    rows = list(db.scalars(select(models.Analysis).where(models.Analysis.dog_id == dog.id)))
    f0s: list[float] = []
    for a in rows:
        try:
            feats = json.loads(a.features_json or "{}")
            val = feats.get("f0_mean")
            if val is not None:
                fv = float(val)
                if math.isfinite(fv) and fv > 0:
                    f0s.append(fv)
        except Exception:
            log.warning("Skipping corrupt features_json while computing F0 baseline for analysis %s", a.id, exc_info=True)
    if not f0s:
        return None, None
    mean_f0 = sum(f0s) / len(f0s)
    std_f0 = math.sqrt(sum((x - mean_f0) ** 2 for x in f0s) / len(f0s)) if len(f0s) >= 2 else 25.0
    return round(mean_f0, 1), round(std_f0, 1)


def run_analysis_pipeline(
    y,
    sr: int,
    quality: dict,
    dog: models.Dog | None,
    db: Session | None = None,
) -> dict:
    features = extract_features(y, sr)
    snr_db, hnr_db, clipping_ratio = _compute_real_snr_and_hnr(y, sr)
    features["snr_db"] = snr_db
    features["hnr"] = hnr_db
    features["clipping_ratio"] = clipping_ratio
    source_guard = assess_audio_source(features)
    if source_guard["flagged"]:
        classification = {
            "vocalization": "unknown",
            "confidence": 0.0,
            "model_probability": None,
            "quality_factor": 0.0,
            "confidence_basis": "source_guard_rule_score_not_probability",
            "abstained": True,
            "abstain_reason": source_guard["message"],
            "probabilities": {},
            "alternatives": [],
            "model_version": MODEL_VERSION,
            "scientific_validation_status": "source_guard_abstention",
        }
    else:
        classification_quality = quality
        canine_probabilities = source_guard.get("model_class_probabilities") or {}
        if (
            quality.get("status") == "reject"
            and quality.get("reasons") == ["More than 92% of the recording is silence."]
            and source_guard.get("predicted_source") == "canine"
            and float(canine_probabilities.get("canine", 0.0)) >= 0.80
            and int(features.get("event_count") or 0) > 0
            and float(quality.get("rms") or 0.0) >= 0.005
        ):
            classification_quality = {**quality, "status": "poor"}
            classification = predict_vocalization(features, classification_quality)
            classification["quality_override_note"] = (
                "A strong trained canine-source prediction and detected vocal event allowed classification "
                "despite long leading or trailing silence; confidence was reduced."
            )
        else:
            classification = predict_vocalization(features, classification_quality)
    dog_dict = None
    if dog is not None:
        personal_mean_f0, personal_std_f0 = _dog_personal_f0_baseline(db, dog)
        dog_dict = {
            "weight_kg": dog.weight_kg,
            "breed": dog.breed,
            "sex": dog.sex,
            "age_years": dog.age_years,
            "name": dog.name,
            "breed_intelligence": resolve_breed_intelligence(
                dog.breed,
                dog.weight_kg,
                dog.age_years,
                fetch_remote=False,
                sex=dog.sex,
            ),
            "personal_f0_mean_hz": personal_mean_f0,
            "personal_f0_std_hz": personal_std_f0,
        }
    behavior = estimate_behavior(features, classification, dog_dict)
    behavior["scenario"] = evaluate_acoustic_scenario(features, classification, dog_dict)
    explanation = explain(features, quality, classification, behavior)
    explanation["source_guard"] = source_guard
    if classification.get("quality_override_note"):
        explanation["classification_quality_note"] = classification["quality_override_note"]
    if source_guard["flagged"]:
        explanation["summary"] = source_guard["message"]
        explanation["plain_language"] = source_guard["message"]
        explanation["why_this_class"] = "Source screening flagged this recording before vocalization classification."
        explanation["limitations"].append(
            "Source screening is an uncalibrated acoustic-rule baseline; it can flag or miss human and environmental sounds."
        )
    return {
        "features": features,
        "classification": classification,
        "behavior": behavior,
        "explanation": explanation,
        "source_guard": source_guard,
    }


@router.post("/recordings/source-check")
def quick_source_check(
    request: Request,
    request_file: UploadFile = File(..., alias="file"),
    source: str = Form(default="microphone"),
    user: models.User = Depends(get_current_user),
) -> dict:
    """Run the same acoustic source gate on a temporary upload without saving a recording."""
    limit_analyze(request)
    filename = request_file.filename or "source-check.webm"
    data = request_file.file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit",
        )
    if not _validate_audio_magic_bytes(data):
        raise HTTPException(
            status_code=400,
            detail="Unsupported or unrecognized audio payload.",
        )

    with tempfile.TemporaryDirectory(prefix="caninesense-source-check-") as temp_dir:
        root = Path(temp_dir)
        try:
            meta = write_and_decode(data, root / "original.audio", root / "processed.wav", filename)
        except AudioError as exc:
            raise HTTPException(status_code=400, detail=str(exc), headers={"X-Error-Code": exc.code}) from exc
        features = extract_features(meta["y"], meta["sr"])
        guard = assess_audio_source(features)

    return {
        "status": "checked",
        "input_source": source if source in {"microphone", "upload"} else "upload",
        "duration_sec": meta["duration"],
        "quality": meta["quality"],
        "source_guard": guard,
    }


@router.post("/recordings/analyze")
def analyze_recording(
    request: Request,
    request_file: UploadFile = File(..., alias="file"),
    dog_id: str | None = Form(default=None),
    source: str = Form(default="upload"),
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    limit_analyze(request)
    return _analyze_impl(request_file, dog_id, source, user, db)


def _analyze_impl(upload: UploadFile, dog_id: str | None, source: str, user: models.User, db: Session) -> dict:
    dog = _dog_or_none(db, user, dog_id)
    filename = upload.filename or "recording.webm"
    data = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit",
        )
    if not _validate_audio_magic_bytes(data):
        raise HTTPException(
            status_code=400,
            detail="Unsupported or unrecognized binary payload; upload a valid WAV, MP3, M4A, OGG, FLAC, or WEBM file.",
        )
    storage.enforce_user_quota(user.id, len(data))

    rec_id = str(uuid.uuid4())
    folder = storage.recording_dir(user.id, rec_id)
    ext = storage.safe_ext(filename) or ".bin"
    original_path = folder / f"original{ext}"
    processed_path = folder / "processed.wav"
    wave_path = folder / "waveform.png"
    spec_path = folder / "spectrogram.png"

    try:
        meta = write_and_decode(data, original_path, processed_path, filename)
    except AudioError as exc:
        storage.delete_recording_tree(user.id, rec_id)
        raise HTTPException(status_code=400, detail=str(exc), headers={"X-Error-Code": exc.code}) from exc
    except Exception as exc:
        storage.delete_recording_tree(user.id, rec_id)
        raise HTTPException(status_code=400, detail="Could not process this audio file.") from exc

    y, sr = meta["y"], meta["sr"]
    quality = meta["quality"]
    try:
        write_plots(y, sr, wave_path, spec_path)
        result = run_analysis_pipeline(y, sr, quality, dog, db=db)
    except Exception as exc:
        storage.delete_recording_tree(user.id, rec_id)
        raise HTTPException(status_code=500, detail="Analysis failed. The recording was not saved.") from exc

    try:
        # Durable backends: every recording artifact must be in the bucket before the DB row exists.
        storage.persist_tree(folder)
    except Exception:
        storage.delete_recording_tree(user.id, rec_id)
        raise

    try:
        rec = models.Recording(
            id=rec_id,
            user_id=user.id,
            dog_id=dog.id if dog else None,
            original_filename=Path(filename).name[:260],
            original_path=storage.rel(original_path),
            processed_path=storage.rel(processed_path),
            spectrogram_path=storage.rel(spec_path),
            waveform_path=storage.rel(wave_path),
            content_type=upload.content_type or "application/octet-stream",
            sha256=hashlib.sha256(data).hexdigest(),
            file_size=len(data),
            duration_sec=meta["duration"],
            sample_rate=sr,
            channels=1,
            quality_status=quality.get("status", "ok"),
            quality_json=json.dumps(quality),
            source=source if source in {"upload", "microphone", "dog_response"} else "upload",
        )
        db.add(rec)
        db.flush()

        clf = result["classification"]
        analysis = models.Analysis(
            id=str(uuid.uuid4()),
            user_id=user.id,
            recording_id=rec.id,
            dog_id=rec.dog_id,
            model_version=clf.get("model_version", MODEL_VERSION),
            behavior_model_version=result["behavior"].get("model_version", BEHAVIOR_MODEL_VERSION),
            vocalization=clf["vocalization"],
            confidence=float(clf["confidence"]),
            model_probability=clf.get("model_probability"),
            quality_factor=clf.get("quality_factor"),
            confidence_basis=clf.get("confidence_basis", "unvalidated_heuristic"),
            abstained=bool(clf["abstained"]),
            probabilities_json=json.dumps(clf.get("probabilities") or {}),
            alternatives_json=json.dumps(clf.get("alternatives") or []),
            features_json=json.dumps(_jsonable(result["features"])),
            behavior_json=json.dumps(result["behavior"]),
            explanation_json=json.dumps(result["explanation"]),
            limitations_json=json.dumps(result["explanation"].get("limitations") or []),
        )
        db.add(analysis)
        db.flush()
        audit.log(db, action="recording.analyze", entity="recording", user_id=user.id, entity_id=rec.id)
        db.commit()
    except Exception as exc:
        db.rollback()
        storage.delete_recording_tree(user.id, rec_id)
        raise HTTPException(status_code=500, detail="Could not persist analysis record.") from exc

    return _serialize_recording(rec, analysis, dog=dog)


@router.get("/recordings")
def list_recordings(
    dog_id: str | None = None,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    stmt = (
        select(models.Recording)
        .options(selectinload(models.Recording.analysis))
        .where(models.Recording.user_id == user.id)
    )
    if dog_id:
        _dog_or_none(db, user, dog_id)
        stmt = stmt.where(models.Recording.dog_id == dog_id)
    recs = list(db.scalars(stmt.order_by(models.Recording.created_at.desc()).limit(200)))
    dog_ids = {rec.dog_id for rec in recs if rec.dog_id}
    dogs_by_id = (
        {d.id: d for d in db.scalars(select(models.Dog).where(models.Dog.id.in_(dog_ids)))}
        if dog_ids
        else {}
    )
    return [_serialize_recording(rec, rec.analysis, dog=dogs_by_id.get(rec.dog_id)) for rec in recs]


class AnnotationIn(BaseModel):
    reviewer_id: str | None = None
    vocalization_label: str
    context_label: str = ""
    uncertain_classification: bool = False
    multiple_vocalizations: bool = False
    non_canine_sound: bool = False
    poor_recording_quality: bool = False
    context_unavailable: bool = False
    insufficient_evidence: bool = False
    notes: str = ""


CANONICAL_6_CLASSES = ("bark", "growl", "whine", "howl", "yip", "unknown")


def _compute_cohens_kappa_across_recordings(recs: list[models.Recording]) -> dict:
    """
    Compute observed agreement, chance agreement, and Cohen's kappa across dual-annotated recordings
    with 95% confidence intervals, sample size auditing, PABAK, and explicit disagreement reporting.
    """
    import math

    pairs: list[tuple[str, str]] = []
    pair_details: list[dict] = []
    user_ids_involved: set[str] = set()
    disagreements: list[dict] = []
    class_counts: dict[str, int] = defaultdict(int)

    for r in recs:
        try:
            q = json.loads(r.quality_json or "{}")
        except Exception:
            q = {}
        raw_anns = q.get("independent_annotations") or []
        seen_reviewers: set[str] = set()
        distinct: list[dict] = []
        for a in raw_anns:
            rid = str(a.get("reviewer_id") or a.get("reviewer_user_id") or "").strip()
            lbl = str(a.get("canonical_label") or a.get("vocalization_label") or "").strip().lower()
            if lbl not in CANONICAL_6_CLASSES:
                lbl = "unknown"
            if rid and lbl and rid not in seen_reviewers:
                seen_reviewers.add(rid)
                distinct.append(a)
                class_counts[lbl] += 1
                if a.get("reviewer_user_id"):
                    user_ids_involved.add(str(a["reviewer_user_id"]))

        if len(distinct) >= 2:
            lbl1 = str(distinct[0].get("canonical_label") or distinct[0].get("vocalization_label") or "").strip().lower()
            lbl2 = str(distinct[1].get("canonical_label") or distinct[1].get("vocalization_label") or "").strip().lower()
            if lbl1 not in CANONICAL_6_CLASSES:
                lbl1 = "unknown"
            if lbl2 not in CANONICAL_6_CLASSES:
                lbl2 = "unknown"
            pairs.append((lbl1, lbl2))
            pair_info = {
                "recording_id": r.id,
                "reviewer_1": distinct[0].get("reviewer_id"),
                "label_1": lbl1,
                "reviewer_2": distinct[1].get("reviewer_id"),
                "label_2": lbl2,
                "concordant": lbl1 == lbl2,
            }
            pair_details.append(pair_info)
            if lbl1 != lbl2:
                disagreements.append(pair_info)

    n = len(pairs)
    if n == 0:
        return {
            "total_dual_annotated": 0,
            "observed_agreement": 0.0,
            "expected_agreement": 0.0,
            "cohens_kappa": 0.0,
            "consensus_status": "insufficient_dual_annotations",
            "pabak": 0.0,
            "confidence_interval_95": [0.0, 0.0],
            "sample_size_assessment": "insufficient_dual_annotations",
            "reviewer_independence_status": "no_annotations",
            "class_distribution": dict(class_counts),
            "disagreements_count": 0,
            "disagreement_cases": [],
        }

    p_o = sum(1 for y1, y2 in pairs if y1 == y2) / n
    labels = {y for pair in pairs for y in pair}
    p_e = sum(
        (sum(1 for y1, _ in pairs if y1 == c) / n)
        * (sum(1 for _, y2 in pairs if y2 == c) / n)
        for c in labels
    )
    if 1.0 - p_e < 1e-9:
        kappa = 1.0 if p_o >= 1.0 - 1e-9 else 0.0
    else:
        kappa = (p_o - p_e) / (1.0 - p_e)

    # Prevalence-Adjusted Bias-Adjusted Kappa (PABAK = 2*P_o - 1)
    pabak = round(2.0 * p_o - 1.0, 4)

    # Standard Error of Cohen's Kappa: SE_kappa = sqrt(P_o * (1 - P_o) / (N * (1 - P_e)^2))
    denom = max(1e-6, 1.0 - p_e)
    se_var = (p_o * (1.0 - p_o)) / max(1, n * (denom ** 2))
    se_kappa = math.sqrt(max(0.0, se_var)) if n >= 2 else 0.0
    ci_lower = round(max(-1.0, kappa - 1.96 * se_kappa), 4)
    ci_upper = round(min(1.0, kappa + 1.96 * se_kappa), 4)

    # Sample size assessment: N < 30 is statistically underpowered for inter-rater reliability
    if n < 30:
        sample_size_assessment = (
            f"statistically_unreliable_small_sample (N={n} < 30 minimum). "
            f"Confidence intervals [{ci_lower}, {ci_upper}] are wide."
        )
    else:
        sample_size_assessment = f"adequate_sample_size (N={n} >= 30)"

    # Class prevalence imbalance warning
    max_prevalence = max(class_counts.values()) / max(1, sum(class_counts.values())) if class_counts else 0.0
    prevalence_warning = None
    if max_prevalence > 0.60:
        prevalence_warning = (
            f"Severe class prevalence skew detected ({round(max_prevalence * 100, 1)}% dominant class). "
            f"P_e is elevated, which depresses raw Cohen's kappa. Refer to PABAK ({pabak}) alongside raw kappa."
        )

    # Reviewer independence status
    if len(user_ids_involved) > 1:
        reviewer_independence_status = "independently_authenticated_reviewers"
    else:
        reviewer_independence_status = "unverified_single_account_simulation"

    if kappa >= 0.80:
        consensus_status = "strong_consensus"
    elif kappa >= 0.60:
        consensus_status = "moderate_consensus"
    else:
        consensus_status = "weak_or_divergent"

    return {
        "total_dual_annotated": n,
        "observed_agreement": round(p_o, 4),
        "expected_agreement": round(p_e, 4),
        "cohens_kappa": round(kappa, 4),
        "pabak": pabak,
        "standard_error": round(se_kappa, 4),
        "confidence_interval_95": [ci_lower, ci_upper],
        "sample_size_assessment": sample_size_assessment,
        "reviewer_independence_status": reviewer_independence_status,
        "prevalence_warning": prevalence_warning,
        "consensus_status": consensus_status,
        "class_distribution": dict(class_counts),
        "disagreements_count": len(disagreements),
        "disagreement_cases": disagreements,
    }


@router.get("/recordings/annotations/consensus")
def get_annotations_consensus(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    recs = list(db.scalars(select(models.Recording).where(models.Recording.user_id == user.id)))
    return _compute_cohens_kappa_across_recordings(recs)


@router.post("/recordings/{recording_id}/annotations")
def add_recording_annotation(
    recording_id: str,
    payload: AnnotationIn,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rec = _recording_owned(db, user, recording_id)
    reviewer_id = (payload.reviewer_id or user.id).strip()
    vocal_label = payload.vocalization_label.strip().lower()
    if not reviewer_id or not vocal_label:
        raise HTTPException(status_code=400, detail="reviewer_id and vocalization_label are required.")

    # Canonical 6-class normalization
    if vocal_label in CANONICAL_6_CLASSES:
        canonical_label = vocal_label
    elif payload.non_canine_sound or payload.insufficient_evidence:
        canonical_label = "unknown"
    else:
        canonical_label = "unknown"

    q = json.loads(rec.quality_json or "{}")
    anns: list[dict] = list(q.get("independent_annotations") or [])
    
    # Audit trail: ensure a reviewer can only update their own prior annotation; cannot overwrite other reviewers
    entry = {
        "annotation_id": str(uuid.uuid4()),
        "annotation_version": "2.0",
        "reviewer_id": reviewer_id,
        "reviewer_user_id": user.id,
        "reviewer_email": user.email,
        "vocalization_label": vocal_label,
        "canonical_label": canonical_label,
        "context_label": payload.context_label.strip().lower(),
        "uncertain_classification": bool(payload.uncertain_classification),
        "multiple_vocalizations": bool(payload.multiple_vocalizations),
        "non_canine_sound": bool(payload.non_canine_sound),
        "poor_recording_quality": bool(payload.poor_recording_quality),
        "context_unavailable": bool(payload.context_unavailable),
        "insufficient_evidence": bool(payload.insufficient_evidence),
        "notes": payload.notes.strip(),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "is_owner_authored": rec.user_id == user.id,
    }

    # Replace existing entry for this specific reviewer_id, preserving all other independent reviewers
    anns = [a for a in anns if str(a.get("reviewer_id") or "").strip() != reviewer_id] + [entry]
    q["independent_annotations"] = anns
    if len(anns) >= 2:
        labels = [str(a.get("canonical_label") or a.get("vocalization_label")).lower() for a in anns]
        label_pairs = [(labels[i], labels[j]) for i in range(len(labels)) for j in range(i + 1, len(labels))]
        pairwise_agree = sum(1 for a, b in label_pairs if a == b) / len(label_pairs)
        q["pairwise_agreement"] = round(pairwise_agree, 4)
        q["consensus_label"] = labels[0] if pairwise_agree == 1.0 else "disputed"

    rec.quality_json = json.dumps(q)
    db.add(rec)
    db.commit()

    all_recs = list(db.scalars(select(models.Recording).where(models.Recording.user_id == user.id)))
    consensus = _compute_cohens_kappa_across_recordings(all_recs)
    return {
        "recording_id": rec.id,
        "annotations": anns,
        "pairwise_agreement": q.get("pairwise_agreement"),
        "consensus_label": q.get("consensus_label"),
        "corpus_consensus": consensus,
    }


@router.get("/recordings/{recording_id}")
def get_recording(
    recording_id: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rec = _recording_owned(db, user, recording_id)
    analysis = db.scalar(select(models.Analysis).where(models.Analysis.recording_id == rec.id))
    return _serialize_recording(rec, analysis)


@router.delete("/recordings/{recording_id}")
def delete_recording(
    recording_id: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rec = _recording_owned(db, user, recording_id)
    # Durable backends: purge remote objects first so a bucket failure surfaces (503) and can be retried.
    storage.purge_remote_recording_tree(user.id, recording_id)
    db.query(models.DogResponse).filter(
        models.DogResponse.recording_id == rec.id,
        models.DogResponse.user_id == user.id,
    ).delete()
    db.query(models.Analysis).filter(
        models.Analysis.recording_id == rec.id,
        models.Analysis.user_id == user.id,
    ).delete()
    db.delete(rec)
    audit.log(db, action="recording.delete", entity="recording", user_id=user.id, entity_id=recording_id)
    db.commit()
    storage.delete_recording_tree(user.id, recording_id, include_remote=False)
    return {"ok": True}


def _media(user: models.User, rec: models.Recording, kind: str) -> FileResponse:
    mapping = {
        "original": rec.original_path,
        "processed": rec.processed_path,
        "spectrogram": rec.spectrogram_path,
        "waveform": rec.waveform_path,
    }
    stored = mapping.get(kind)
    if not stored:
        raise HTTPException(status_code=404, detail="Media not found")
    try:
        path = storage.resolve_owned(user.id, stored)
    except PermissionError:
        raise HTTPException(status_code=403, detail="Forbidden") from None
    except FileNotFoundError:
        # If waveform or spectrogram PNG is missing but processed.wav exists, regenerate plots atomically
        if kind in {"spectrogram", "waveform"} and rec.processed_path:
            try:
                proc_path = storage.resolve_owned(user.id, rec.processed_path)
                wave_p = proc_path.parent / "waveform.png"
                spec_p = proc_path.parent / "spectrogram.png"
                ensure_plots(proc_path, wave_p, spec_p)
                storage.persist_files(wave_p, spec_p)
                path = storage.resolve_owned(user.id, stored)
            except Exception:
                raise HTTPException(status_code=404, detail="Media not found") from None
        else:
            raise HTTPException(status_code=404, detail="Media not found") from None
    media_types = {
        "original": rec.content_type or "application/octet-stream",
        "processed": "audio/wav",
        "spectrogram": "image/png",
        "waveform": "image/png",
    }
    return FileResponse(path, media_type=media_types[kind], filename=path.name)


@router.get("/recordings/{recording_id}/media/{kind}")
def get_media(
    recording_id: str,
    kind: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if kind not in {"original", "processed", "spectrogram", "waveform"}:
        raise HTTPException(status_code=404, detail="Unknown media kind")
    rec = _recording_owned(db, user, recording_id)
    return _media(user, rec, kind)


@router.get("/recordings/{recording_id}/spectrogram-data")
def get_recording_spectrogram_data(
    recording_id: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    rec = _recording_owned(db, user, recording_id)
    if not rec.processed_path:
        raise HTTPException(status_code=404, detail="Processed audio not found")
    try:
        proc_path = storage.resolve_owned(user.id, rec.processed_path)
        return compute_spectrogram_from_file(proc_path)
    except PermissionError:
        raise HTTPException(status_code=403, detail="Forbidden") from None
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Processed audio not found") from None
    except SpectrogramError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _jsonable(obj):
    if isinstance(obj, dict):
        return {k: _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_jsonable(v) for v in obj]
    if isinstance(obj, (float, int, str, bool)) or obj is None:
        return obj
    try:
        return float(obj)
    except Exception:
        return str(obj)


def _validate_audio_magic_bytes(data: bytes) -> bool:
    """Strict allowlist: accepts only recognized audio container headers and rejects arbitrary binaries."""
    if len(data) < 12:
        return False
    # Reject executables, scripts, markup, archives, PDFs
    if data.startswith((b"MZ", b"#!/", b"\x7fELF", b"%PDF-", b"PK\x03\x04")):
        return False
    lower_head = data[:512].lower()
    if b"<script" in lower_head or b"<!doctype" in lower_head or b"<html" in lower_head or b"<?php" in lower_head:
        return False
    h = data[:16]
    # RIFF/WAVE
    if h.startswith(b"RIFF") and h[8:12] == b"WAVE":
        return True
    # MP3 with ID3 tag or MPEG-1/2 Layer III frame sync
    if h.startswith(b"ID3") or (h[0] == 0xFF and (h[1] & 0xE0) == 0xE0):
        return True
    # Ogg, FLAC, WebM/EBML
    if h.startswith((b"OggS", b"fLaC", b"\x1a\x45\xdf\xa3")):
        return True
    # ISO BMFF (M4A / MP4 audio)
    if h[4:8] == b"ftyp":
        return True
    return False


def _compute_real_snr_and_hnr(arr, sr: int) -> tuple[float, float, float]:
    """Compute empirical frame-percentile SNR (dB), autocorrelation HNR (dB), and clipping ratio from PCM."""
    import numpy as np

    if arr.size < 32:
        return 12.0, 6.0, 0.0
    x = np.asarray(arr, dtype=np.float64)
    clipping_ratio = round(float(np.mean(np.abs(x) >= 0.99)), 4)

    # Frame RMS (25 ms frames, 12.5 ms hop)
    frame_len = max(32, int(0.025 * sr))
    hop = max(16, frame_len // 2)
    if x.size >= frame_len:
        n_frames = 1 + (x.size - frame_len) // hop
        frames = np.lib.stride_tricks.as_strided(
            x,
            shape=(n_frames, frame_len),
            strides=(x.strides[0] * hop, x.strides[0]),
        )
        frame_rms = np.sqrt(np.mean(frames ** 2, axis=1))
        p90 = float(np.percentile(frame_rms, 90))
        p10 = float(np.percentile(frame_rms, 10))
    else:
        rms_all = float(np.sqrt(np.mean(x ** 2)))
        p90, p10 = rms_all, rms_all * 0.25
    snr_db = round(float(20.0 * np.log10((p90 + 1e-7) / (p10 + 1e-7))), 1)

    # Normalized autocorrelation peak r_max in lag range [sr/980, sr/80]
    seg = x[: min(x.size, int(sr * 1.5))]
    seg = seg - float(np.mean(seg))
    energy = float(np.dot(seg, seg))
    min_lag = max(1, int(sr / 980))
    max_lag = min(seg.size - 1, max(min_lag + 1, int(sr / 80)))
    if energy > 1e-12 and max_lag > min_lag:
        n_fft = 1 << (2 * seg.size - 1).bit_length()
        spec = np.fft.rfft(seg, n=n_fft)
        acf = np.fft.irfft(spec * np.conj(spec), n=n_fft)[: seg.size] / energy
        r_max = float(np.max(acf[min_lag : max_lag + 1]))
        r_max = float(np.clip(r_max, 0.05, 0.99))
    else:
        r_max = 0.5
    hnr_db = round(float(10.0 * np.log10(max(r_max, 0.05) / max(1.0 - r_max, 0.01))), 1)
    return snr_db, hnr_db, clipping_ratio


@router.post("/recordings/quick-analyze")
def quick_analyze_recording(
    request: Request,
    request_file: UploadFile = File(..., alias="file"),
    dog_id: str | None = Form(default=None),
    source: str = Form(default="upload"),
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Compatibility alias routed directly through the full Engine A pipeline, quotas, and media storage."""
    limit_analyze(request)
    return _analyze_impl(request_file, dog_id, source, user, db)
