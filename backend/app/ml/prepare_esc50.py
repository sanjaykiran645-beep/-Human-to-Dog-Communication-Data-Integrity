from __future__ import annotations

import argparse
import csv
import io
import shutil
import zipfile
from pathlib import Path


HUMAN_NOISE_CATEGORIES = {
    "laughing", "crying_baby", "coughing", "sneezing", "breathing",
}
CANINE_CATEGORIES = {"dog"}
NON_CANINE_CATEGORIES = {
    "siren", "car_horn", "engine", "clock_alarm", "vacuum_cleaner", "chainsaw",
}


def main() -> None:
    parser = argparse.ArgumentParser(description="Map licensed ESC-50 clips into source guard folders.")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--esc50-dir", type=Path)
    source.add_argument("--archive", type=Path)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    archive = None
    if args.archive:
        archive = zipfile.ZipFile(args.archive)
        metadata_name = next(
            (name for name in archive.namelist() if name.endswith("/meta/esc50.csv")),
            None,
        )
        if metadata_name is None:
            raise RuntimeError(f"ESC-50 metadata not found in {args.archive}")
        rows = list(csv.DictReader(io.StringIO(archive.read(metadata_name).decode("utf-8"))))
        archive_root = metadata_name.rsplit("/meta/esc50.csv", 1)[0]
    else:
        meta = args.esc50_dir / "meta" / "esc50.csv"
        audio_dir = args.esc50_dir / "audio"
        if not meta.exists():
            raise RuntimeError(f"ESC-50 metadata not found: {meta}")
        with meta.open("r", encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))

    counts = {"canine": 0, "human_speech": 0, "siren_or_noise": 0}
    metadata_path = args.out_dir / "esc50_source_metadata.csv"
    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    with metadata_path.open("w", encoding="utf-8", newline="") as metadata_handle:
        metadata_writer = csv.DictWriter(
            metadata_handle,
            fieldnames=["filename", "category", "fold", "source_id", "dataset_source", "license"],
        )
        metadata_writer.writeheader()
        metadata_rows = []
        for row in rows:
            category = row["category"].strip().lower()
            if category in CANINE_CATEGORIES:
                target_source = "canine"
            elif category in HUMAN_NOISE_CATEGORIES:
                target_source = "human_speech"
            elif category in NON_CANINE_CATEGORIES:
                target_source = "siren_or_noise"
            else:
                continue
            filename = row["filename"]
            if archive:
                member = f"{archive_root}/audio/{filename}"
                try:
                    audio_bytes = archive.read(member)
                except KeyError:
                    continue
                target = args.out_dir / target_source / filename
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(audio_bytes)
            else:
                source_path = audio_dir / filename
                if not source_path.exists():
                    continue
                target = args.out_dir / target_source / source_path.name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source_path, target)
            counts[target_source] += 1
            source_id_parts = Path(filename).stem.split("-")
            metadata_rows.append({
                "filename": filename,
                "category": category,
                "fold": row["fold"],
                "source_id": source_id_parts[1] if len(source_id_parts) > 1 else Path(filename).stem,
                "dataset_source": "ESC-50",
                "license": "CC-BY-NC-4.0",
            })
        metadata_writer.writerows(metadata_rows)
    if archive:
        archive.close()
    print(counts)


if __name__ == "__main__":
    main()
