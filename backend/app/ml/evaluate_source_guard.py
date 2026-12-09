from __future__ import annotations

import argparse
import csv
import json
import pickle
from pathlib import Path

import numpy as np
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score

from .source_features import extract_guard_features
from .train_source_guard import assert_no_group_leakage


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate a saved source guard artifact.")
    parser.add_argument("--model-path", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--split", choices=["train", "val", "test"], default="test")
    parser.add_argument("--out-json", type=Path)
    args = parser.parse_args()
    with args.manifest.open("r", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    assert_no_group_leakage(rows)
    subset = [row for row in rows if row["split"] == args.split]
    X = np.vstack([extract_guard_features(row["filepath"]) for row in subset])
    y = np.asarray([row["source_type"] for row in subset])
    with args.model_path.open("rb") as handle:
        bundle = pickle.load(handle)
    preds = bundle["pipeline"].predict(X)
    labels = sorted(set(y) | set(preds))
    summary = {
        "split": args.split,
        "samples": int(len(y)),
        "accuracy": round(float(accuracy_score(y, preds)), 4),
        "macro_f1": round(float(f1_score(y, preds, average="macro", zero_division=0)), 4),
        "labels": labels,
        "confusion_matrix": confusion_matrix(y, preds, labels=labels).tolist(),
        "classification_report": classification_report(y, preds, labels=labels, output_dict=True, zero_division=0),
    }
    print(json.dumps(summary, indent=2))
    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
