import React from "react";
import type { BackendHealth, OfflineBenchmark } from "../api";

type IntelligenceLevelProps = {
  health?: BackendHealth | null;
  offlineBenchmark?: OfflineBenchmark | null;
  recordingCount: number;
  averageConfidence?: number | null;
  confidenceSampleCount: number;
  confidenceDogName?: string | null;
  metricsError?: string | null;
  isConnected: boolean;
};

const IntelligenceLevel: React.FC<IntelligenceLevelProps> = ({
  health,
  offlineBenchmark,
  recordingCount,
  averageConfidence,
  confidenceSampleCount,
  confidenceDogName,
  metricsError,
  isConnected,
}) => (
  <section className="rail-card intelligence-card" aria-labelledby="intelligence-title">
    <div className="rail-card-heading">
      <div>
        <span className="section-eyebrow">System overview</span>
        <h2 id="intelligence-title">Intelligence &amp; Model Status</h2>
      </div>
      <span className={`connection-indicator${isConnected ? " online" : ""}`} title={isConnected ? "Workspace connected" : "Workspace unavailable"} />
    </div>
    <div className="intelligence-score">
      {offlineBenchmark ? (
        <>
          <strong className="mono-num">{(offlineBenchmark.balanced_accuracy * 100).toFixed(2)}%</strong>
          <span>· {offlineBenchmark.clip_count}-clip offline benchmark</span>
        </>
      ) : (
        <>
          <strong className="mono-num">Unavailable</strong>
          <span>· offline benchmark</span>
        </>
      )}
    </div>
    <p className="intelligence-note">
      {offlineBenchmark
        ? `${offlineBenchmark.fold_count}-fold dog-disjoint balanced accuracy across ${offlineBenchmark.dog_count} dogs · offline benchmark, not live performance`
        : "Offline validation benchmark is unavailable from the backend."}
    </p>
    <div className="model-detail">
      <span>Active model</span>
      <strong>{health?.active_model || "Unavailable"}</strong>
    </div>
    <div className="model-detail">
      <span>Model artifact</span>
      <strong>{health?.model_artifact_status || "Unavailable"}</strong>
    </div>
    <div className="model-detail">
      <span>Source guard</span>
      <strong>{health?.source_guard?.status || "Unavailable"} · {health?.source_guard?.calibration_status || "unknown"}</strong>
    </div>
    <div className="model-detail">
      <span>Backend inference latency</span>
      <strong>
        {typeof health?.inference_latency_ms === "number"
          ? `${health.inference_latency_ms.toFixed(2)} ms`
          : "No scans yet"}
      </strong>
    </div>
    <div className="model-detail calibration-detail">
      <span>Average prediction confidence{confidenceDogName ? ` · ${confidenceDogName}` : ""}</span>
      <strong>
        {confidenceSampleCount && typeof averageConfidence === "number"
          ? `${averageConfidence.toFixed(1)}% · ${confidenceSampleCount} scans`
          : "No scans yet"}
      </strong>
    </div>
    <div className="model-recordings">
      <span className="mono-num">{recordingCount}</span> workspace recordings
    </div>
    {metricsError && <p className="intelligence-note" role="status">Live metrics unavailable: {metricsError}</p>}
  </section>
);

export default React.memo(IntelligenceLevel);
