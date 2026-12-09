from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

TARGET_SR = 16000


def load_normalized(path: str | Path) -> np.ndarray:
    y, sr = sf.read(str(path), always_2d=False, dtype="float32")
    if y.ndim > 1:
        y = np.mean(y, axis=-1)
    y = np.asarray(y, dtype=np.float32)
    if sr != TARGET_SR:
        y = librosa.resample(y, orig_sr=int(sr), target_sr=TARGET_SR)
    y, _ = librosa.effects.trim(y, top_db=35, frame_length=2048, hop_length=512)
    peak = float(np.max(np.abs(y))) if y.size else 0.0
    if peak > 1e-8:
        y = y / peak
    return y.astype(np.float32)


def runtime_feature_vector(features: dict) -> np.ndarray:
    """Convert runtime feature dict fields to the 45-dim guarded model vector."""
    def number(key: str, default: float = 0.0) -> float:
        try:
            value = float(features.get(key, default))
            return value if np.isfinite(value) else default
        except (TypeError, ValueError):
            return default

    mfcc_mean = features.get("mfcc_mean")
    mfcc_std = features.get("mfcc_std")
    mfcc_mean_values = [number("mfcc_mean", 0.0)] if not isinstance(mfcc_mean, list) else [
        float(value) if np.isfinite(float(value)) else 0.0 for value in mfcc_mean
    ]
    mfcc_std_values = [number("mfcc_std", 0.0)] if not isinstance(mfcc_std, list) else [
        float(value) if np.isfinite(float(value)) else 0.0 for value in mfcc_std
    ]
    mfcc_mean_values = (mfcc_mean_values + [0.0] * 13)[:13]
    mfcc_std_values = (mfcc_std_values + [0.0] * 13)[:13]
    mfcc_delta = features.get("mfcc_delta_mean")
    mfcc_delta_mean = 0.0
    if isinstance(mfcc_delta, list) and mfcc_delta:
        mfcc_delta_mean = float(np.mean(np.abs(np.asarray(mfcc_delta, dtype=np.float64))))

    scalar = np.array([
        number("rms_mean", number("rms_p50")),
        number("rms_std", number("rms_dynamic_range")),
        number("zcr_mean"), number("zcr_std"),
        number("spectral_centroid_mean", number("centroid_mean")),
        number("spectral_centroid_std", number("centroid_std")),
        number("spectral_rolloff_mean", number("rolloff_mean")),
        number("spectral_rolloff_std", number("rolloff_std")),
        number("spectral_bandwidth_mean", number("bandwidth_mean")),
        number("spectral_bandwidth_std", number("bandwidth_std")),
        number("flatness_mean"), number("flatness_std"),
        number("harmonic_ratio_log", float(np.log10(max(number("harmonic_ratio"), 1e-3)))),
        number("f0_mean"), number("f0_std"), number("f0_range"), number("voiced_ratio"),
        number("duration"), number("onset_rate"), mfcc_delta_mean,
    ], dtype=np.float64)
    return np.nan_to_num(np.concatenate([scalar, mfcc_mean_values, mfcc_std_values]), nan=0.0)


def extract_guard_features(filepath: str | Path) -> np.ndarray:
    y = load_normalized(filepath)
    if y.size < TARGET_SR // 20:
        return np.zeros(45, dtype=np.float64)

    n_fft = 2048
    hop = 512
    rms = librosa.feature.rms(y=y, frame_length=n_fft, hop_length=hop)[0]
    zcr = librosa.feature.zero_crossing_rate(y, frame_length=n_fft, hop_length=hop)[0]
    centroid = librosa.feature.spectral_centroid(y=y, sr=TARGET_SR, n_fft=n_fft, hop_length=hop)[0]
    rolloff = librosa.feature.spectral_rolloff(y=y, sr=TARGET_SR, n_fft=n_fft, hop_length=hop)[0]
    bandwidth = librosa.feature.spectral_bandwidth(y=y, sr=TARGET_SR, n_fft=n_fft, hop_length=hop)[0]
    flatness = librosa.feature.spectral_flatness(y=y, n_fft=n_fft, hop_length=hop)[0]
    y_harm, y_perc = librosa.effects.hpss(y)
    harm_energy = float(np.mean(y_harm**2)) + 1e-9
    perc_energy = float(np.mean(y_perc**2)) + 1e-9
    f0 = librosa.yin(y, fmin=65.0, fmax=1400.0, sr=TARGET_SR, frame_length=n_fft, hop_length=hop)
    voiced = f0[(f0 > 65.0) & (f0 < 1400.0) & np.isfinite(f0)]
    f0_mean = float(np.mean(voiced)) if voiced.size else 0.0
    f0_std = float(np.std(voiced)) if voiced.size else 0.0
    f0_range = float(np.ptp(voiced)) if voiced.size else 0.0
    voiced_ratio = float(voiced.size) / float(max(f0.size, 1))
    mfcc = librosa.feature.mfcc(y=y, sr=TARGET_SR, n_mfcc=13, n_fft=n_fft, hop_length=hop)
    mfcc_mean = np.mean(mfcc, axis=1)
    mfcc_std = np.std(mfcc, axis=1)
    mfcc_delta = librosa.feature.delta(mfcc) if mfcc.shape[1] >= 9 else np.gradient(mfcc, axis=1)
    onset = librosa.onset.onset_detect(y=y, sr=TARGET_SR, units="time", backtrack=False)
    duration = float(y.size / TARGET_SR)
    scalar = np.array([
        float(np.mean(rms)), float(np.std(rms)),
        float(np.mean(zcr)), float(np.std(zcr)),
        float(np.mean(centroid)), float(np.std(centroid)),
        float(np.mean(rolloff)), float(np.std(rolloff)),
        float(np.mean(bandwidth)), float(np.std(bandwidth)),
        float(np.mean(flatness)), float(np.std(flatness)),
        float(np.log10(harm_energy / perc_energy)),
        f0_mean, f0_std, f0_range, voiced_ratio, duration,
        float(len(onset) / duration) if duration > 0 else 0.0,
        float(np.mean(np.abs(mfcc_delta))),
    ], dtype=np.float64)
    vector = np.concatenate([scalar, mfcc_mean, mfcc_std])
    return np.nan_to_num(vector, nan=0.0, posinf=0.0, neginf=0.0)
