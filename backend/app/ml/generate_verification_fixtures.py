from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 16000


def write(path: Path, y: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    peak = float(np.max(np.abs(y))) if y.size else 0.0
    if peak > 0:
        y = y * (0.8 / peak)
    sf.write(str(path), y.astype(np.float32), SR, subtype="PCM_16")


def tone_sweep(duration=2.5) -> np.ndarray:
    t = np.arange(int(duration * SR), dtype=np.float64) / SR
    freq = 500.0 + 900.0 * np.sin(2 * np.pi * 0.65 * t)
    return np.sin(2 * np.pi * np.cumsum(freq) / SR)


def pink_noise(duration=2.0) -> np.ndarray:
    rng = np.random.default_rng(42)
    white = rng.standard_normal(int(duration * SR))
    spectrum = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(len(white), 1 / SR)
    spectrum /= np.maximum(freqs, 1.0) ** 0.5
    return np.fft.irfft(spectrum, n=len(white))


def formant_human(duration=2.0) -> np.ndarray:
    t = np.arange(int(duration * SR), dtype=np.float64) / SR
    pitch = 150.0 + 35.0 * np.sin(2 * np.pi * 4.0 * t)
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    source = np.sin(phase)
    envelope = 0.35 + 0.65 * ((np.sin(2 * np.pi * 3.0 * t) > -0.2).astype(float))
    y = source * envelope
    y = y + 0.35 * np.sin(2 * phase)
    y = y + 0.15 * np.sin(3 * phase)
    return y


def burst_canine(duration=2.0) -> np.ndarray:
    t = np.arange(int(duration * SR), dtype=np.float64) / SR
    y = np.zeros_like(t)
    for start in np.arange(0.15, duration, 0.32):
        mask = (t >= start) & (t < start + 0.12)
        local = t[mask] - start
        pitch = 650.0 - 180.0 * local
        y[mask] = np.sin(2 * np.pi * np.cumsum(pitch) / SR) * np.hanning(len(local))
    return y


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate reproducible source guard verification fixtures.")
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()
    for index in range(1, 13):
        write(args.out_dir / "canine" / f"burst_canine_{index:02d}.wav",
              burst_canine(duration=1.6 + (index % 5) * 0.1))
        write(args.out_dir / "human_imitation" / f"spk_{index:02d}_imitate_bark.wav",
              formant_human(duration=1.6 + (index % 4) * 0.15))
        write(args.out_dir / "human_speech" / f"spk_{index:02d}_speech.wav",
              formant_human(duration=1.4 + (index % 5) * 0.12))
        write(args.out_dir / "siren_or_noise" / f"siren_{index:02d}_sweep.wav",
              tone_sweep(duration=2.0 + (index % 4) * 0.2))
        write(args.out_dir / "siren_or_noise" / f"noise_{index:02d}_pink.wav",
              pink_noise(duration=1.8))
    print(f"Wrote verification fixtures under {args.out_dir}")


if __name__ == "__main__":
    main()
