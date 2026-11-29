"""Conservative canine bioacoustic knowledge and profile-calibration helpers."""

from __future__ import annotations

from typing import Any

from .breed_intelligence import resolve_breed_intelligence

CONTEXT_GUIDANCE: dict[str, dict[str, Any]] = {
    "play": {
        "valence": 0.55,
        "arousal_floor": 0.33,
        "body_language_cues": ["loose body", "play bow", "soft mouth", "brief pauses"],
        "owner_guidance": "Invite play if the dog remains loose and willing; stop if posture stiffens or escape is sought.",
        "veterinary_guidance": "Consult a veterinarian if vocal roughness, coughing, gagging, or breathing effort appears.",
    },
    "alert_vigilance": {
        "valence": 0.0,
        "arousal_floor": 0.45,
        "body_language_cues": ["focused ears or gaze", "forward weight", "still posture", "tail position changes"],
        "owner_guidance": "Assess the trigger calmly, increase distance if needed, and reward an easy orientation back to you.",
        "veterinary_guidance": "Seek prompt advice for sudden unexplained vocal changes or signs of pain.",
    },
    "territorial": {
        "valence": -0.10,
        "arousal_floor": 0.45,
        "body_language_cues": ["closed mouth", "fixed stare", "blocking position", "stiff tail or legs"],
        "owner_guidance": "Do not force contact; create distance, use a barrier, and work with a qualified professional if escalation repeats.",
        "veterinary_guidance": "Consult a veterinarian if guarding accompanies a new injury or illness.",
    },
    "separation_distress": {
        "valence": -0.45,
        "arousal_floor": 0.45,
        "body_language_cues": ["pacing", "clinging", "scratching", "repeated orienting toward exits"],
        "owner_guidance": "Check immediate needs and safety; use gradual low-arousal desensitization rather than punishment.",
        "veterinary_guidance": "Seek veterinary help for persistent distress, self-injury, vomiting, or inability to settle.",
    },
    "frustration_demand": {
        "valence": -0.25,
        "arousal_floor": 0.45,
        "body_language_cues": ["jumping or pawing", "barrier interaction", "rapid gaze shifts", "stiff or repeated movements"],
        "owner_guidance": "Remove access to the desired trigger briefly, then reinforce calm waiting and an offered alternative behavior.",
        "veterinary_guidance": "Seek advice if frustration is sudden, severe, or associated with pain or neurologic signs.",
    },
    "appeasement_greeting": {
        "valence": 0.20,
        "arousal_floor": 0.25,
        "body_language_cues": ["soft face", "turning away", "lip licking", "curved approach", "loose wag"],
        "owner_guidance": "Use a calm approach and allow voluntary engagement; avoid towering over or cornering the dog.",
        "veterinary_guidance": "Consult a veterinarian if repeated greeting vocalization is new or accompanied by breathlessness or weakness.",
    },
    "discomfort_pain": {
        "valence": -0.65,
        "arousal_floor": 0.40,
        "body_language_cues": ["guarding", "limping", "panting", "flinching", "withdrawal", "abnormal posture"],
        "owner_guidance": "Reduce handling and activity, check for obvious injury, and arrange veterinary assessment promptly.",
        "veterinary_guidance": "Urgently consult a veterinarian for breathing difficulty, collapse, severe pain, seizures, bleeding, or persistent abnormal vocalization.",
    },
    "relaxed_contentment": {
        "valence": 0.45,
        "arousal_floor": 0.0,
        "body_language_cues": ["soft gaze", "loose muscles", "slow breathing", "sideways or curved body"],
        "owner_guidance": "Keep the environment calm and continue pleasant, consent-based interaction.",
        "veterinary_guidance": "Consult a veterinarian if quiet vocalizations are paired with appetite loss, weakness, coughing, or breathing changes.",
    },
}

LEGACY_CONTEXTS = {
    "play": "playfulness",
    "alert_vigilance": "alerting_or_warning",
    "territorial": "territorial",
    "separation_distress": "distress_or_discomfort",
    "frustration_demand": "frustration",
    "appeasement_greeting": "social_interaction",
    "discomfort_pain": "fear_or_anxiety",
    "relaxed_contentment": "social_interaction",
}


def acoustic_dimensions(features: dict[str, Any]) -> dict[str, Any]:
    f0 = float(features.get("f0_mean") or 0.0)
    hnr = float(features.get("hnr_db") or features.get("hnr") or 0.0)
    return {
        "f0_mean_hz": round(f0, 1) if f0 else None,
        "f0_contour_slope_hz_per_frame": round(float(features.get("pitch_slope") or 0.0), 4),
        "f0_cv": round(float(features.get("f0_cv") or 0.0), 4),
        "hnr_db": round(hnr, 2) if hnr else None,
        "spectral_flatness": round(float(features.get("flatness_mean") or 0.0), 5),
        "spectral_roughness": round(float(features.get("am_roughness") or 0.0), 5),
        "inter_bark_interval_cv": round(float(features.get("pulse_cv") or 0.0), 5),
        "syllable_duration_mean_s": round(float(features.get("event_mean_duration") or 0.0), 3),
        "formant_cues": None,
    }


def profile_calibration(dog: dict[str, Any] | None, features: dict[str, Any]) -> dict[str, Any]:
    dog = dog or {}
    intel = dog.get("breed_intelligence")
    if not intel:
        intel = resolve_breed_intelligence(
            dog.get("breed"),
            dog.get("weight_kg"),
            dog.get("age_years"),
            fetch_remote=False,
            sex=dog.get("sex"),
        )
    profile = intel.get("vocalization_profile") or {}
    f0_range = profile.get("f0_range_hz") or [None, None]
    formants = profile.get("formants_hz") or [None, None, None]
    observed = float(features.get("f0_mean") or 0.0)
    lo = float(f0_range[0]) if f0_range[0] is not None else 0.0
    hi = float(f0_range[1]) if f0_range[1] is not None else 0.0
    if observed and lo <= observed <= hi:
        pitch_relation = "within_profile_range"
    elif observed and observed > hi:
        pitch_relation = "above_profile_range"
    elif observed and observed < lo:
        pitch_relation = "below_profile_range"
    else:
        pitch_relation = "unavailable"

    breed = str(intel.get("canonical_breed") or dog.get("breed") or "Mixed Canine")
    brachycephalic = breed.lower() in {
        "pug", "french bulldog", "shih tzu", "boston terrier",
        "english bulldog", "bulldog", "pekingese",
    }
    return {
        "breed": breed,
        "size_category": intel.get("size_category"),
        "weight_kg": dog.get("weight_kg"),
        "age_years": dog.get("age_years"),
        "sex": dog.get("sex") or "unknown",
        "brachycephalic_profile": brachycephalic,
        "expected_f0_range_hz": [round(lo, 1), round(hi, 1)],
        "expected_formants_hz": [round(float(v), 1) for v in formants],
        "observed_f0_relation": pitch_relation,
        "personal_f0_baseline_hz": dog.get("personal_f0_mean_hz"),
        "note": (
            "Profile ranges are approximate allometric priors, not breed-certified norms."
            + (" Brachycephalic anatomy can alter resonance independently of F0." if brachycephalic else "")
        ),
    }


def context_guidance(
    vocalization: str,
    arousal: float,
    features: dict[str, Any],
    classification_confidence: float,
) -> tuple[str, float, bool, str]:
    vocal = (vocalization or "unknown").lower()
    onset = float(features.get("onset_rate") or 0.0)
    hnr = float(features.get("hnr_db") or features.get("hnr") or 0.0)
    flatness = float(features.get("flatness_mean") or 0.0)
    dur = float(features.get("duration") or 0.0)

    if vocal in {"bark", "yip"}:
        context = "alert_vigilance" if onset >= 3.5 or arousal >= 0.66 else ("appeasement_greeting" if vocal == "yip" else "play")
    elif vocal == "growl":
        context = "territorial" if arousal >= 0.58 or hnr < 2 else "relaxed_contentment"
    elif vocal == "whine":
        context = "separation_distress" if dur >= 2.5 or onset >= 3.0 else "frustration_demand"
    elif vocal == "howl":
        context = "separation_distress" if dur >= 3.0 else "appeasement_greeting"
    elif vocal == "grunt":
        context = "relaxed_contentment" if arousal < 0.45 and flatness < 0.20 else "discomfort_pain"
    elif vocal == "other":
        context = "discomfort_pain" if flatness > 0.35 and arousal >= 0.45 else "relaxed_contentment"
    else:
        context = "insufficient_evidence"

    if context == "insufficient_evidence":
        return context, 0.0, True, "Vocalization class is unknown or abstained, so behavioral interpretation is not justified."

    base = CONTEXT_GUIDANCE[context]
    insufficient = classification_confidence < 0.50
    context_confidence = (
        round(min(0.55, 0.35 + 0.20 * classification_confidence), 3)
        if not insufficient
        else 0.0
    )
    rationale = (
        f"Conservative {context.replace('_', ' ')} hypothesis based on {vocal} acoustics "
        "and context; body language and the immediate situation are required."
    )
    if arousal < base["arousal_floor"] and context not in {"relaxed_contentment", "appeasement_greeting"}:
        insufficient = True
        context_confidence = 0.0
    return context, context_confidence, insufficient, rationale
