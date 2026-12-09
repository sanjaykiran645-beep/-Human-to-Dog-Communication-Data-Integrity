from __future__ import annotations

import argparse
import csv
import json
import pickle
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from .source_features import extract_guard_features


def assert_no_group_leakage(rows: list[dict[str, str]]) -> None:
    by_split = {split: set() for split in ("train", "val", "test")}
    for row in rows:
        if row["split"] in by_split:
            by_split[row["split"]].add(row["group_id"])
    assert by_split["train"].isdisjoint(by_split["val"])
    assert by_split["train"].isdisjoint(by_split["test"])
    assert by_split["val"].isdisjoint(by_split["test"])


def load_split_arrays(rows: list[dict[str, str]], split: str) -> tuple[np.ndarray, np.ndarray, list[str]]:
    subset = [row for row in rows if row["split"] == split]
    if not subset:
        raise RuntimeError(f"Split '{split}' has 0 samples")
    vectors, labels, groups = [], [], []
    for row in subset:
        vectors.append(extract_guard_features(row["filepath"]))
        labels.append(row["source_type"])
        groups.append(row["group_id"])
    if not vectors:
        raise RuntimeError(f"No decodable samples remained in split '{split}'")
    return np.vstack(vectors), np.asarray(labels), groups


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the source guard classifier.")
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()
    with args.manifest.open("r", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    assert_no_group_leakage(rows)
    X_train, y_train, _ = load_split_arrays(rows, "train")
    X_val, y_val, _ = load_split_arrays(rows, "val")
    X_test, y_test, _ = load_split_arrays(rows, "test")
    labels = sorted(set(y_train) | set(y_val) | set(y_test))
    if len(labels) < 2:
        raise RuntimeError("At least two source classes are required")

    clf = make_pipeline(
        StandardScaler(),
        HistGradientBoostingClassifier(max_iter=150, learning_rate=0.06, max_depth=6, random_state=42),
    )
    clf.fit(X_train, y_train)
    val_pred = clf.predict(X_val)
    test_pred = clf.predict(X_test)
    report = classification_report(y_test, test_pred, labels=labels, output_dict=True, zero_division=0)
    source_counts = {}
    for row in rows:
        key = (row["split"], row.get("dataset_source", "unknown"))
        source_counts["|".join(key)] = source_counts.get("|".join(key), 0) + 1
    test_rows = [row for row in rows if row["split"] == "test"]
    real_test_indices = [
        index for index, row in enumerate(test_rows)
        if row.get("dataset_source") != "generated_verification_fixture"
    ]
    real_test_report = None
    if real_test_indices:
        real_y = y_test[real_test_indices]
        real_pred = test_pred[real_test_indices]
        real_test_report = {
            "samples": int(len(real_test_indices)),
            "accuracy": round(float(accuracy_score(real_y, real_pred)), 4),
            "macro_f1": round(float(f1_score(real_y, real_pred, average="macro", zero_division=0)), 4),
            "classification_report": classification_report(
                real_y, real_pred, labels=labels, output_dict=True, zero_division=0
            ),
        }
    args.out_dir.mkdir(parents=True, exist_ok=True)
    model_path = args.out_dir / "source_guard_model.pkl"
    metrics_path = args.out_dir / "source_guard_metrics.json"
    with model_path.open("wb") as handle:
        pickle.dump({"pipeline": clf, "feature_version": "guard_v2_16k", "labels": labels,
                     "calibration_status": "group_split_held_out"}, handle)
    metrics = {
        "feature_version": "guard_v2_16k",
        "dataset_status": "ESC-50_plus_bundled_canine_audio_and_optional_fixtures",
        "provenance_note": "ESC-50 clips are real CC-BY-NC-4.0 audio. Bundled canine audio provenance/license is retained as unverified. Generated verification fixtures are explicitly separated and excluded from real-only evaluation.",
        "group_split_seed": 42,
        "counts": {"train": len(y_train), "val": len(y_val), "test": len(y_test)},
        "dataset_source_counts": source_counts,
        "val_accuracy": round(float(accuracy_score(y_val, val_pred)), 4),
        "val_macro_f1": round(float(f1_score(y_val, val_pred, average="macro", zero_division=0)), 4),
        "test_accuracy": round(float(accuracy_score(y_test, test_pred)), 4),
        "test_macro_f1": round(float(f1_score(y_test, test_pred, average="macro", zero_division=0)), 4),
        "labels": labels,
        "confusion_matrix": confusion_matrix(y_test, test_pred, labels=labels).tolist(),
        "classification_report": report,
        "real_audio_test": real_test_report,
        "group_leakage": {"train_val": 0, "train_test": 0, "val_test": 0},
    }
    metrics_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
