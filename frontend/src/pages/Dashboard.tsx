import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import type { Dog } from "../api";
type Recording = any;

import DashboardHeader from "../components/DashboardHeader";
import IntelligenceLevel from "../components/IntelligenceLevel";

export default function Dashboard() {
  const [dogs, setDogs] = useState<Dog[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    localStorage.removeItem("cs_demo_mode");
    Promise.all([
      api<Dog[]>("/api/dogs"),
      api<Recording[]>("/api/recordings"),
    ])
      .then(([d, r]) => {
        if (cancelled) return;
        setDogs(d || []);
        setRecordings(r || []);
        setErr(null);
      })
      .catch((e: any) => {
        if (cancelled) return;
        setErr(String(e?.message || "Failed to load dashboard data from backend."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);


  const recentRecs = recordings.slice(0, 4);


  return (
    <div className="stack-lg" style={{ maxWidth: 1080, margin: "0 auto" }}>
      {err && (
        <div className="alert alert-error row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span>{err}</span>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setErr(null);
              setLoading(true);
              setReloadTick((n) => n + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}
<DashboardHeader />
<IntelligenceLevel />

      {/* 3 Clean Action Cards */}
      <div className="grid-3" style={{ gap: 18 }}>
        <Link to="/app/analyze" className="card" style={{ textDecoration: "none", color: "inherit", padding: 24, borderRadius: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#7c2d12", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Dog → Human
          </div>
          <h3 style={{ fontSize: 20, margin: "8px 0" }}>Save Vocalization</h3>
          <p className="muted" style={{ fontSize: 14, margin: "0 0 16px 0", lineHeight: 1.5 }}>
            Record or upload audio to save it locally. This build does not infer class or behavior.
          </p>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#7c2d12" }}>Open Analyzer →</span>
        </Link>

        <Link to="/app/communicate" className="card" style={{ textDecoration: "none", color: "inherit", padding: 24, borderRadius: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#7c2d12", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Human → Dog
          </div>
          <h3 style={{ fontSize: 20, margin: "8px 0" }}>          Experimental Sound Synthesizer</h3>
          <p className="muted" style={{ fontSize: 14, margin: "0 0 16px 0", lineHeight: 1.5 }}>
            Explore clearly labeled synthetic audio. It does not establish canine comprehension.
          </p>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#7c2d12" }}>Open Translator →</span>
        </Link>

        <Link to="/app/dogs" className="card" style={{ textDecoration: "none", color: "inherit", padding: 24, borderRadius: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#7c2d12", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            Local Profile
          </div>
          <h3 style={{ fontSize: 20, margin: "8px 0" }}>Dog Profiles ({dogs.length})</h3>
          <p className="muted" style={{ fontSize: 14, margin: "0 0 16px 0", lineHeight: 1.5 }}>
            Add dog details for organizing recordings. Profiles remain in this browser.
          </p>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#7c2d12" }}>Manage Dogs →</span>
        </Link>
      </div>

      {/* Clean Minimalist Recent Activity */}
      <div className="card" style={{ padding: 24, borderRadius: 16 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 18 }}>Recent Sessions</h3>
            <p className="muted" style={{ margin: "4px 0 0 0", fontSize: 13 }}>
              Your latest locally saved recordings
            </p>
          </div>
          <Link to="/app/history" className="btn btn-secondary btn-sm">
            View all ({recordings.length})
          </Link>
        </div>

        {loading ? (
          <div className="muted" style={{ padding: "20px 0", fontSize: 14 }}>Loading workspace...</div>
        ) : recentRecs.length === 0 ? (
          <div
            style={{
              padding: "28px 20px",
              textAlign: "center",
              background: "rgba(0,0,0,0.02)",
              borderRadius: 12,
              border: "1px dashed rgba(0,0,0,0.12)",
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 6 }}>No recordings saved yet</div>
            <p className="muted" style={{ fontSize: 13, margin: "0 0 14px 0" }}>
              Record or upload a clip to save it on this device. No classifier runs in this local-only build.
            </p>
            <Link to="/app/analyze" className="btn btn-primary btn-sm">
              Save First Recording
            </Link>
          </div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {recentRecs.map((r) => (
              <div
                key={r.id}
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "12px 16px",
                  borderRadius: 12,
                  background: "rgba(0,0,0,0.025)",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {r.analysis?.vocalization ? r.analysis.vocalization.toUpperCase() : r.original_filename}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {r.analysis?.behavior?.context?.replace(/_/g, " ") || "Processed audio"} · {(r.duration_sec || 0).toFixed(1)}s
                  </div>
                </div>
                <span className="badge">
                  {r.analysis ? `${Math.round((r.analysis.confidence || 0) * 100)}% match` : "Saved"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
