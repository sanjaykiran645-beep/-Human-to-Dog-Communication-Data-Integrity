"""Modular inference entry. Uses a qualifying supervised model or the labeled heuristic baseline."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Protocol

import joblib

from .. import MODEL_VERSION
from ..config import DATA_DIR
from .classifier import (
    ABSTAIN,
    ABSTAIN_MARGIN,
    ABSTAIN_MAX_PROB,
    CLASSES,
    classify as heuristic_classify,
    quality_confidence_factor,
)
from .features import feature_vector

log = logging.getLogger("caninesense.inference")


class VocalizationModel(Protocol):
    def predict(self, features: dict[str, Any], quality: dict[str, Any] | None = None) -> dict[str, Any]: ...


class HeuristicModel:
    name = MODEL_VERSION

    def __init__(self) -> None:
        self._sup_cache: dict[str, Any] | None = None
        self._sup_mtime_ns: int | None = None
        self._load_lock = threading.Lock()

    def _load_promoted_supervised(self) -> dict[str, Any] | None:
        path = DATA_DIR / "models" / "candidates" / "rf_candidate.joblib"
        with self._load_lock:
            try:
                mtime_ns = path.stat().st_mtime_ns
            except FileNotFoundError:
                self._sup_cache = None
                self._sup_mtime_ns = None
                return None
            if mtime_ns == self._sup_mtime_ns:
                return self._sup_cache
            self._sup_mtime_ns = mtime_ns
            self._sup_cache = None
            try:
                art = joblib.load(path)
                metrics_meta = art.get("metrics") if isinstance(art, dict) else None
                bal_acc = float(metrics_meta.get("balanced_accuracy", 0.0)) if isinstance(metrics_meta, dict) else 0.0
                if (
                    isinstance(art, dict)
                    and art.get("promoted")
                    and art.get("dog_independent_verified") is True
                    and bal_acc >= 0.90
                    and float(metrics_meta.get("min_class_recall", 0.0)) >= 0.70
                    and "model" in art
                    and "label_encoder" in art
                ):
                    self._sup_cache = art
            except Exception:
                log.warning("Failed loading supervised candidate model at %s", path, exc_info=True)
            return self._sup_cache

    def warmup(self) -> None:
        """Load a qualifying supervised model once during application startup."""
        self._load_promoted_supervised()

    def predict(self, features: dict[str, Any], quality: dict[str, Any] | None = None) -> dict[str, Any]:
        base = heuristic_classify(features, quality)
        if base.get("abstained") and (quality or {}).get("status") == "reject":
            return base
        sup = self._load_promoted_supervised()
        if sup is None:
            return base
        try:
            schema_version = sup.get("feature_schema_version", "v3_307d_yamnet")
            vec = feature_vector(features, schema_version=schema_version).reshape(1, -1)
            expected_dim = sup.get("feature_dim")
            if expected_dim and vec.shape[1] != expected_dim:
                return base
            clf = sup["model"]
            enc = sup["label_encoder"]
            sup_probs_arr = clf.predict_proba(vec)[0]
            sup_probs = {str(cls).strip().lower(): float(p) for cls, p in zip(enc.classes_, sup_probs_arr)}
            probs = {k: max(0.0, sup_probs.get(k, 0.0)) for k in CLASSES}
            total = sum(probs.values())
            if total <= 0.0:
                return base
            probs = {k: value / total for k, value in probs.items()}
            ranked = sorted(probs.items(), key=lambda kv: kv[1], reverse=True)
            top_label, top_p = ranked[0]
            second_p = ranked[1][1] if len(ranked) > 1 else 0.0
            margin = top_p - second_p
            quality_factor = quality_confidence_factor(features, quality)
            reported_confidence = top_p * quality_factor
            abstain = False
            reason = None
            if reported_confidence < ABSTAIN_MAX_PROB:
                abstain = True
                reason = "Model evidence or recording quality is insufficient for a reliable label."
            elif margin < ABSTAIN_MARGIN and top_p < 0.52:
                abstain = True
                reason = "Top classes are too close to distinguish reliably."
            label = ABSTAIN if abstain else top_label
            confidence = 0.0 if abstain else float(reported_confidence)
            alternatives = [
                {"label": lab, "probability": round(p, 4)}
                for lab, p in ranked[:3]
                if lab != label
            ]
            out = dict(base)
            out.update(
                {
                    "vocalization": label,
                    "confidence": round(float(confidence), 4),
                    "model_probability": round(float(top_p), 4),
                    "quality_factor": quality_factor,
                    "confidence_basis": "supervised_model_probability_adjusted_for_signal_quality",
                    "abstained": abstain,
                    "abstain_reason": reason,
                    "probabilities": {k: round(v, 4) for k, v in probs.items()},
                    "alternatives": alternatives,
                    "scientific_validation_status": "promoted_supervised_candidate",
                }
            )
            return out
        except Exception:
            log.exception("Supervised candidate prediction failed; falling back to heuristic baseline")
            return base


PRODUCTION: VocalizationModel = HeuristicModel()
_RUNTIME_METRICS_LOCK = threading.Lock()
_LAST_INFERENCE_LATENCY_MS: float | None = None
_INFERENCE_COUNT = 0


def reset_inference_runtime_metrics() -> None:
    """Clear startup warmup measurements before the service accepts requests."""
    global _LAST_INFERENCE_LATENCY_MS, _INFERENCE_COUNT
    with _RUNTIME_METRICS_LOCK:
        _LAST_INFERENCE_LATENCY_MS = None
        _INFERENCE_COUNT = 0


def get_inference_runtime_metrics() -> dict[str, Any]:
    model_artifact_status = "Loaded"
    active_model = getattr(PRODUCTION, "name", MODEL_VERSION)
    if isinstance(PRODUCTION, HeuristicModel):
        artifact = PRODUCTION._load_promoted_supervised()
        model_artifact_status = "Loaded" if artifact else "Fallback"
        active_model = (
            str(artifact.get("model_architecture") or MODEL_VERSION)
            if artifact
            else MODEL_VERSION
        )
    with _RUNTIME_METRICS_LOCK:
        latency_ms = _LAST_INFERENCE_LATENCY_MS
        inference_count = _INFERENCE_COUNT
    return {
        "model_artifact_status": model_artifact_status,
        "active_model": active_model,
        "inference_latency_ms": latency_ms,
        "inference_count": inference_count,
    }


def is_accuracy_target_met() -> bool:
    if isinstance(PRODUCTION, HeuristicModel):
        return PRODUCTION._load_promoted_supervised() is not None
    return False


def predict_vocalization(features: dict[str, Any], quality: dict[str, Any] | None = None) -> dict[str, Any]:
    global _LAST_INFERENCE_LATENCY_MS, _INFERENCE_COUNT
    started_at = time.perf_counter()
    try:
        return PRODUCTION.predict(features, quality)
    finally:
        elapsed_ms = round((time.perf_counter() - started_at) * 1000.0, 2)
        with _RUNTIME_METRICS_LOCK:
            _LAST_INFERENCE_LATENCY_MS = elapsed_ms
            _INFERENCE_COUNT += 1
