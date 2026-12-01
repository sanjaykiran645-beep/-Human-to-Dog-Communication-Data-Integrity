"""
Behavioral context and affect estimation.

A vocalization class is not an emotion. This engine is intentionally conservative:
it returns insufficient-evidence unless acoustic cues plus (optional) profile
context support a cautious estimate. Valence from audio alone is treated as
unreliable.
"""

from __future__ import annotations

from typing import Any

from .. import BEHAVIOR_MODEL_VERSION
from .bioacoustics_kb import (
    CONTEXT_GUIDANCE,
    LEGACY_CONTEXTS,
    acoustic_dimensions,
    context_guidance,
    profile_calibration,
)

CONTEXTS = [
    "alerting_or_warning",
    "fear_or_anxiety",
    "defensive_or_threat",
    "playfulness",
    "social_interaction",
    "attention_seeking",
    "excitement",
    "distress_or_discomfort",
    "frustration",
    "territorial",
    "insufficient_evidence",
]


def estimate_behavior(
    features: dict[str, Any],
    classification: dict[str, Any],
    dog: dict[str, Any] | None = None,
) -> dict[str, Any]:
    vocal = classification.get("vocalization")
    conf = float(classification.get("confidence") or 0.0)
    abstained = bool(classification.get("abstained"))
    onset = float(features.get("onset_rate") or 0.0)
    rms = float(features.get("rms") or 0.0)
    f0 = float(features.get("f0_mean") or 0.0)
    f0_cv = float(features.get("f0_cv") or 0.0)
    dur = float(features.get("duration") or 0.0)

    quality_factor = classification.get("quality_factor")
    try:
        quality_factor = float(quality_factor) if quality_factor is not None else 1.0
    except (TypeError, ValueError):
        quality_factor = 1.0
    if not 0.0 <= quality_factor <= 1.0:
        quality_factor = 1.0
    arousal = _arousal(rms, onset, f0, f0_cv, dur) * quality_factor
    arousal_label = "high" if arousal >= 0.66 else "moderate" if arousal >= 0.33 else "low"
    dimensions = acoustic_dimensions(features)
    calibration = profile_calibration(dog, features)

    if abstained or vocal in {None, "unknown"}:
        return {
            "context": "insufficient_evidence",
            "legacy_context": "insufficient_evidence",
            "context_confidence": 0.0,
            "alternatives": [],
            "valence": None,
            "valence_score": None,
            "valence_label": "undetermined",
            "arousal": round(arousal, 3),
            "arousal_label": arousal_label,
            "arousal_basis": "Acoustic-feature heuristic adjusted by the signal-quality factor; not an emotion probability.",
            "valence_basis": "Undetermined: no calibrated behavioral model supports a valence estimate.",
            "body_language_cues": ["Observe posture, ears, tail, gaze, and distance from the trigger"],
            "owner_guidance": "No behavior is inferred yet. Observe the situation and body language before acting.",
            "veterinary_guidance": "Consult a veterinarian for pain, breathing difficulty, collapse, or persistent unusual vocalization.",
            "acoustic_dimensions": dimensions,
            "profile_calibration": calibration,
            "rationale": (
                "Vocalization class is unknown or abstained, so behavioral "
                "interpretation is not justified."
            ),
            "insufficient_evidence": True,
            "context_confidence_basis": "No behavioral claim is warranted by an unknown or abstained vocalization.",
            "model_version": BEHAVIOR_MODEL_VERSION,
        }

    context, context_conf, insufficient, rationale = context_guidance(
        str(vocal),
        arousal,
        features,
        conf,
    )
    guidance = CONTEXT_GUIDANCE.get(context, {})
    valence = guidance.get("valence") if not insufficient else None
    valence_label = (
        "positive" if valence is not None and valence > 0.15
        else "negative" if valence is not None and valence < -0.15
        else "mixed_or_neutral" if valence is not None
        else "undetermined"
    )
    alternatives = [
        {"context": name, "legacy_context": legacy, "score": 0.10}
        for name, legacy in LEGACY_CONTEXTS.items()
        if name != context
    ]

    return {
        "context": context,
        "legacy_context": LEGACY_CONTEXTS.get(context, "insufficient_evidence"),
        "context_confidence": context_conf,
        "alternatives": alternatives,
        "valence": valence,
        "valence_score": valence,
        "valence_label": valence_label,
        "arousal": round(arousal, 3),
        "arousal_label": arousal_label,
        "arousal_basis": "Acoustic-feature heuristic adjusted by the signal-quality factor; not an emotion probability.",
        "valence_basis": "Context guidance prior; not a calibrated acoustic emotion probability.",
        "body_language_cues": guidance.get("body_language_cues", []),
        "owner_guidance": guidance.get("owner_guidance", ""),
        "veterinary_guidance": guidance.get("veterinary_guidance", ""),
        "acoustic_dimensions": dimensions,
        "profile_calibration": calibration,
        "rationale": rationale,
        "insufficient_evidence": insufficient,
        "size_consistency": {
            "dog_weight_kg": calibration.get("weight_kg"),
            "observed_f0": dimensions.get("f0_mean_hz"),
            "rough_size_expected_f0": calibration["expected_f0_range_hz"][1],
            "note": calibration["note"],
        } if calibration.get("weight_kg") and dimensions.get("f0_mean_hz") else None,
        "context_confidence_basis": "Heuristic acoustic prior plus profile calibration; not an empirical behavior label.",
        "model_version": BEHAVIOR_MODEL_VERSION,
    }


def _arousal(rms: float, onset: float, f0: float, f0_cv: float, dur: float) -> float:
    e = min(1.0, rms / 0.12)
    o = min(1.0, onset / 6.0)
    f = min(1.0, f0 / 1800.0) if f0 else 0.2
    v = min(1.0, f0_cv / 0.4)
    a = 0.35 * e + 0.30 * o + 0.20 * f + 0.15 * v
    return float(min(1.0, max(0.0, a)))
