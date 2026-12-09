import React, { useEffect, useRef, useState, lazy } from "react";

// Lazy-loaded heavy components for better initial load performance
const BehaviorSummary = lazy(() => import('../components/BehaviorSummary'));
const ResultView = lazy(() => import('../components/ResultView'));

const SpectrogramViewer = React.lazy(() => import('../components/SpectrogramViewer'));

import { api, apiCached } from "../api";
import type { Dog } from "../api";
import {
  buildMicrophoneConstraints,
  isNativeAndroid,
  unlockAudioPlayback,
  type SensorTelemetry,
} from "../audio/deviceBridge";
import AudioPlayer from "../components/AudioPlayer";
import DeviceSensorBar from "../components/DeviceSensorBar";
import { recordPcmWav } from "../wav";




function extensionForMime(mimeType: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "m4a";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("wav")) return "wav";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  return "webm";
}

function negotiateRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  return candidates.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

export default function Analyze() {
  const [dogs, setDogs] = useState<Dog[]>([]);
  const [dogId, setDogId] = useState<string>("");

  const [recording, setRecording] = useState(false);
  const [processingMic, setProcessingMic] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [recResult, setRecResult] = useState<any | null>(null);
  const [localAudioUrl, setLocalAudioUrl] = useState<string | null>(null);
  const [liveSourceGuard, setLiveSourceGuard] = useState<any | null>(null);
  const [sourceCheckMessage, setSourceCheckMessage] = useState<string | null>(null);
  const [sourceCheckBusy, setSourceCheckBusy] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const analysisControllerRef = useRef<AbortController | null>(null);
  const sourceCheckControllerRef = useRef<AbortController | null>(null);
  const lastSourceCheckAtRef = useRef(0);
  const sourceCheckFailedRef = useRef(false);
  const pcmRecorderRef = useRef<{ stop: () => void; done: Promise<File> } | null>(null);
  const sensorTelemetryRef = useRef<SensorTelemetry | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiCached<Dog[]>("/api/dogs", { signal: controller.signal, ttlMs: 10_000 })
      .then((list) => {
        if (controller.signal.aborted) return;
        setDogs(list || []);
        if (list && list.length > 0) setDogId(list[0].id);
      })
      .catch((e: any) => {
        if (!controller.signal.aborted && e?.name !== "AbortError") {
          setErr(String(e?.message || "Failed to load companion profiles."));
        }
      });

    return () => {
      controller.abort();
      analysisControllerRef.current?.abort();
      sourceCheckControllerRef.current?.abort();
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function runAnalysis(file: File | Blob, mode: "mic" | "upload") {
    setErr(null);
    setSourceCheckMessage(null);
    if (mode === "mic") setProcessingMic(true);
    else setUploadingFile(true);

    analysisControllerRef.current?.abort();
    const controller = new AbortController();
    analysisControllerRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 180000);

    try {
      if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
      setLocalAudioUrl(URL.createObjectURL(file));

      const fd = new FormData();
      const fallbackName =
        mode === "mic" ? `mic-recording.${extensionForMime(file.type)}` : "recording.wav";
      fd.append("file", file, (file as File).name || fallbackName);
      if (dogId) fd.append("dog_id", dogId);
      fd.append("source", mode === "mic" ? "microphone" : "upload");

      const serverData = await api<any>("/api/recordings/analyze", {
        method: "POST",
        body: fd,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setRecResult(serverData);
    } catch (e: any) {
      if (controller.signal.aborted && !timedOut) return;
      setErr(timedOut || e?.name === "AbortError"
        ? "Audio analysis timed out. Please retry with a shorter clip."
        : String(e?.message || "Could not analyze audio."));
    } finally {
      window.clearTimeout(timeoutId);
      if (analysisControllerRef.current === controller) analysisControllerRef.current = null;
      if (!controller.signal.aborted || timedOut) {
        setProcessingMic(false);
        setUploadingFile(false);
      }
    }
  }

  async function checkLiveAudioSource(chunks: BlobPart[], mimeType: string) {
    await checkLiveAudioBlob(new Blob(chunks, { type: mimeType }), mimeType);
  }

  async function checkLiveAudioBlob(blob: Blob, mimeType: string) {
    const now = Date.now();
    if (
      sourceCheckFailedRef.current ||
      sourceCheckControllerRef.current ||
      now - lastSourceCheckAtRef.current < 8000
    ) return;
    if (blob.size < 4096) return;

    lastSourceCheckAtRef.current = now;
    const controller = new AbortController();
    sourceCheckControllerRef.current = controller;
    setSourceCheckBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", blob, `live-source-check.${extensionForMime(mimeType)}`);
      fd.append("source", "microphone");
      const result = await api<{ source_guard: any }>(
        "/api/recordings/source-check",
        { method: "POST", body: fd, signal: controller.signal },
        30000,
      );
      if (!controller.signal.aborted) {
        setLiveSourceGuard(result.source_guard);
        setSourceCheckMessage(null);
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        sourceCheckFailedRef.current = true;
        const reason = error instanceof Error ? ` (${error.message})` : "";
        setSourceCheckMessage(
          `Live source screening could not decode a recording chunk${reason}. The complete microphone recording will still receive the same source check before classification.`,
        );
      }
    } finally {
      if (sourceCheckControllerRef.current === controller) {
        sourceCheckControllerRef.current = null;
        setSourceCheckBusy(false);
      }
    }
  }

  async function toggleMic() {
    if (uploadingFile || processingMic) return;

    if (recording) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      setRecording(false);
      if (pcmRecorderRef.current) {
        const rec = pcmRecorderRef.current;
        pcmRecorderRef.current = null;
        rec.stop();
        try {
          const wavFile = await rec.done;
          await runAnalysis(wavFile, "mic");
        } catch {
          setErr("Could not finalize microphone recording.");
        }
        return;
      }
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== "inactive") {
        mr.stop();
      }
      return;
    }

    unlockAudioPlayback();
    if (isNativeAndroid()) {
      window.CanineNative?.requestPermissions?.();
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setErr(
        "Live microphone recording is not supported in this browser/WebView. Please use Upload Dog Audio File (WAV, MP3, M4A, OGG, or WEBM)."
      );
      return;
    }

    // Prefer raw PCM WAV so live source checks and final analysis never depend on fragmented WebM/Opus containers.
    try {
      setErr(null);
      chunksRef.current = [];
      setLiveSourceGuard(null);
      setSourceCheckMessage(null);
      sourceCheckFailedRef.current = false;
      lastSourceCheckAtRef.current = Date.now();
      const rec = await recordPcmWav({
        maxSeconds: 120,
        chunkEveryMs: 8000,
        onChunk: (wavBlob) => {
          void checkLiveAudioBlob(wavBlob, "audio/wav");
        },
      });
      pcmRecorderRef.current = rec;
      setSecs(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setSecs((s) => s + 1), 1000);
      return;
    } catch {
      // MediaRecorder remains as a fallback for browsers with microphone support but no Web Audio recording path.
      if (typeof MediaRecorder === "undefined") {
        setErr("Microphone access was blocked or this browser cannot record audio. Use Upload Dog Audio File.");
        return;
      }
    }

    try {
      setErr(null);
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(buildMicrophoneConstraints(true));
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      streamRef.current = stream;
      chunksRef.current = [];
      setLiveSourceGuard(null);
      setSourceCheckMessage(null);
      sourceCheckFailedRef.current = false;
      lastSourceCheckAtRef.current = Date.now();
      const preferredMime = negotiateRecorderMimeType();
      const mr = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      const recordingMime = mr.mimeType || preferredMime || "audio/webm";

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
          void checkLiveAudioSource([...chunksRef.current], recordingMime);
        }
      };

      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recordingMime;
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size === 0) {
          setErr("Recorded audio was empty. Please record for at least 1 second and try again.");
          return;
        }
        await runAnalysis(blob, "mic");
      };

      mr.start(250);
      setSecs(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setSecs((s) => s + 1);
      }, 1000);
    } catch {
      setErr(
        "Microphone access was blocked. Allow Microphone permission in Android Settings / browser bar, or use Upload Dog Audio File."
      );
    }
  }

  const analysis = recResult?.analysis;
  const dogProfile = recResult?.dog_profile;
  const vocal = (analysis?.vocalization || "unknown").toUpperCase();

  return (
    <div className="stack-lg" style={{ maxWidth: 940, margin: "0 auto" }}>
      <div className="card stack" style={{ padding: "clamp(16px, 4vw, 30px)", borderRadius: 20, minWidth: 0 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ margin: "0 0 4px 0", fontSize: 24 }}>Acoustic Vocalization Analyzer</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Upload a recording or analyze a microphone clip. Human-imitation and non-canine screening runs before vocalization classification.
            </p>
          </div>

          {dogs.length > 0 && (
            <div style={{ minWidth: 220 }}>
              <select
                value={dogId}
                onChange={(e) => setDogId(e.target.value)}
                style={{ borderRadius: 999, padding: "8px 16px", fontWeight: 600 }}
              >
                {dogs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.breed || "Mixed Breed"})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {err && <div className="alert alert-error">{err}</div>}
        <DeviceSensorBar
          mode="input"
          onTelemetryChange={(t) => {
            sensorTelemetryRef.current = t;
          }}
        />
        {(recording || sourceCheckBusy || liveSourceGuard?.flagged || sourceCheckMessage) && (
          <div className={`alert ${liveSourceGuard?.flagged ? "alert-error" : ""}`} role={liveSourceGuard?.flagged ? "alert" : "status"}>
            {liveSourceGuard?.human_imitation_detected && (
              <strong>Human vocalization / possible imitation detected. </strong>
            )}
            {liveSourceGuard?.flagged
              ? liveSourceGuard.message
              : sourceCheckMessage || (sourceCheckBusy
                ? "Screening the microphone audio for human-vocal and non-canine cues…"
                : "Microphone source screening is active; the complete clip is checked again before classification.")}
          </div>
        )}
        {(processingMic || uploadingFile) && (
          <div className="alert" style={{ background: "rgba(124, 45, 18, 0.08)", border: "1px solid rgba(124, 45, 18, 0.25)", fontSize: 13 }}>
            Uploading and analyzing audio with the bioacoustic engine (first request after idle may take up to 60s while the server wakes up)…
          </div>
        )}

        <div className="grid-2" style={{ gap: 18, marginTop: 8 }}>
          <div
            style={{
              padding: 28,
              borderRadius: 16,
              background: recording ? "rgba(220, 38, 38, 0.06)" : "rgba(0,0,0,0.025)",
              border: recording ? "2px solid #dc2626" : "1px solid rgba(0,0,0,0.08)",
              textAlign: "center",
              opacity: uploadingFile ? 0.45 : 1,
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
              {recording ? `Recording Live (${secs}s)...` : "Option 1: Record Dog Live"}
            </div>
            <p className="muted" style={{ fontSize: 13, margin: "0 0 18px 0" }}>
              Click Start to record your dog, then stop to save the clip on this device.
            </p>
            <button
              type="button"
              className={recording ? "btn btn-danger" : "btn btn-primary"}
              disabled={uploadingFile || processingMic}
              onClick={toggleMic}
              style={{ borderRadius: 999, padding: "12px 28px", fontWeight: 600 }}
            >
              {processingMic
                ? "Saving Recording..."
                : recording
                ? "Stop & Save"
                : "Start Live Recording"}
            </button>
          </div>

          <div
            style={{
              padding: 28,
              borderRadius: 16,
              background: uploadingFile ? "rgba(124, 45, 18, 0.06)" : "rgba(0,0,0,0.025)",
              border: uploadingFile ? "2px solid #7c2d12" : "1px dashed rgba(0,0,0,0.18)",
              textAlign: "center",
              opacity: recording || processingMic ? 0.45 : 1,
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
              Option 2: Upload Dog Audio File
            </div>
            <p className="muted" style={{ fontSize: 13, margin: "0 0 18px 0" }}>
              Select any WAV, MP3, M4A, OGG, or WEBM recording from your computer.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) runAnalysis(f, "upload");
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={recording || processingMic || uploadingFile}
              onClick={() => fileInputRef.current?.click()}
              style={{ borderRadius: 999, padding: "12px 28px", fontWeight: 600 }}
            >
              {uploadingFile ? "Saving Audio..." : "Choose Audio File"}
            </button>
          </div>
        </div>
      </div>

      {recResult && analysis && (
        <div className="card stack" style={{ padding: "clamp(16px, 4vw, 32px)", borderRadius: 20, border: "2px solid #7c2d12", minWidth: 0 }}>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div className="row" style={{ gap: 10, alignItems: "center" }}>
              <span className={`badge ${analysis.abstained ? "warn" : "ok"}`} style={{ fontSize: 13, fontWeight: 700 }}>
                VOCALIZATION: {vocal}
              </span>
              {!analysis.abstained && Number.isFinite(Number(analysis.confidence)) && (
                <span className="badge">Heuristic class score {Math.round(Number(analysis.confidence) * 100)}%</span>
              )}
            </div>

            {dogProfile && (
              <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
                Calibrated for {dogProfile.name} ({dogProfile.breed})
              </span>
            )}
          </div>

          <BehaviorSummary behavior={analysis.behavior} features={analysis.features} />

          <div
            style={{
              padding: "22px 26px",
              borderRadius: 16,
              background: "linear-gradient(135deg, #1e1b18 0%, #3a2321 100%)",
              color: "#ffffff",
              marginTop: 4,
            }}
          >
            <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "#f5d0c5", fontWeight: 700 }}>
              Engine A Acoustic &amp; Behavioral Summary
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 8, lineHeight: 1.4 }}>
              {analysis.scenario?.spoken_meaning || analysis.explanation?.summary || analysis.explanation?.plain_language || "Acoustic analysis completed."}
            </div>
          </div>

          {(recResult.media_urls?.processed || localAudioUrl) && (
            <AudioPlayer
              mediaPath={recResult.media_urls?.processed || null}
              blobUrl={!recResult.media_urls?.processed ? localAudioUrl : null}
              title={`Processed Canine Audio (${(recResult.duration_sec || 0).toFixed(1)}s)`}
              downloadFilename={`caninesense-${recResult.id || "recording"}.wav`}
            />
          )}

          {(recResult.media_urls?.spectrogram_data || recResult.media_urls?.spectrogram || recResult.media_urls?.waveform) && (
            <SpectrogramViewer
              spectrogramDataPath={recResult.media_urls?.spectrogram_data}
              spectrogramImagePath={recResult.media_urls?.spectrogram}
              waveformPath={recResult.media_urls?.waveform}
            />
          )}

          <ResultView analysis={analysis} quality={recResult.quality} />

        </div>
      )}
    </div>
  );
}
