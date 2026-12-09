from __future__ import annotations

import argparse
import csv
import hashlib
import re
from pathlib import Path

import numpy as np
import soundfile as sf

AUDIO_EXTS = {".wav", ".mp3", ".ogg", ".flac", ".m4a"}
VALID_SOURCES = {"canine", "human_imitation", "human_speech", "siren_or_noise"}


def infer_group_id(path: Path, source_type: str) -> str:
    event_parent = re.sub(r"-ev\d+$", "", path.stem.lower())
    if event_parent != path.stem.lower():
        return f"{source_type}:recording_{event_parent}"
    stem = path.stem.lower()
    match = re.match(r"^([a-z]+[-_]?[a-z0-9]+)", stem)
    reserved = {"bark", "growl", "whine", "howl", "yip", "siren", "noise", "clip", "sample"}
    if match and match.group(1) not in reserved:
        return f"{source_type}:{match.group(1)}"
    digest = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
    return f"{source_type}:clip_{digest}"


def assign_group_splits(rows: list[dict[str, str]], train_ratio=0.70, val_ratio=0.15, seed=42) -> list[dict[str, str]]:
    rng = np.random.default_rng(seed)
    train: set[str] = set()
    val: set[str] = set()
    for source_type in sorted({row["source_type"] for row in rows}):
        groups = sorted({row["group_id"] for row in rows if row["source_type"] == source_type})
        perm = rng.permutation(groups)
        if len(perm) < 3:
            raise RuntimeError(
                f"Source class {source_type!r} has only {len(perm)} independent groups; "
                "at least 3 are required for train/validation/test."
            )
        n_train = max(1, int(len(perm) * train_ratio))
        n_val = max(1, int(len(perm) * val_ratio))
        n_train = min(n_train, len(perm) - 2)
        train.update(perm[:n_train])
        val.update(perm[n_train:n_train + n_val])
    for row in rows:
        row["split"] = "train" if row["group_id"] in train else "val" if row["group_id"] in val else "test"
    return rows


def build_manifest(data_dir: Path, out_csv: Path, min_sec=0.25, max_sec=30.0) -> list[dict[str, str]]:
    metadata_by_filename: dict[str, dict[str, str]] = {}
    metadata_path = data_dir / "esc50_source_metadata.csv"
    if metadata_path.exists():
        with metadata_path.open("r", encoding="utf-8", newline="") as handle:
            metadata_by_filename = {row["filename"]: row for row in csv.DictReader(handle)}
    rows: list[dict[str, str]] = []
    for source_type in sorted(VALID_SOURCES):
        source_dir = data_dir / source_type
        if not source_dir.exists():
            continue
        for path in sorted(source_dir.rglob("*")):
            if not path.is_file() or path.suffix.lower() not in AUDIO_EXTS:
                continue
            try:
                data, sr = sf.read(str(path), always_2d=False)
                duration = float(data.shape[0]) / float(sr)
                if data.size == 0 or sr <= 0 or not np.isfinite(data).all():
                    continue
                if duration < min_sec or duration > max_sec:
                    continue
                if float(np.max(np.abs(data))) < 1e-6:
                    continue
            except Exception:
                continue
            metadata = metadata_by_filename.get(path.name, {})
            if metadata.get("source_id"):
                group_id = f"ESC-50:{metadata['source_id']}"
            else:
                group_id = infer_group_id(path, source_type)
            is_generated_fixture = path.stem.startswith(
                ("burst_canine_", "spk_", "siren_", "noise_")
            )
            if metadata:
                dataset_source = metadata["dataset_source"]
                license_name = metadata["license"]
                label = metadata["category"]
            elif is_generated_fixture:
                dataset_source = "generated_verification_fixture"
                license_name = "generated"
                label = "fixture"
            elif source_type == "canine":
                dataset_source = "bundled_canine_audio"
                license_name = "bundled-reference-license-unverified"
                label = "canine_vocalization_unverified"
            else:
                dataset_source = "local_unverified"
                license_name = "user-provided-or-unverified"
                label = "unknown"
            rows.append({
                "sample_id": hashlib.sha1(str(path.resolve()).encode("utf-8")).hexdigest()[:12],
                "filepath": str(path.resolve()),
                "source_type": source_type,
                "group_id": group_id,
                "sample_rate": str(sr),
                "duration_sec": f"{duration:.3f}",
                "split": "unassigned",
                "dataset_source": dataset_source,
                "license": license_name,
                "vocalization_label": label,
            })
    if not rows:
        raise RuntimeError(f"No valid audio files found under {data_dir}")
    rows = assign_group_splits(rows)
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = ["sample_id", "filepath", "source_type", "group_id", "sample_rate", "duration_sec", "split",
                  "dataset_source", "license", "vocalization_label"]
    with out_csv.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a group-disjoint source guard manifest.")
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--out-csv", type=Path, required=True)
    args = parser.parse_args()
    rows = build_manifest(args.data_dir, args.out_csv)
    print(f"Wrote {len(rows)} validated rows to {args.out_csv}")


if __name__ == "__main__":
    main()
