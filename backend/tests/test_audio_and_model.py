from pathlib import Path

import numpy as np

from app.services.audio import AudioError, assess_quality, preprocess
from app.services.behavior import estimate_behavior
from app.services.classifier import classify
from app.services.explain import explain
from app.services.features import extract_features, feature_vector
from app.services.intent import interpret
from app.services.synthesis import synthesize
from tests.conftest import auth_header, write_bursts, write_tone


def test_silence_rejected():
    y = np.zeros(22050, dtype=np.float32)
    q = assess_quality(y, 22050)
    assert q["status"] == "reject"


def test_preprocess_mono_resample():
    y = np.stack([np.ones(8000), np.zeros(8000)], axis=1).astype(np.float32)
    out, meta = preprocess(y, 8000)
    assert out.ndim == 1
    assert meta["target_sr"] == 22050
    assert out.size > 8000


def test_howl_like_tone_not_random():
    sr = 22050
    t = np.arange(int(sr * 2.5)) / sr
    f0 = 420 + 80 * np.sin(2 * np.pi * 0.4 * t)
    y = 0.2 * np.sin(2 * np.pi * f0 * t).astype(np.float32)
    feats = extract_features(y, sr)
    result = classify(feats, {"status": "ok"})
    # A long tonal signal should not be called a yip.
    assert result["vocalization"] != "yip"
    assert feats["duration"] > 2.0


def test_feature_vectors_keep_v3_model_compatibility():
    sr = 22050
    time = np.arange(sr, dtype=np.float32) / sr
    features = extract_features((0.2 * np.sin(2 * np.pi * 420 * time)).astype(np.float32), sr)
    assert feature_vector(features, "v3_307d_yamnet").shape == (307,)
    assert feature_vector(features, "v4_bioacoustic").shape[0] > 307


def test_burst_sequence_not_howl():
    sr = 22050
    rng = np.random.default_rng(2)
    pieces = []
    for _ in range(5):
        n = int(0.14 * sr)
        burst = rng.normal(0, 1, n).astype(np.float32)
        env = np.exp(-np.linspace(0, 4, n))
        pieces.append(burst * env * 0.6)
        pieces.append(np.zeros(int(0.2 * sr), dtype=np.float32))
    y = np.concatenate(pieces)
    feats = extract_features(y, sr)
    result = classify(feats, {"status": "ok"})
    assert result["vocalization"] != "howl"


def test_unknown_on_reject_quality():
    feats = extract_features(np.zeros(22050, dtype=np.float32), 22050)
    result = classify(feats, {"status": "reject", "reasons": ["silent"]})
    assert result["abstained"] is True
    assert result["vocalization"] == "unknown"


def test_engine_a_missing_invalid_and_event_free_abstention():
    # 1. Missing measurements
    r_missing = classify({}, {"status": "ok"})
    assert r_missing["abstained"] is True
    assert r_missing["vocalization"] == "unknown"

    # 2. Invalid (NaN / Inf) measurements
    r_nan = classify(
        {
            "duration": 1.0,
            "rms": float("nan"),
            "centroid_mean": 1000.0,
            "flatness_mean": 0.1,
            "zcr_mean": 0.05,
            "event_count": 2,
        },
        {"status": "ok"},
    )
    assert r_nan["abstained"] is True
    assert r_nan["vocalization"] == "unknown"

    # 3. No detected events (event_count == 0)
    r_no_events = classify(
        {
            "duration": 1.0,
            "rms": 0.05,
            "centroid_mean": 1000.0,
            "flatness_mean": 0.1,
            "zcr_mean": 0.05,
            "event_count": 0,
        },
        {"status": "ok"},
    )
    assert r_no_events["abstained"] is True
    assert r_no_events["vocalization"] == "unknown"
    assert "event" in (r_no_events["abstain_reason"] or "").lower()

    # 4. Explain reports unavailable measurements honestly
    expl = explain(
        {"duration": 1.0, "rms": 0.05, "f0_mean": 0.0, "event_count": 0},
        {"status": "ok"},
        r_no_events,
        {"context": "insufficient_evidence", "insufficient_evidence": True},
    )
    f0_ev = next(e for e in expl["acoustic_evidence"] if e["feature"] == "f0_mean")
    assert f0_ev["available"] is False
    assert f0_ev["value"] == "Unavailable"


def test_behavior_abstention_has_no_affect_claim():
    behavior = estimate_behavior(
        {"duration": 1.0, "rms": 0.05, "f0_mean": 500.0},
        {"vocalization": "unknown", "confidence": 0.0, "abstained": True},
    )
    assert behavior["context"] == "insufficient_evidence"
    assert behavior["insufficient_evidence"] is True
    assert behavior["valence"] is None
    assert behavior["valence_label"] == "undetermined"
    assert "acoustic_dimensions" in behavior
    assert "profile_calibration" in behavior


def test_behavior_profile_calibration_and_guidance():
    behavior = estimate_behavior(
        {
            "duration": 1.2,
            "rms": 0.11,
            "f0_mean": 420.0,
            "f0_cv": 0.12,
            "onset_rate": 4.2,
            "event_mean_duration": 0.20,
            "flatness_mean": 0.08,
            "hnr_db": 12.0,
            "am_roughness": 0.05,
            "pulse_cv": 0.10,
        },
        {"vocalization": "bark", "confidence": 0.72, "abstained": False},
        {"breed": "Pug", "weight_kg": 8.0, "age_years": 4.0, "sex": "male"},
    )
    assert behavior["context"] == "alert_vigilance"
    assert behavior["legacy_context"] == "alerting_or_warning"
    assert behavior["valence_score"] is not None
    assert behavior["body_language_cues"]
    assert behavior["owner_guidance"]
    assert behavior["veterinary_guidance"]
    assert behavior["acoustic_dimensions"]["f0_mean_hz"] == 420.0
    assert behavior["profile_calibration"]["breed"] == "Pug"
    assert behavior["profile_calibration"]["brachycephalic_profile"] is True
    assert behavior["profile_calibration"]["expected_formants_hz"]


def test_intent_come_and_ambiguous():
    one = interpret("come here")
    assert one["intent"] == "come"
    assert one["mapping"]["status"] == "experimental"
    amb = interpret("come here and stay and play")
    assert amb["intent"] == "ambiguous"
    assert amb["needs_clarification"] is True


def test_synth_is_finite_and_distinct():
    lengths = {}
    for name in ("bark", "howl", "yip", "growl"):
        y, params = synthesize(name)
        assert np.isfinite(y).all()
        assert y.size > 100
        assert params["synthetic"] is True
        lengths[name] = y.size
    assert lengths["howl"] > lengths["yip"] * 4


def test_analyze_endpoint_real_inference_and_media(client, user_a, tmp_path):
    wav = write_bursts(tmp_path / "x.wav")
    with wav.open("rb") as fh:
        res = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["token"]),
            files={"file": ("x.wav", fh, "audio/wav")},
        )
    assert res.status_code == 200, res.text
    body = res.json()
    rec_id = body["id"]
    assert "analysis" in body
    analysis = body["analysis"]
    assert analysis["model_version"]
    assert analysis["confidence_basis"]
    assert 0.0 <= analysis["quality_factor"] <= 1.0
    assert analysis["model_probability"] is None or 0.0 <= analysis["model_probability"] <= 1.0
    assert analysis["scientific_validation_status"] == "unvalidated_heuristic"
    assert analysis["vocalization"] in {
        "bark",
        "growl",
        "whine",
        "howl",
        "yip",
        "grunt",
        "other",
        "unknown",
    }
    assert "limitations" in analysis
    assert analysis["explanation"]["acoustic_evidence"]

    # Immediate follow-up media & spectrogram-data fetches must succeed (200 OK)
    for kind in ("waveform", "spectrogram", "processed", "original"):
        m = client.get(f"/api/recordings/{rec_id}/media/{kind}", headers=auth_header(user_a["token"]))
        assert m.status_code == 200, f"media/{kind} failed: {m.text}"
    sd = client.get(f"/api/recordings/{rec_id}/spectrogram-data", headers=auth_header(user_a["token"]))
    assert sd.status_code == 200
    assert sd.json()["valid"] is True

    # Reflects whether a verified >= 90% dog-independent promoted candidate is loaded.
    from app.services.inference import is_accuracy_target_met

    health = client.get("/api/health").json()
    assert health["accuracy_target_met"] is is_accuracy_target_met()
    assert health["model_artifact_status"] in {"Loaded", "Fallback"}
    assert health["active_model"]
    assert health["inference_latency_ms"] is None or health["inference_latency_ms"] >= 0
    assert health["inference_count"] >= 0


def test_inference_runtime_latency_is_measured(monkeypatch):
    import time
    import app.services.inference as inference

    class TimedModel:
        name = "timed-test-model"

        def predict(self, features, quality=None):
            time.sleep(0.002)
            return {"vocalization": "bark"}

    monkeypatch.setattr(inference, "PRODUCTION", TimedModel())
    inference.reset_inference_runtime_metrics()
    try:
        assert inference.predict_vocalization({})["vocalization"] == "bark"
        metrics = inference.get_inference_runtime_metrics()
        assert metrics["model_artifact_status"] == "Loaded"
        assert metrics["active_model"] == "timed-test-model"
        assert metrics["inference_count"] == 1
        assert metrics["inference_latency_ms"] >= 2.0
    finally:
        inference.reset_inference_runtime_metrics()


def test_unsupported_upload(client, user_a, tmp_path):
    p = tmp_path / "x.txt"
    p.write_text("not audio")
    with p.open("rb") as fh:
        res = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["token"]),
            files={"file": ("x.txt", fh, "text/plain")},
        )
    assert res.status_code == 400


def test_high_freq_toy_squeak_classified_other():
    sr = 22050
    t = np.arange(int(sr * 0.9)) / sr
    y = (0.35 * np.sin(2 * np.pi * 4200 * t) + 0.25 * np.sin(2 * np.pi * 6400 * t)).astype(np.float32)
    feats = extract_features(y, sr)
    clean = classify(feats, {"status": "ok", "snr_db": 30.0, "clipping_ratio": 0.0})
    poor = classify(feats, {"status": "poor", "snr_db": 0.0, "clipping_ratio": 0.1})
    result = clean
    assert result["vocalization"] == "other"
    assert poor["quality_factor"] < clean["quality_factor"]
    assert poor["model_probability"] == clean["model_probability"]
    assert poor["confidence"] < clean["confidence"]


def test_long_bark_train_not_howl():
    sr = 22050
    y, _ = synthesize("bark", sr=sr, duration_sec=4.5)
    feats = extract_features(y, sr)
    result = classify(feats, {"status": "ok"})
    assert result["vocalization"] == "bark"


def test_batch3_ml_validation_card_excludes_unannotated_and_trials_paginated(client, user_a, tmp_path):
    from app.ml.evaluate import evaluate_dog_independent_generalization

    hdr = auth_header(user_a["token"])
    wav = write_bursts(tmp_path / "unannotated.wav")
    with wav.open("rb") as fh:
        rec = client.post(
            "/api/recordings/analyze",
            headers=hdr,
            files={"file": ("unannotated.wav", fh, "audio/wav")},
        )
    assert rec.status_code == 200

    # validation-card must report zero evaluated annotated records rather than 100% self-accuracy
    vc = client.get("/api/analytics/validation-card", headers=hdr)
    assert vc.status_code == 200
    gc = vc.json()["generalization_calibration"]
    assert gc["n_total_records"] == 0
    assert gc["n_test_records"] == 0
    assert gc["accuracy"] == 0.0

    # Direct evaluator check: is_fixture rows ignored
    fixture_eval = evaluate_dog_independent_generalization(
        [{"dog_id": "d1", "label": "bark", "pred_label": "bark", "is_fixture": True}]
    )
    assert fixture_eval["n_total_records"] == 0
    assert fixture_eval["n_test_records"] == 0

    # Trials endpoint exposes X-Total-Count and supports limit/offset pagination
    p_id = client.post(
        "/api/experiments/participants",
        headers=hdr,
        json={"pseudonym": "PAG-DOG", "owner_consent_confirmed": True, "welfare_review_confirmed": True},
    ).json()["id"]
    for idx in range(1, 4):
        assert (
            client.post(
                "/api/experiments/trials",
                headers=hdr,
                json={
                    "participant_id": p_id,
                    "session_id": "sess-pag",
                    "trial_order_in_session": idx,
                    "experimental_condition": "target_engine_b_cue",
                    "measured_spl_dba": 62.0,
                    "outcome_category": "attention_only",
                },
            ).status_code
            == 201
        )
    page1 = client.get("/api/experiments/trials?limit=2&offset=0", headers=hdr)
    page2 = client.get("/api/experiments/trials?limit=2&offset=2", headers=hdr)
    assert page1.status_code == 200 and page2.status_code == 200
    assert int(page1.headers["X-Total-Count"]) >= 3
    assert len(page1.json()) == 2
    assert len(page2.json()) >= 1


def test_batch5_quarantined_candidate_gate_and_apk_disabled(client, tmp_path: Path, monkeypatch):
    import joblib
    from app import config
    from app.services.inference import HeuristicModel

    # 1. Any active rf_candidate.joblib in candidates/ must be a genuinely promoted >= 90% model (never a broken candidate)
    active_cand = config.ROOT / "data" / "models" / "candidates" / "rf_candidate.joblib"
    if active_cand.exists():
        art = joblib.load(active_cand)
        assert art.get("promoted") is True
        assert float(art.get("metrics", {}).get("balanced_accuracy", 0.0)) >= 0.90

    # 2. Even if promoted=True, model with balanced_accuracy < 0.90 is refused by HeuristicModel
    cand_dir = tmp_path / "models" / "candidates"
    cand_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {"promoted": True, "model": object(), "label_encoder": object(), "metrics": {"balanced_accuracy": 0.3438}},
        cand_dir / "rf_candidate.joblib",
    )
    import app.services.inference as inf_mod

    monkeypatch.setattr(inf_mod, "DATA_DIR", tmp_path)
    assert HeuristicModel()._load_promoted_supervised() is None

    # 3. /api/download/apk returns 503 when both local APK and release URL are absent, 302 when release URL is set, and 200 when signed APK exists locally
    import app.main as main_mod

    missing_apk = tmp_path / "missing.apk"
    monkeypatch.setattr(main_mod, "APK_RELEASE_PATH", missing_apk)
    monkeypatch.setattr(main_mod, "APK_RELEASE_URL", "")
    assert client.get("/api/download/apk", follow_redirects=False).status_code == 503

    monkeypatch.setattr(
        main_mod,
        "APK_RELEASE_URL",
        "https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity/releases/latest/download/CanineSense_AI_latest.apk",
    )
    redir_apk = client.get("/api/download/apk", follow_redirects=False)
    assert redir_apk.status_code == 302
    assert redir_apk.headers["location"].endswith("/CanineSense_AI_latest.apk")

    signed_apk = tmp_path / "CanineSense_AI_latest.apk"
    signed_apk.write_bytes(b"PK\x03\x04signed-apk-payload")
    monkeypatch.setattr(main_mod, "APK_RELEASE_PATH", signed_apk)
    ok_apk = client.get("/api/download/apk")
    assert ok_apk.status_code == 200
    assert ok_apk.headers["content-type"] == "application/vnd.android.package-archive"
