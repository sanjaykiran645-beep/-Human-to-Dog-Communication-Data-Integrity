import { useEffect, useMemo, useRef, useState } from "react";
import AudioPlayer from "../components/AudioPlayer";
import { api, apiCached } from "../api";
import { unlockAudioPlayback } from "../audio/deviceBridge";
import DeviceSensorBar from "../components/DeviceSensorBar";

type ReferenceAsset = {
  asset_id: string;
  effective_category: string;
  duration_sec?: number;
  provenance?: string;
  technical_validation_status?: string;
  usage_rights_status?: string;
  reviewed_by?: string | null;
  audio_url?: string;
};

type ReferenceLibrary = {
  supported_categories?: string[];
  assets?: ReferenceAsset[];
};

type CommandCueResponse = {
  status: "resolved";
  command: string;
  intent: string;
  vocalization: string;
  verified_original_recording: boolean;
  audio_url: string;
  asset: ReferenceAsset;
  message: string;
};

type ReferenceLibraryState = {
  loaded: boolean;
  categories: string[];
  assets: ReferenceAsset[];
  error: string | null;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

const QUICK_COMMANDS = ["Come here", "Attention", "Calm", "Stop", "Play"];

export default function Communicate() {
  const [category, setCategory] = useState("ALL");
  const [query, setQuery] = useState("");
  const [command, setCommand] = useState("");
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [resolvedCue, setResolvedCue] = useState<CommandCueResponse | null>(null);
  const [listening, setListening] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [library, setLibrary] = useState<ReferenceLibraryState>({
    loaded: false,
    categories: [],
    assets: [],
    error: null,
  });
  const [selected, setSelected] = useState<ReferenceAsset | null>(null);
  const speechRecognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiCached<ReferenceLibrary>("/api/communicate/references?category=ALL", {
      signal: controller.signal,
      ttlMs: 30_000,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        setLibrary({
          loaded: true,
          categories: response.supported_categories || [],
          assets: (response.assets || []).filter(
            (asset) => asset.technical_validation_status === "valid_canine_reference",
          ),
          error: null,
        });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setLibrary({
            loaded: true,
            categories: [],
            assets: [],
            error: cause instanceof Error ? cause.message : "Could not load verified reference recordings.",
          });
        }
      });
    return () => controller.abort();
  }, [reloadTick]);

  useEffect(() => () => speechRecognitionRef.current?.stop(), []);

  const loading = !library.loaded;
  const error = loading ? null : library.error;
  const categories = library.categories;
  const filteredAssets = useMemo(() => {
    if (loading) return [];
    const byCategory = category === "ALL"
      ? library.assets
      : library.assets.filter((asset) => (asset.effective_category || "").toUpperCase() === category);
    const normalized = query.trim().toLowerCase();
    if (!normalized) return byCategory;
    return byCategory.filter((asset) =>
      `${asset.effective_category} ${asset.asset_id} ${asset.provenance || ""}`.toLowerCase().includes(normalized),
    );
  }, [category, library.assets, loading, query]);

  async function resolveCommand(rawCommand: string) {
    const text = rawCommand.trim();
    if (!text) {
      setCommandError("Enter or say a command first.");
      return;
    }
    setCommand(text);
    setCommandBusy(true);
    setCommandError(null);
    setResolvedCue(null);
    try {
      const response = await api<CommandCueResponse>(
        `/api/communicate/command-cue?text=${encodeURIComponent(text)}`,
        {},
        60_000,
      );
      setResolvedCue(response);
    } catch (cause) {
      setCommandError(cause instanceof Error ? cause.message : "Could not resolve a canine reference cue.");
    } finally {
      setCommandBusy(false);
    }
  }

  function startVoiceCommand() {
    const browserWindow = window as SpeechRecognitionWindow;
    const Recognition = browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setCommandError("Voice commands are unavailable in this browser. Type a command or choose a quick command.");
      return;
    }

    unlockAudioPlayback();
    setCommandError(null);
    const recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript.trim();
      if (transcript) {
        setCommand(transcript);
        void resolveCommand(transcript);
      }
    };
    recognition.onerror = (event) => {
      setCommandError(`Voice recognition failed (${event.error}). Type a command instead.`);
    };
    recognition.onend = () => {
      speechRecognitionRef.current = null;
      setListening(false);
    };
    speechRecognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch (cause) {
      speechRecognitionRef.current = null;
      setListening(false);
      setCommandError(cause instanceof Error ? cause.message : "Could not start voice recognition.");
    }
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 960, margin: "0 auto" }}>
      <section className="card stack" style={{ padding: "clamp(20px, 4vw, 32px)", borderRadius: 20 }}>
        <div>
          <div className="kicker">Experimental command-to-cue</div>
          <h1 style={{ margin: "6px 0", fontSize: 28 }}>Choose a candidate canine vocal cue</h1>
          <p className="muted" style={{ margin: 0, maxWidth: 720 }}>
            Enter or say a short command to find a verified original bark, growl, whine, or yip recording.
            This is an experimental behavior aid, not a guarantee of dog comprehension or obedience.
          </p>
        </div>

        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            unlockAudioPlayback();
            void resolveCommand(command);
          }}
          style={{ gap: 10, flexWrap: "wrap" }}
        >
          <label style={{ flex: "1 1 240px", minWidth: 0 }}>
            Text command
            <input
              type="text"
              value={command}
              onChange={(event) => setCommand(event.target.value)}
              placeholder="Try “come here” or “settle”"
              aria-label="Text command"
            />
          </label>
          <button type="submit" className="btn accent" disabled={commandBusy}>
            {commandBusy ? "Finding recording…" : "Find & play cue"}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              if (listening) {
                speechRecognitionRef.current?.stop();
                return;
              }
              startVoiceCommand();
            }}
            disabled={commandBusy}
          >
            {listening ? "Stop listening" : "Voice command (mic)"}
          </button>
        </form>

        <div className="row" aria-label="Quick commands" style={{ gap: 8, flexWrap: "wrap" }}>
          {QUICK_COMMANDS.map((item) => (
            <button
              key={item}
              type="button"
              className="btn ghost"
              disabled={commandBusy}
              onClick={() => {
                unlockAudioPlayback();
                void resolveCommand(item);
              }}
            >
              {item}
            </button>
          ))}
        </div>

        <DeviceSensorBar mode="output" />
        <p className="tiny" style={{ margin: 0 }}>
          Playback uses normal browser audio output, including a connected or selected Bluetooth speaker when available.
        </p>

        {commandError && <div className="alert alert-error" role="alert">{commandError}</div>}
        {resolvedCue && (
          <div className="stack" aria-live="polite">
            <h2 style={{ marginBottom: 0 }}>
              {resolvedCue.intent} · {resolvedCue.vocalization}
            </h2>
            <p className="tiny" style={{ margin: 0 }}>{resolvedCue.message}</p>
            <AudioPlayer
              key={resolvedCue.asset.asset_id}
              mediaPath={resolvedCue.audio_url}
              title={`Verified canine reference recording (${resolvedCue.vocalization})`}
              downloadFilename={`caninesense-cue-${resolvedCue.vocalization}.wav`}
              autoPlay
            />
            <p className="tiny" style={{ margin: 0 }}>
              Verified original library recording · {resolvedCue.asset.provenance || "Recorded canine reference"}
            </p>
          </div>
        )}
      </section>

      <section className="card stack" style={{ padding: "clamp(20px, 4vw, 32px)", borderRadius: 20 }}>
        <div>
          <div className="kicker">Canine reference library</div>
          <h1 style={{ margin: "6px 0", fontSize: 28 }}>Listen to verified dog recordings</h1>
          <p className="muted" style={{ margin: 0, maxWidth: 720 }}>
            This page plays original reference recordings only. It does not synthesize, pitch-shift, or generate sounds,
            and a reference clip is not a command a dog is known to understand.
          </p>
        </div>

        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "grid", gap: 6, minWidth: 190 }}>
            Vocalization category
            <select
              value={category}
              onChange={(event) => {
                setSelected(null);
                setCategory(event.target.value);
              }}
            >
              <option value="ALL">All categories</option>
              {categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: 6, flex: "1 1 220px" }}>
            Find a recording
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Category, reference ID, or provenance"
            />
          </label>
        </div>

        {error && (
          <div className="alert alert-error row" role="alert" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <span>{error}</span>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setLibrary({ loaded: false, categories: [], assets: [], error: null });
                setReloadTick((tick) => tick + 1);
              }}
            >
              Retry
            </button>
          </div>
        )}
        {loading && <div className="muted" role="status">Loading verified reference recordings…</div>}
        {!loading && !error && filteredAssets.length === 0 && (
          <div className="callout" role="status">
            No verified canine reference recordings match this selection. No fallback or synthetic sound will be played.
          </div>
        )}

        {!loading && filteredAssets.length > 0 && (
          <div className="stack">
            {filteredAssets.map((asset) => (
              <article
                key={asset.asset_id}
                className="row"
                style={{
                  justifyContent: "space-between",
                  gap: 14,
                  padding: 14,
                  border: "1px solid rgba(71, 85, 105, 0.18)",
                  borderRadius: 12,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong>{asset.effective_category}</strong>
                  <div className="tiny" style={{ overflowWrap: "anywhere" }}>
                    Reference {asset.asset_id} · {Number(asset.duration_sec || 0).toFixed(1)} sec
                  </div>
                  {asset.provenance && <div className="tiny">{asset.provenance}</div>}
                </div>
                <button type="button" className="btn btn-secondary" onClick={() => setSelected(asset)}>
                  Load original recording
                </button>
              </article>
            ))}
          </div>
        )}

        {selected && (
          <div className="stack" aria-live="polite">
            <h2 style={{ marginBottom: 0 }}>Original reference · {selected.effective_category}</h2>
            <AudioPlayer
              key={selected.asset_id}
              mediaPath={`/api/communicate/references/${encodeURIComponent(selected.asset_id)}/audio`}
              title={`Verified dog reference recording (${selected.effective_category})`}
              downloadFilename={`caninesense-reference-${selected.effective_category.toLowerCase()}.wav`}
            />
            <p className="tiny" style={{ margin: 0 }}>
              Source: {selected.provenance || "Recorded reference library"} ·
              {" "}status: {selected.technical_validation_status} ·
              {" "}usage: {selected.usage_rights_status || "check the source record"}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
