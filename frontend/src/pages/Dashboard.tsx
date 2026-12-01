import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, apiCached } from "../api";
import type { BackendHealth, Dog, WorkspaceAnalytics } from "../api";
import DogPortrait from "../components/DogPortrait";
import DashboardHeader from "../components/DashboardHeader";
import IntelligenceLevel from "../components/IntelligenceLevel";

type Recording = {
  id: string;
  dog_id?: string | null;
  dog_profile?: {
    id?: string;
    name?: string;
    breed?: string;
    photoUrl?: string | null;
    avatar_url?: string | null;
    breed_photo_key?: string | null;
  } | null;
  original_filename?: string;
  duration_sec?: number;
  created_at?: string;
  analysis?: {
    model_version?: string;
    vocalization?: string;
    confidence?: number;
    abstained?: boolean;
    behavior?: {
      context?: string;
      valence_label?: string;
      arousal_label?: string;
    };
  };
};

const ACTIVE_DOG_STORAGE_KEY = "cs_active_dog_id";

const QUICK_TOOLS = [
  { title: "STFT Spectrogram", detail: "22.05 kHz", to: "/app/analyze", icon: "wave" },
  { title: "Harmonic Profile", detail: "Audio Spectrum", to: "/app/analytics", icon: "bars" },
  { title: "Vocalization Classifier", detail: "Experimental analysis", to: "/app/analyze", icon: "target" },
  { title: "Reference Library", detail: "128 Reference Clips", to: "/app/history", icon: "library" },
];

function formatTime(value?: string) {
  if (!value) return "Recently saved";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Recently saved"
    : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function ToolIcon({ name }: { name: string }) {
  if (name === "bars") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V9m5 10V5m5 14v-7m5 7V8" /></svg>;
  }
  if (name === "target") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="m17.5 6.5 3-3" /></svg>;
  }
  if (name === "library") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h13a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z" /><path d="M5 17a2 2 0 0 1 2-2h13M9 8h7m-7 4h7" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h3l2-6 4 12 3-8 2 2h4" /></svg>;
}

const RecordingRow = memo(function RecordingRow({
  recording,
  dog,
}: {
  recording: Recording;
  dog: Dog | null;
}) {
  const confidence = recording.analysis?.confidence;
  const confidencePercent = typeof confidence === "number"
    ? `${Math.round(confidence <= 1 ? confidence * 100 : confidence)}%`
    : "—";
  const vocalization = recording.analysis?.vocalization || "Recording";
  const context = recording.analysis?.behavior?.context?.replace(/_/g, " ") || "Awaiting analysis";
  const state = recording.analysis?.behavior?.valence_label
    || recording.analysis?.behavior?.arousal_label
    || "Undetermined";
  const breed = dog?.breed || recording.dog_profile?.breed || "Companion";
  const name = dog?.name || recording.dog_profile?.name || "Dog";
  const photoDog = dog || recording.dog_profile;

  return (
    <article className="recording-row" role="listitem">
      <div className="recording-dog">
        <DogPortrait
          breed={breed}
          photoUrl={photoDog?.photoUrl}
          avatarUrl={photoDog?.avatar_url}
          photoKey={photoDog?.breed_photo_key}
          alt={`${name} portrait`}
          className="recording-dog-photo"
        />
        <div className="recording-dog-copy">
          <strong>{name}</strong>
          <span>{breed}</span>
        </div>
      </div>
      <div className="recording-kind">
        <strong>{vocalization}</strong>
        <span>{context}</span>
      </div>
      <div className="recording-wave" aria-label="Audio waveform preview">
        <svg viewBox="0 0 100 32" role="img" aria-label="Waveform preview">
          <path d="M1 17h5l3-8 4 17 4-13 4 7 4-3 4 8 4-18 4 12 4-5 4 6 4-12 4 13 4-8 4 4 4-3 4 8 4-16 4 15 4-7 4 5 4-9 4 9 4-4 4 5 4-10 4 7 4-2 4 3 4-8 4 8 4-4 4 2" />
        </svg>
      </div>
      <div className="recording-confidence">
        <strong className="mono-num">{confidencePercent}</strong>
        <span>confidence</span>
      </div>
      <div className="recording-state">
        <span className="state-dot" />
        <span>{state}</span>
      </div>
      <time className="recording-time mono-num" dateTime={recording.created_at}>
        {formatTime(recording.created_at)}
      </time>
    </article>
  );
});

export default function Dashboard() {
  const [dogs, setDogs] = useState<Dog[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [analytics, setAnalytics] = useState<WorkspaceAnalytics | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [activeDogId, setActiveDogId] = useState<string>(() => localStorage.getItem(ACTIVE_DOG_STORAGE_KEY) || "");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiCached<Dog[]>("/api/dogs", { signal: controller.signal, ttlMs: 10_000 }),
      api<Recording[]>("/api/recordings", { signal: controller.signal }),
    ])
      .then(([dogList, recordingList]) => {
        if (controller.signal.aborted) return;
        const availableDogs = dogList || [];
        setDogs(availableDogs);
        setRecordings(recordingList || []);
        setErr(null);
        const storedId = localStorage.getItem(ACTIVE_DOG_STORAGE_KEY) || "";
        if (!availableDogs.some((dog) => dog.id === storedId)) {
          const nextId = availableDogs[0]?.id || "";
          setActiveDogId(nextId);
          if (nextId) localStorage.setItem(ACTIVE_DOG_STORAGE_KEY, nextId);
          else localStorage.removeItem(ACTIVE_DOG_STORAGE_KEY);
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
        setErr(error instanceof Error ? error.message : "Failed to load dashboard data from the workspace.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reloadTick]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      apiCached<BackendHealth>("/api/health", { signal: controller.signal, ttlMs: 5_000 }),
      apiCached<WorkspaceAnalytics>("/api/analytics", { signal: controller.signal, ttlMs: 30_000 }),
    ]).then(([healthResult, analyticsResult]) => {
      if (controller.signal.aborted) return;
      const failures: string[] = [];
      if (healthResult.status === "fulfilled") {
        setHealth(healthResult.value);
      } else {
        failures.push(healthResult.reason instanceof Error ? healthResult.reason.message : String(healthResult.reason));
      }
      if (analyticsResult.status === "fulfilled") {
        setAnalytics(analyticsResult.value);
      } else {
        failures.push(analyticsResult.reason instanceof Error ? analyticsResult.reason.message : String(analyticsResult.reason));
      }
      setMetricsError(failures.length ? failures.join("; ") : null);
    });
    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const activeDog = useMemo(
    () => dogs.find((dog) => dog.id === activeDogId) || dogs[0] || null,
    [dogs, activeDogId],
  );
  const dogById = useMemo(() => new Map(dogs.map((dog) => [dog.id, dog])), [dogs]);
  const activeRecordings = useMemo(() => {
    if (!activeDog) return recordings;
    return recordings.filter((recording) => !recording.dog_id || recording.dog_id === activeDog.id);
  }, [recordings, activeDog]);
  const visibleRecordings = useMemo(() => activeRecordings.slice(0, 5), [activeRecordings]);
  const confidenceSummary = useMemo(() => {
    if (!activeDog) return { average: null, count: 0 };
    const scores = recordings.flatMap((recording) => {
      const confidence = recording.analysis?.confidence;
      if (recording.dog_id !== activeDog.id || typeof confidence !== "number" || !Number.isFinite(confidence)) {
        return [];
      }
      return [confidence <= 1 ? confidence * 100 : confidence];
    });
    return {
      average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
      count: scores.length,
    };
  }, [activeDog, recordings]);

  const handleSelectDog = useCallback((id: string) => {
    setActiveDogId(id);
    if (id) localStorage.setItem(ACTIVE_DOG_STORAGE_KEY, id);
    else localStorage.removeItem(ACTIVE_DOG_STORAGE_KEY);
  }, []);
  const handleRetry = useCallback(() => {
    setErr(null);
    setLoading(true);
    setReloadTick((tick) => tick + 1);
  }, []);

  return (
    <div className="dashboard-layout">
      <div className="dashboard-center">
        {err && (
          <div className="alert alert-error dashboard-alert" role="alert">
            <span>{err}</span>
            <button type="button" className="btn ghost" onClick={handleRetry}>Retry</button>
          </div>
        )}

        <DashboardHeader activeDog={activeDog} />

        <section className="dashboard-section" aria-labelledby="quick-tools-title">
          <div className="section-heading">
            <div>
              <span className="section-eyebrow">Explore the workspace</span>
              <h2 id="quick-tools-title">Quick Bioacoustic Tools</h2>
            </div>
            <span className="section-note">Categories</span>
          </div>
          <div className="quick-tools-grid">
            {QUICK_TOOLS.map((tool) => (
              <Link to={tool.to} className="quick-tool-card" key={tool.title}>
                <span className="quick-tool-icon"><ToolIcon name={tool.icon} /></span>
                <span className="quick-tool-copy">
                  <strong>{tool.title}</strong>
                  <span>{tool.detail}</span>
                </span>
                <span className="quick-tool-arrow" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="dashboard-section recent-section" aria-labelledby="recent-title">
          <div className="section-heading">
            <div>
              <span className="section-eyebrow">Workspace archive</span>
              <h2 id="recent-title">Recent Vocalizations &amp; Audio Analysis</h2>
              <p>{activeDog ? `Recent recordings for ${activeDog.name}` : "Recent recordings across your workspace"}</p>
            </div>
            <Link to="/app/history" className="text-link">View All <span aria-hidden="true">→</span></Link>
          </div>

          <div className="recording-table" role="list" aria-label="Recent vocalizations">
            <div className="recording-table-head" aria-hidden="true">
              <span>Dog</span>
              <span>Vocalization</span>
              <span>Audio</span>
              <span>Confidence</span>
              <span>Emotional state</span>
              <span>Time</span>
            </div>
            {loading ? (
              <div className="dashboard-empty" role="status">Loading workspace recordings…</div>
            ) : visibleRecordings.length ? (
              visibleRecordings.map((recording) => (
                <RecordingRow
                  key={recording.id}
                  recording={recording}
                  dog={recording.dog_id ? dogById.get(recording.dog_id) || null : activeDog}
                />
              ))
            ) : (
              <div className="dashboard-empty">
                <strong>No recordings saved yet</strong>
                <span>Record or upload a clip to see vocalization details and acoustic previews here.</span>
                <Link to="/app/analyze" className="btn accent">Record First Bark</Link>
              </div>
            )}
          </div>
        </section>
      </div>

      <aside className="dashboard-rail" aria-label="Workspace insights and dog profiles">
        <IntelligenceLevel
          health={health}
          offlineBenchmark={analytics?.offline_benchmark}
          recordingCount={recordings.length}
          averageConfidence={confidenceSummary.average}
          confidenceSampleCount={confidenceSummary.count}
          confidenceDogName={activeDog?.name}
          metricsError={metricsError}
          isConnected={Boolean(health)}
        />

        <section className="rail-card dogs-card" aria-labelledby="my-dogs-title">
          <div className="rail-card-heading">
            <div>
              <span className="section-eyebrow">Companion profiles</span>
              <h2 id="my-dogs-title">My Dogs</h2>
            </div>
            <Link to="/app/dogs" className="add-dog-link">+ Add Dog</Link>
          </div>
          {loading ? (
            <p className="rail-empty">Loading dog profiles…</p>
          ) : dogs.length ? (
            <div className="dog-list">
              {dogs.map((dog) => {
                const isPrimary = activeDog?.id === dog.id;
                return (
                  <button
                    className={`dog-list-item${isPrimary ? " selected" : ""}`}
                    type="button"
                    key={dog.id}
                    onClick={() => handleSelectDog(dog.id)}
                    aria-pressed={isPrimary}
                  >
                    <DogPortrait
                      breed={dog.breed}
                      photoUrl={dog.photoUrl}
                      avatarUrl={dog.avatar_url}
                      photoKey={dog.breed_photo_key}
                      alt=""
                      className="dog-list-photo"
                    />
                    <span className="dog-list-copy">
                      <strong>{dog.name}</strong>
                      <span>{dog.breed || "Mixed Breed"}</span>
                    </span>
                    <span className={`dog-status${isPrimary ? " primary" : ""}`}>
                      {isPrimary ? "Primary" : "Connected"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rail-empty">
              <span>Add a dog profile to organize recordings by companion.</span>
              <Link to="/app/dogs" className="text-link">Create a profile →</Link>
            </div>
          )}
        </section>

        <section className="rail-card harmonic-card" aria-labelledby="harmonic-title">
          <div className="rail-card-heading">
            <div>
              <span className="section-eyebrow">Audio spectrum</span>
              <h2 id="harmonic-title">STFT Harmonic Profile</h2>
            </div>
            <span className="frequency-chip mono-num">22.05 kHz</span>
          </div>
          <svg className="harmonic-visual" viewBox="0 0 280 92" role="img" aria-label="Illustrative harmonic profile waveform">
            <path className="harmonic-gridline" d="M0 22H280M0 46H280M0 70H280" />
            <path className="harmonic-fill" d="M0 69C18 67 19 39 34 39S51 65 67 62 81 24 97 25 112 57 128 53 145 15 160 17 176 50 193 48 208 27 224 31 241 55 256 49 271 32 280 34V92H0Z" />
            <path className="harmonic-line" d="M0 69C18 67 19 39 34 39S51 65 67 62 81 24 97 25 112 57 128 53 145 15 160 17 176 50 193 48 208 27 224 31 241 55 256 49 271 32 280 34" />
          </svg>
          <div className="harmonic-footer">
            <span><strong className="mono-num">128</strong> Validated Clips</span>
            <Link to="/app/analytics" className="text-link">Explore profile →</Link>
          </div>
          <p className="rail-disclaimer">Reference summary; model accuracy is not independently validated.</p>
        </section>
      </aside>
    </div>
  );
}
