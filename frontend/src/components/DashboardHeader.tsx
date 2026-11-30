// DashboardHeader.tsx – futuristic hero section
import React from "react";
import { Link } from "react-router-dom";
import petBanner from "../assets/pet-banner.jpg"; // import image as module

const DashboardHeader: React.FC = () => {
  // Pulsing gradient animation for a vibrant, futuristic feel
  const gradientStyle: React.CSSProperties = {
    background: "linear-gradient(135deg, #0f0c29, #302b63, #24243e)",
    backgroundSize: "400% 400%",
    animation: "gradientPulse 12s ease infinite",
    color: "#fff",
    padding: "60px 30px",
    borderRadius: 20,
    textAlign: "center",
    boxShadow: "0 12px 36px rgba(0,0,0,0.4)",
    marginBottom: 32,
    position: "relative",
    overflow: "hidden",
  };

  return (
    <div style={gradientStyle}>
      {/* Optional pet banner overlay */}
      <img src={petBanner} alt="Pet banner" style={{ maxWidth: "100%", marginBottom: "16px" }} />

      {/* Subtle animated gradient overlay */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          background:
            "radial-gradient(circle at 20% 20%, rgba(255,255,255,0.15), transparent 40%)",
          pointerEvents: "none",
        }}
      />
      <h1 style={{ fontSize: 36, margin: "0 0 12px" }}>
        CanineSense AI Studio
      </h1>
      <p style={{ fontSize: 16, margin: "0 0 24px" }}>
        Local canine workspace – manage profiles, recordings, and experiments.
      </p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
        <Link
          to="/app/analyze"
          className="btn"
          style={{
            background: "#ff8c00",
            color: "#1e1b18",
            fontWeight: 600,
            padding: "10px 22px",
            borderRadius: 999,
          }}
        >
          Save Dog Audio
        </Link>
        <Link
          to="/app/communicate"
          className="btn"
          style={{
            background: "rgba(255,255,255,0.12)",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.28)",
            fontWeight: 600,
            padding: "10px 22px",
            borderRadius: 999,
          }}
        >
          Speak to Dog →
        </Link>
      </div>
    </div>
  );
};

export default React.memo(DashboardHeader);
