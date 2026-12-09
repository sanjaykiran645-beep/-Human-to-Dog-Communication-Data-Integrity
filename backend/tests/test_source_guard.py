from __future__ import annotations

import io
from pathlib import Path
import csv

import numpy as np
import pytest
import soundfile as sf

from app.routers import recordings
from app.services.source_guard import assess_audio_source
from tests.conftest import auth_header


def test_source_guard_flags_human_vocal_cues_as_imitation():
    result = assess_audio_source(
        {
            "duration": 1.2,
            "f0_mean": 180.0,
            "f0_cv": 0.22,
            "voiced_ratio": 0.9,
            "hnr_db": 12.0,
            "formant_f1": 500.0,
            "formant_f2": 1500.0,
            "formant_f3": 2600.0,
            "formant_dispersion": 1050.0,
            "event_count": 4,
            "onset_rate": 3.2,
            "mfcc_delta_mean": [0.3, 0.4],
        }
    )

    assert result["is_human_imitation"] is True
    assert result["source_type"] == "human_imitation"
    assert "suspected_human_imitation" in result["flags"]
    assert result["scores_are_probabilities"] is False


def test_source_guard_flags_siren_sweep_and_broadband_noise():
    siren = assess_audio_source(
        {
            "duration": 2.4,
            "event_max_duration": 2.3,
            "active_duration_ratio": 0.95,
            "event_count": 1,
            "f0_contour_span_hz": 800.0,
            "f0_contour_turns": 2,
            "voiced_ratio": 0.92,
            "hnr_db": 18.0,
            "harmonic_ratio": 0.90,
        }
    )
    noise = assess_audio_source(
        {
            "duration": 1.0,
            "flatness_mean": 0.6,
            "voiced_ratio": 0.02,
            "hnr_db": -5.0,
            "harmonic_ratio": 0.05,
            "event_count": 1,
        }
    )

    assert siren["source_type"] == "non_canine"
    assert "siren_like_sweep" in siren["flags"]
    assert noise["source_type"] == "non_canine"
    assert "broadband_noise" in noise["flags"]


def test_unflagged_source_is_not_authenticated_as_a_genuine_dog():
    result = assess_audio_source(
        {
            "duration": 0.7,
            "f0_mean": 750.0,
            "f0_cv": 0.3,
            "voiced_ratio": 0.4,
            "event_count": 3,
            "flatness_mean": 0.12,
        }
    )

    assert result["flagged"] is False
    assert result["source_type"] == "unverified"
    assert "does not authenticate" in result["message"]


def test_source_gate_abstains_before_vocalization_inference(monkeypatch):
    features = {
        "duration": 2.4,
        "event_max_duration": 2.3,
        "active_duration_ratio": 0.95,
        "event_count": 1,
        "f0_contour_span_hz": 800.0,
        "f0_contour_turns": 2,
        "voiced_ratio": 0.92,
        "hnr_db": 18.0,
        "harmonic_ratio": 0.90,
    }
    monkeypatch.setattr(recordings, "extract_features", lambda _y, _sr: dict(features))
    monkeypatch.setattr(
        recordings,
        "_compute_real_snr_and_hnr",
        lambda _y, _sr: (20.0, 18.0, 0.0),
    )
    monkeypatch.setattr(
        recordings,
        "predict_vocalization",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(AssertionError("classifier must not run")),
    )

    result = recordings.run_analysis_pipeline(
        np.ones(22050, dtype=np.float32),
        22050,
        {"status": "ok"},
        None,
    )

    assert result["classification"]["vocalization"] == "unknown"
    assert result["classification"]["abstained"] is True
    assert result["source_guard"]["source_type"] == "non_canine"
    assert result["behavior"]["context"] == "insufficient_evidence"


def test_live_source_check_and_upload_source_check_share_the_same_gate(client, user_a):
    sample_rate = 22050
    samples = np.zeros(int(sample_rate * 0.8), dtype=np.float32)
    samples[1000:5000] = 0.2
    buffer = io.BytesIO()
    sf.write(buffer, samples, sample_rate, format="WAV", subtype="PCM_16")
    wav_bytes = buffer.getvalue()
    headers = auth_header(user_a["workspace_key"])

    results = []
    for source in ("microphone", "upload"):
        response = client.post(
            "/api/recordings/source-check",
            headers=headers,
            data={"source": source},
            files={"file": (f"{source}.wav", wav_bytes, "audio/wav")},
        )
        assert response.status_code == 200, response.text
        results.append(response.json())

    assert results[0]["input_source"] == "microphone"
    assert results[1]["input_source"] == "upload"
    assert results[0]["source_guard"] == results[1]["source_guard"]


def test_trained_fixture_model_flags_human_and_siren_and_loads_metrics():
    root = Path(__file__).resolve().parents[1]
    artifact = root / "app" / "ml" / "artifacts" / "source_guard_model.pkl"
    if not artifact.exists():
        return

    from app.services.features import extract_features

    human_path = root / "data" / "raw" / "human_imitation" / "spk_01_imitate_bark.wav"
    siren_path = root / "data" / "raw" / "siren_or_noise" / "siren_01_sweep.wav"
    canine_path = root / "data" / "raw" / "canine"
    canine_files = sorted(canine_path.glob("*.wav"))
    assert human_path.exists() and siren_path.exists() and canine_files

    for path, expected in (
        (human_path, "human_imitation"),
        (siren_path, "non_canine"),
        (canine_files[0], "canine"),
    ):
        y, sr = sf.read(str(path), always_2d=False, dtype="float32")
        features = extract_features(y, sr)
        result = assess_audio_source(features)
        assert result["trained_model"]["status"] == "Loaded"
        assert result["source_type"] == expected


def test_manifest_group_split_has_no_cross_split_overlap():
    manifest = Path(__file__).resolve().parents[1] / "data" / "manifest.csv"
    if not manifest.exists():
        return
    with manifest.open("r", encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    by_split = {
        split: {row["group_id"] for row in rows if row["split"] == split}
        for split in ("train", "val", "test")
    }
    assert by_split["train"].isdisjoint(by_split["val"])
    assert by_split["train"].isdisjoint(by_split["test"])
    assert by_split["val"].isdisjoint(by_split["test"])


def test_sparse_real_esc50_dog_bark_is_classified_after_silence_rejection(client, user_a):
    root = Path(__file__).resolve().parents[1]
    path = root / "data" / "raw" / "canine" / "1-100032-A-0.wav"
    if not path.exists():
        pytest.skip("ESC-50 dog audio is not present.")

    with path.open("rb") as audio_file:
        response = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["workspace_key"]),
            files={"file": (path.name, audio_file, "audio/wav")},
        )

    assert response.status_code == 200, response.text
    analysis = response.json()["analysis"]
    assert analysis["source_type"] == "canine"
    assert analysis["vocalization"] == "bark"
    assert analysis["confidence"] > 0
    assert "despite long leading or trailing silence" in analysis["explanation"]["classification_quality_note"]


@pytest.mark.parametrize(
    ("filename", "expected_vocalization"),
    [
        ("00bb5134-2bf0-4c0f-89c0-af7819291482.wav", "bark"),
        ("03245010-4b69-5c59-8409-9a03fcebcc31.wav", None),
    ],
)
def test_bundled_real_dog_vocalizations_return_canine_labels(
    client, user_a, filename, expected_vocalization
):
    root = Path(__file__).resolve().parents[1]
    path = root / "data" / "raw" / "canine" / filename
    if not path.exists():
        pytest.skip("Bundled canine audio is not present.")

    with path.open("rb") as audio_file:
        response = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["workspace_key"]),
            files={"file": (path.name, audio_file, "audio/wav")},
        )

    assert response.status_code == 200, response.text
    analysis = response.json()["analysis"]
    assert analysis["source_type"] == "canine"
    assert analysis["vocalization"] in {"bark", "growl", "whine", "howl", "yip", "grunt", "other"}
    if expected_vocalization:
        assert analysis["vocalization"] == expected_vocalization
    assert analysis["confidence"] > 0


@pytest.mark.parametrize("source", ["upload", "microphone"])
def test_human_imitation_is_explicit_for_upload_and_finalized_microphone(client, user_a, source):
    root = Path(__file__).resolve().parents[1]
    path = root / "data" / "raw" / "human_imitation" / "spk_01_imitate_bark.wav"
    if not path.exists():
        pytest.skip("Human-imitation audio is not present.")

    with path.open("rb") as audio_file:
        source_check = client.post(
            "/api/recordings/source-check",
            headers=auth_header(user_a["workspace_key"]),
            data={"source": source},
            files={"file": (path.name, audio_file, "audio/wav")},
        )
    assert source_check.status_code == 200, source_check.text
    assert source_check.json()["source_guard"]["source_type"] == "human_imitation"
    assert source_check.json()["source_guard"]["human_imitation_detected"] is True

    with path.open("rb") as audio_file:
        response = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["workspace_key"]),
            data={"source": source},
            files={"file": (path.name, audio_file, "audio/wav")},
        )

    assert response.status_code == 200, response.text
    analysis = response.json()["analysis"]
    assert analysis["source_type"] == "human_imitation"
    assert analysis["human_imitation_detected"] is True
    assert "human vocalization" in analysis["source_guard"]["message"].lower()


def test_real_esc50_siren_is_non_canine(client, user_a):
    root = Path(__file__).resolve().parents[1]
    siren_files = sorted((root / "data" / "raw" / "siren_or_noise").glob("*-42.wav"))
    if not siren_files:
        pytest.skip("ESC-50 siren audio is not present.")
    path = siren_files[0]

    with path.open("rb") as audio_file:
        response = client.post(
            "/api/recordings/analyze",
            headers=auth_header(user_a["workspace_key"]),
            files={"file": (path.name, audio_file, "audio/wav")},
        )

    assert response.status_code == 200, response.text
    analysis = response.json()["analysis"]
    assert analysis["source_type"] == "non_canine"
    assert analysis["source_guard"]["flagged"] is True
    assert analysis["vocalization"] == "unknown"
