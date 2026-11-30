import React from "react";

type IntelligenceLevelProps = {
  activeModel?: string | null;
  recordingCount: number;
  isConnected: boolean;
};

const IntelligenceLevel: React.FC<IntelligenceLevelProps> = ({
  activeModel,
  recordingCount,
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
      <strong className="mono-num">92.26%</strong>
      <span>· 740-clip corpus</span>
    </div>
    <p className="intelligence-note">Reference benchmark snapshot · independent validation pending</p>
    <div className="model-detail">
      <span>Active model</span>
      <strong>{activeModel || "CanineSense acoustic classifier"}</strong>
    </div>
    <div className="model-detail calibration-detail">
      <span>Calibration</span>
      <strong><span className="calibration-dot" /> Validation target not met</strong>
    </div>
    <div className="model-recordings">
      <span className="mono-num">{recordingCount}</span> workspace recordings
    </div>
  </section>
);

export default React.memo(IntelligenceLevel);
