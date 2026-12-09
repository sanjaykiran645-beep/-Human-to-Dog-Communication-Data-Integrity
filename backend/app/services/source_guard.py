"""Conservative acoustic source screening; scores are rules, not calibrated probabilities."""

from __future__ import annotations

import math
import pickle
import threading
from pathlib import Path
from typing import Any

from ..config import ROOT
from ..ml.source_features import runtime_feature_vector


SOURCE_GUARD_VERSION = "acoustic-source-rules-v1"
HUMAN_IMITATION_THRESHOLD = 0.72
NON_CANINE_THRESHOLD = 0.70
_MODEL_LOCK = threading.Lock()
_MODEL_CACHE: dict[str, Any] | None = None


def _load_trained_model() -> dict[str, Any] | None:
    global _MODEL_CACHE
    if _MODEL_CACHE is not None:
        return _MODEL_CACHE or None
    with _MODEL_LOCK:
        if _MODEL_CACHE is not None:
            return _MODEL_CACHE or None
        candidates = [
            ROOT / "backend" / "app" / "ml" / "artifacts" / "source_guard_model.pkl",
            ROOT / "app" / "ml" / "artifacts" / "source_guard_model.pkl",
            ROOT / "models" / "source_guard_model.pkl",
        ]
        metrics_candidates = [
            ROOT / "backend" / "app" / "ml" / "artifacts" / "source_guard_metrics.json",
            ROOT / "app" / "ml" / "artifacts" / "source_guard_metrics.json",
            ROOT / "models" / "source_guard_metrics.json",
        ]
        model_path = next((path for path in candidates if path.exists()), None)
        if model_path is None:
            _MODEL_CACHE = {}
            return None
        try:
            with model_path.open("rb") as handle:
                bundle = pickle.load(handle)
            metrics_path = next((path for path in metrics_candidates if path.exists()), None)
            metrics = {}
            if metrics_path is not None:
                import json
                metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
            _MODEL_CACHE = {"bundle": bundle, "model_path": str(model_path), "metrics": metrics}
        except Exception:
            _MODEL_CACHE = {}
            return None
        return _MODEL_CACHE


def get_source_guard_runtime_status() -> dict[str, Any]:
    trained = _load_trained_model()
    if trained is None:
        return {
            "status": "Fallback",
            "detector": SOURCE_GUARD_VERSION,
            "calibration_status": "uncalibrated_rule_baseline",
            "evaluation": None,
        }
    return {
        "status": "Loaded",
        "detector": "acoustic-source-trained-v1",
        "calibration_status": "trained_group_split",
        "feature_version": trained["bundle"].get("feature_version"),
        "evaluation": trained["metrics"],
    }


def _number(features: dict[str, Any], key: str, default: float = 0.0) -> float:
    value = features.get(key, default)
    if isinstance(value, bool):
        return default
    try:
        result = float(value)
    except (TypeError, ValueError):
        return default
    return result if math.isfinite(result) else default


def _human_imitation_score(features: dict[str, Any]) -> tuple[float, list[str]]:
    f0 = _number(features, "f0_mean")
    voiced = _number(features, "voiced_ratio")
    hnr = _number(features, "hnr_db")
    f1 = _number(features, "formant_f1")
    f2 = _number(features, "formant_f2")
    f3 = _number(features, "formant_f3")
    dispersion = _number(features, "formant_dispersion")
    duration = _number(features, "duration")
    event_count = _number(features, "event_count")
    onset_rate = _number(features, "onset_rate")
    f0_cv = _number(features, "f0_cv")
    mfcc_delta = features.get("mfcc_delta_mean")

    score = 0.0
    indicators: list[str] = []
    if 75 <= f0 <= 600:
        score += 0.16
        indicators.append("fundamental frequency overlaps common human vocal ranges")
    if voiced >= 0.55 and hnr >= 3.0:
        score += 0.16
        indicators.append("voiced, harmonic structure is present")
    if 180 <= f1 <= 1200 and f2 >= f1 + 250 and f3 >= f2 + 250 and f3 <= 5000:
        score += 0.26
        indicators.append("ordered formant structure is consistent with a human vocal tract")
    if 400 <= dispersion <= 1900:
        score += 0.10
        indicators.append("formant spacing is within a human-like range")
    if duration >= 0.25 and 2 <= event_count <= 24 and 0.5 <= onset_rate <= 9.0:
        score += 0.15
        indicators.append("syllabic or repeated vocal timing is present")
    if 0.04 <= f0_cv <= 0.85:
        score += 0.08
        indicators.append("pitch varies across voiced frames")
    if isinstance(mfcc_delta, list) and mfcc_delta:
        try:
            mean_delta = sum(abs(float(item)) for item in mfcc_delta) / len(mfcc_delta)
        except (TypeError, ValueError):
            mean_delta = 0.0
        if math.isfinite(mean_delta) and mean_delta >= 0.18:
            score += 0.09
            indicators.append("cepstral features change across the recording")
    return round(min(1.0, score), 3), indicators


def _siren_score(features: dict[str, Any]) -> tuple[float, list[str]]:
    duration = _number(features, "duration")
    event_max = _number(features, "event_max_duration")
    active_ratio = _number(features, "active_duration_ratio")
    event_count = _number(features, "event_count")
    f0_span = _number(features, "f0_contour_span_hz", _number(features, "f0_range"))
    turns = _number(features, "f0_contour_turns")
    voiced = _number(features, "voiced_ratio")
    hnr = _number(features, "hnr_db")
    harmonic = _number(features, "harmonic_ratio")

    score = 0.0
    indicators: list[str] = []
    if duration >= 1.4 and event_max >= 1.1 and active_ratio >= 0.68 and event_count <= 4:
        score += 0.27
        indicators.append("sound is sustained with few interruptions")
    if voiced >= 0.62 and hnr >= 7.0 and harmonic >= 0.45:
        score += 0.25
        indicators.append("sound is strongly tonal and harmonic")
    if f0_span >= 170 and turns >= 1:
        score += 0.34
        indicators.append("fundamental-frequency contour contains a broad sweep and reversal")
    elif f0_span >= 260:
        score += 0.20
        indicators.append("fundamental frequency spans a broad range")
    return round(min(1.0, score), 3), indicators


def _mechanical_hum_score(features: dict[str, Any]) -> tuple[float, list[str]]:
    duration = _number(features, "duration")
    event_max = _number(features, "event_max_duration")
    event_count = _number(features, "event_count")
    active_ratio = _number(features, "active_duration_ratio")
    f0 = _number(features, "f0_mean")
    f0_cv = _number(features, "f0_cv")
    f0_range = _number(features, "f0_range")
    tonality = _number(features, "tonality_index")
    hnr = _number(features, "hnr_db")
    voiced = _number(features, "voiced_ratio")

    matches = (
        duration >= 1.5
        and event_max >= 1.2
        and event_count <= 2
        and active_ratio >= 0.72
        and 45 <= f0 <= 360
        and f0_cv <= 0.08
        and f0_range <= 55
        and tonality >= 28
        and hnr >= 9
        and voiced >= 0.65
    )
    if not matches:
        return 0.0, []
    return 0.74, [
        "long, stable low-frequency tone",
        "high tonality with little pitch movement",
    ]


def _noise_score(features: dict[str, Any]) -> tuple[float, list[str]]:
    duration = _number(features, "duration")
    flatness = _number(features, "flatness_mean")
    voiced = _number(features, "voiced_ratio")
    hnr = _number(features, "hnr_db")
    harmonic = _number(features, "harmonic_ratio")
    event_count = _number(features, "event_count")
    if duration < 0.35 or flatness < 0.22 or voiced > 0.12 or hnr > 1.0 or harmonic > 0.28:
        return 0.0, []
    score = 0.72 if event_count <= 2 else 0.62
    return score, [
        "broadband noise-like spectrum",
        "little stable voicing or harmonic structure",
    ]


def assess_audio_source(features: dict[str, Any]) -> dict[str, Any]:
    """Return explainable source flags without claiming source authentication."""
    trained = _load_trained_model()
    has_runtime_spectrum = isinstance(features.get("mfcc_mean"), list) and len(features.get("mfcc_mean") or []) >= 13
    if trained is not None and has_runtime_spectrum:
        try:
            pipeline = trained["bundle"]["pipeline"]
            vector = runtime_feature_vector(features).reshape(1, -1)
            predicted = str(pipeline.predict(vector)[0])
            probabilities = pipeline.predict_proba(vector)[0]
            class_labels = list(pipeline.classes_)
            confidence = float(max(probabilities)) if len(probabilities) else 0.0
            if confidence >= 0.55:
                if predicted in {"human_imitation", "human_speech"}:
                    source_type = "human_imitation"
                    is_human = True
                    is_non_canine = False
                    source_flags = ["trained_human_vocal", "suspected_human_imitation"]
                    message = "A trained source guard identified likely human vocalization or imitation. The recording was not classified as a dog vocalization."
                    human_score = confidence
                    non_canine_score = 0.0
                elif predicted == "siren_or_noise":
                    source_type = "non_canine"
                    is_human = False
                    is_non_canine = True
                    source_flags = ["trained_non_canine", "siren_or_noise"]
                    message = "A trained source guard identified siren, noise, or another non-canine source. The recording was not classified as a dog vocalization."
                    human_score = 0.0
                    non_canine_score = confidence
                else:
                    source_type = "canine"
                    is_human = False
                    is_non_canine = False
                    source_flags = []
                    message = "The trained source guard did not reject this clip as human imitation or non-canine. Source authentication is not guaranteed."
                    human_score = 0.0
                    non_canine_score = 0.0
                result = {
                    "detector": "acoustic-source-trained-v1",
                    "calibration_status": "trained_group_split",
                    "scores_are_probabilities": True,
                    "source_type": source_type,
                    "is_human_imitation": is_human,
                    "human_imitation_detected": is_human,
                    "human_imitation_score": round(human_score, 4),
                    "non_canine_score": round(non_canine_score, 4),
                    "predicted_source": predicted,
                    "model_confidence": round(confidence, 4),
                    "model_class_probabilities": {
                        str(label): round(float(prob), 4)
                        for label, prob in zip(class_labels, probabilities)
                    },
                    "flagged": is_human or is_non_canine,
                    "flags": source_flags,
                    "indicators": ["trained spectral, pitch, harmonic, and temporal feature classification"],
                    "message": message,
                    "trained_model": {
                        "status": "Loaded",
                        "model_path": trained["model_path"],
                        "feature_version": trained["bundle"].get("feature_version"),
                        "evaluation": trained["metrics"],
                    },
                }
                return result
        except Exception:
            pass
    human_score, human_indicators = _human_imitation_score(features)
    siren_score, siren_indicators = _siren_score(features)
    hum_score, hum_indicators = _mechanical_hum_score(features)
    noise_score, noise_indicators = _noise_score(features)
    non_canine_score = max(siren_score, hum_score, noise_score)

    is_human_imitation = human_score >= HUMAN_IMITATION_THRESHOLD
    is_non_canine = non_canine_score >= NON_CANINE_THRESHOLD
    if is_human_imitation and human_score >= non_canine_score:
        source_type = "human_imitation"
        flags = ["suspected_human_imitation"]
        indicators = human_indicators
        message = (
            "This recording has human-vocal cues and may be a human imitation or speech. "
            "It was not treated as a confirmed dog vocalization."
        )
    elif is_non_canine:
        source_type = "non_canine"
        flags = ["suspected_non_canine"]
        indicators = max(
            ((siren_score, siren_indicators), (hum_score, hum_indicators), (noise_score, noise_indicators)),
            key=lambda item: item[0],
        )[1]
        if siren_score >= NON_CANINE_THRESHOLD:
            flags.append("siren_like_sweep")
            message = (
                "A sustained tonal sweep or siren-like pattern was detected. "
                "The recording was not classified as a dog vocalization."
            )
        elif hum_score >= NON_CANINE_THRESHOLD:
            flags.append("mechanical_hum")
            message = "A stable mechanical-hum-like tone was detected; no dog vocalization label was produced."
        else:
            flags.append("broadband_noise")
            message = "The audio is noise-like with insufficient vocal evidence; no dog vocalization label was produced."
    else:
        source_type = "unverified"
        flags = []
        indicators = []
        message = (
            "No strong human-imitation or non-canine warning was produced. "
            "This acoustic screening does not authenticate a genuine dog source."
        )

    return {
        "detector": SOURCE_GUARD_VERSION,
        "calibration_status": "uncalibrated_rule_baseline",
        "scores_are_probabilities": False,
        "source_type": source_type,
        "is_human_imitation": is_human_imitation,
        "human_imitation_detected": is_human_imitation,
        "human_imitation_score": human_score,
        "non_canine_score": round(non_canine_score, 3),
        "siren_score": siren_score,
        "mechanical_hum_score": hum_score,
        "noise_score": noise_score,
        "flagged": is_human_imitation or is_non_canine,
        "flags": flags,
        "indicators": indicators,
        "message": message,
        "trained_model": {
            "status": "Fallback",
            "model_path": None,
            "feature_version": None,
            "evaluation": None,
        },
    }
