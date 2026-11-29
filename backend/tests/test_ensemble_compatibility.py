import numpy as np

from app.ml.train import BalancedEnsembleClassifier


class FixedProbabilityEstimator:
    def __init__(self, probabilities: list[float]) -> None:
        self.probabilities = np.asarray([probabilities], dtype=np.float64)

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        return np.repeat(self.probabilities, len(X), axis=0)


def test_five_member_ensemble_weights_remain_supported() -> None:
    model = BalancedEnsembleClassifier(weights=(0.10, 0.65, 0.05, 0.10, 0.10))
    model.et_ = FixedProbabilityEstimator([0.8, 0.2])
    model.hgb_ = FixedProbabilityEstimator([0.6, 0.4])
    model.hgb2_ = FixedProbabilityEstimator([0.2, 0.8])
    model.svc_ = FixedProbabilityEstimator([0.4, 0.6])
    model.lr_ = FixedProbabilityEstimator([0.2, 0.8])
    model.rf_ = FixedProbabilityEstimator([0.5, 0.5])

    probabilities = model._raw_ensemble_proba(np.zeros((1, 3)))

    expected = np.asarray([[0.443, 0.557]])
    np.testing.assert_allclose(probabilities, expected)


def test_six_member_ensemble_weights_include_mlp() -> None:
    model = BalancedEnsembleClassifier(weights=(0.10, 0.60, 0.05, 0.10, 0.10, 0.05))
    model.et_ = FixedProbabilityEstimator([0.8, 0.2])
    model.hgb_ = FixedProbabilityEstimator([0.6, 0.4])
    model.hgb2_ = FixedProbabilityEstimator([0.2, 0.8])
    model.svc_ = FixedProbabilityEstimator([0.4, 0.6])
    model.lr_ = FixedProbabilityEstimator([0.2, 0.8])
    model.rf_ = FixedProbabilityEstimator([0.5, 0.5])
    model.mlp_ = FixedProbabilityEstimator([0.3, 0.7])

    probabilities = model._raw_ensemble_proba(np.zeros((1, 3)))

    expected = np.asarray([[0.437, 0.563]])
    np.testing.assert_allclose(probabilities, expected)
