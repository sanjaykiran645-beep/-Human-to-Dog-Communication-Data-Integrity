import { clearAllLocalMedia } from "./localMedia";

export type Dog = {
  id: string;
  name: string;
  breed?: string | null;
  photoUrl?: string | null;
  avatar_url?: string | null;
  breed_photo_key?: string | null;
  sex?: string | null;
  age_years?: number | null;
  weight_kg?: number | null;
  notes?: string | null;
};

export type BackendHealth = {
  status?: string;
  model_artifact_status?: "Loaded" | "Fallback" | string;
  active_model?: string | null;
  inference_latency_ms?: number | null;
  inference_count?: number;
  source_guard?: {
    status: "Loaded" | "Fallback" | string;
    detector: string;
    calibration_status: string;
    feature_version?: string;
    evaluation?: Record<string, unknown> | null;
  } | null;
};

export type OfflineBenchmark = {
  balanced_accuracy: number;
  clip_count: number;
  dog_count: number;
  fold_count: number;
  dog_disjoint: boolean;
  protocol: string;
};

export type WorkspaceAnalytics = {
  offline_benchmark?: OfflineBenchmark | null;
};

export type StudyParticipant = {
  id: string;
  pseudonym: string;
  breed?: string | null;
  sex?: string | null;
  age_years?: number | null;
  familiarity_with_target_action: string;
  owner_consent_confirmed: boolean;
  welfare_review_confirmed: boolean;
  created_at: string;
};

export type ExperimentalCue = {
  id: string;
  cue_label: string;
  target_intention: string;
  action_category: string;
  target_action_description: string;
  f0_hz: number;
  peak_spl_dba: number;
  sha256: string;
  cue_version: number;
  is_active: boolean;
  created_at: string;
};

export type TrialSchedule = {
  id: string;
  participant_pseudonym: string;
  cue_label: string;
  session_number: number;
  randomization_seed: number;
  planned_conditions: string[];
  total_trials: number;
};

export type BehaviouralTrial = {
  id: string;
  participant_id: string;
  session_id: string;
  trial_order: number;
  experimental_condition: string;
  outcome_category: string;
  latency_to_orient_ms?: number | null;
  latency_to_action_ms?: number | null;
  measured_spl_dba: number;
  freezing_observed: boolean;
  abort_triggered: boolean;
  is_valid: boolean;
  created_at: string;
};

export type ExperimentalMetrics = {
  status: string;
  sample_size_assessment: {
    total_trials_recorded: number;
    valid_evaluated_trials: number;
    excluded_confounded_trials: number;
    exclusion_rate: number;
    distinct_participants_evaluated: number;
    pilot_minimum_met: boolean;
  };
  target_cue_metrics: {
    target_presentations: number;
    correct_action_rate: number;
    attention_only_rate: number;
    incorrect_action_rate: number;
    no_response_rate: number;
    latency_to_orient: { median_ms: number | null; q25_ms: number | null; q75_ms: number | null };
    latency_to_action: { median_ms: number | null; q25_ms: number | null; q75_ms: number | null };
  };
  discrimination_and_controls: {
    acoustic_discrimination_ratio: number;
    target_response_rate: number;
    control_response_rate: number;
    control_breakdown: Record<string, unknown>;
  };
  learning_and_habituation: {
    session_learning_trajectory: Array<{
      session_id: string;
      correct_action_rate: number;
      correct_actions: number;
      target_trials: number;
      date: string;
    }>;
    mean_habituation_index: number | null;
    habituation_interpretation: string;
  };
  animal_welfare_and_safety: {
    volume_cap_strictly_enforced: boolean;
    max_volume_cap_dba: number;
    welfare_aborts_count: number;
    welfare_abort_rate: number;
    freezing_episodes_count: number;
    freezing_rate: number;
    safety_assessment: string;
  };
};

function migrateLocalWorkspace() {
  let legacyUserId = "demo";
  try {
    const rawUser = localStorage.getItem("cs_user");
    if (rawUser) {
      const user: unknown = JSON.parse(rawUser);
      if (user && typeof user === "object" && "id" in user && typeof user.id === "string" && user.id) {
        legacyUserId = user.id;
      }
    }
  } catch {
    throw new Error("Could not identify the legacy local workspace for safe migration.");
  }
  const namespaces = [
    ["cs_dogs_v1_", "cs_dogs_v1_demo"],
    ["cs_recs_v1_", "cs_recs_v1_demo"],
    ["cs_comm_v1_", "cs_comm_v1_demo"],
  ];
  for (const [prefix, target] of namespaces) {
    const merged = new Map<string, Record<string, unknown>>();
    const source = `${prefix}${legacyUserId}`;
    if (source !== target) {
      try {
        const records: unknown = JSON.parse(localStorage.getItem(source) || "[]");
        if (Array.isArray(records)) {
          for (const record of records) {
            if (record && typeof record === "object" && "id" in record) {
              merged.set(String(record.id), record as Record<string, unknown>);
            }
          }
        }
      } catch {
        throw new Error(`Could not migrate local workspace data from ${source}.`);
      }
    }
    try {
      const current: unknown = JSON.parse(localStorage.getItem(target) || "[]");
      if (Array.isArray(current)) {
        for (const record of current) {
          if (record && typeof record === "object" && "id" in record) {
            merged.set(String(record.id), record as Record<string, unknown>);
          }
        }
      }
      if (merged.size) localStorage.setItem(target, JSON.stringify([...merged.values()]));
    } catch (error) {
      throw new Error(`Could not initialize local workspace data: ${String(error)}`);
    }
  }
  localStorage.removeItem("cs_token");
  localStorage.removeItem("cs_user");
  localStorage.removeItem("cs_backend_url");
  localStorage.removeItem("cs_demo_mode");
  localStorage.removeItem("caninesense_demo");
}

migrateLocalWorkspace();

const DEFAULT_PROD_API = "https://caninesense-backend.onrender.com";
const ANALYZE_TIMEOUT_MS = 180_000;
const STANDARD_TIMEOUT_MS = 45_000;
type CachedRead = { expiresAt: number; value: unknown };
type InFlightRead = {
  controller: AbortController;
  promise: Promise<unknown>;
  subscribers: number;
  settled: boolean;
};
const apiReadCache = new Map<string, CachedRead>();
const inFlightReads = new Map<string, InFlightRead>();

export function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (import.meta.env.DEV) return "";
  return DEFAULT_PROD_API;
}

export const API_BASE = resolveApiBase();

const WORKSPACE_STORAGE_KEY = "cs_workspace_key";

export function historyCacheKey(): string {
  return "cs_saved_history_local";
}

function generateWorkspaceKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getOrCreateWorkspaceKey(): string {
  if (typeof localStorage === "undefined") return generateWorkspaceKey();
  const existing = (localStorage.getItem(WORKSPACE_STORAGE_KEY) || "").trim();
  if (/^[A-Za-z0-9._-]{16,128}$/.test(existing)) {
    return existing;
  }
  const fresh = generateWorkspaceKey();
  localStorage.setItem(WORKSPACE_STORAGE_KEY, fresh);
  return fresh;
}

export function getMaskedWorkspaceKey(): string {
  const key = getOrCreateWorkspaceKey();
  return `ws-••••-${key.slice(-6)}`;
}

export function clearLocalWorkspaceCache(): void {
  apiReadCache.clear();
  if (typeof localStorage === "undefined") return;
  const keysToDelete: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k) continue;
    if (
      k === historyCacheKey() ||
      k === "cs_active_dog_id" ||
      k.startsWith("cs_dogs_v1") ||
      k.startsWith("cs_recs_v1") ||
      k.startsWith("cs_comm_v1") ||
      k.startsWith("cs_experiment_")
    ) {
      keysToDelete.push(k);
    }
  }
  keysToDelete.forEach((k) => localStorage.removeItem(k));
}

export function rotateWorkspaceKey(): string {
  const fresh = generateWorkspaceKey();
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, fresh);
  }
  clearLocalWorkspaceCache();
  return fresh;
}

export async function deleteWorkspaceData(): Promise<void> {
  await api("/api/workspace", { method: "DELETE" });
  await clearAllLocalMedia();
  rotateWorkspaceKey();
}

function buildAuthHeaders(existing?: HeadersInit, isFormData = false): Headers {
  const headers = new Headers(existing || {});
  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const wsKey = getOrCreateWorkspaceKey();
  if (!headers.has("X-Workspace-Key")) {
    headers.set("X-Workspace-Key", wsKey);
  }
  return headers;
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal | null): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      window.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

export async function api<T>(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  const isAnalyze = path.includes("/recordings/analyze") || path.includes("/recordings/quick-analyze");
  const method = (init.method || "GET").toUpperCase();
  const effectiveTimeout = timeoutMs ?? (isAnalyze ? ANALYZE_TIMEOUT_MS : STANDARD_TIMEOUT_MS);
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  const headers = buildAuthHeaders(init.headers, isFormData);
  const url = path.startsWith("http://") || path.startsWith("https://") ? path : `${API_BASE}${path}`;
  const { signal, cleanup, didTimeout } = combineSignals(effectiveTimeout, init.signal);

  try {
    const res = await fetch(url, { ...init, headers, signal });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        try {
          const body = await res.json();
          if (body && typeof body.detail === "string" && body.detail) {
            detail = body.detail;
          }
        } catch {
          // ignore JSON parse errors
        }
      } else {
        try {
          const text = await res.text();
          if (text.trim()) detail = text.trim().slice(0, 240);
        } catch {
          // ignore text read errors
        }
      }
      throw new Error(detail);
    }
    if (method !== "GET") {
      if (path.startsWith("/api/dogs")) invalidateCachedApiPath("/api/dogs");
      if (path.includes("/recordings/analyze") || path.includes("/recordings/quick-analyze")) {
        invalidateCachedApiPath("/api/health");
        invalidateCachedApiPath("/api/analytics");
      }
    }
    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      if (didTimeout()) {
        throw new Error(
          isAnalyze
            ? "Audio analysis timed out while waiting for the bioacoustic engine. If the server was waking up, please retry."
            : "Request timed out while waiting for the backend server. Please retry."
        );
      }
      throw err;
    }
    if (err instanceof TypeError) {
      throw new Error("Could not reach the bioacoustic backend server. Check your internet connection or wait for the server to wake up.");
    }
    throw err;
  } finally {
    cleanup();
  }
}

function apiReadKey(path: string): string {
  return `${getOrCreateWorkspaceKey()}|${API_BASE}${path}`;
}

function invalidateCachedApiPath(path: string) {
  const suffix = `|${API_BASE}${path}`;
  for (const key of apiReadCache.keys()) {
    if (key.endsWith(suffix)) apiReadCache.delete(key);
  }
  for (const [key, entry] of inFlightReads) {
    if (!key.endsWith(suffix)) continue;
    inFlightReads.delete(key);
    entry.controller.abort();
  }
}

function abortError(): Error {
  const error = new Error("The request was cancelled because its consumer was removed.");
  error.name = "AbortError";
  return error;
}

export function apiCached<T>(
  path: string,
  options: { signal?: AbortSignal; ttlMs?: number } = {},
): Promise<T> {
  const { signal, ttlMs = 5_000 } = options;
  if (signal?.aborted) return Promise.reject(abortError());

  const key = apiReadKey(path);
  const cached = apiReadCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value as T);
  if (cached) apiReadCache.delete(key);

  let entry = inFlightReads.get(key);
  if (entry?.controller.signal.aborted) {
    inFlightReads.delete(key);
    entry = undefined;
  }
  if (!entry) {
    const controller = new AbortController();
    const nextEntry: InFlightRead = {
      controller,
      promise: Promise.resolve(undefined),
      subscribers: 0,
      settled: false,
    };
    nextEntry.promise = api<unknown>(path, { signal: controller.signal }).then((value) => {
      if (ttlMs > 0) apiReadCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    }).finally(() => {
      nextEntry.settled = true;
      if (inFlightReads.get(key) === nextEntry) inFlightReads.delete(key);
    });
    inFlightReads.set(key, nextEntry);
    entry = nextEntry;
  }

  const sharedEntry = entry;
  return new Promise<T>((resolve, reject) => {
    let subscribed = true;
    sharedEntry.subscribers += 1;
    const release = () => {
      if (!subscribed) return;
      subscribed = false;
      signal?.removeEventListener("abort", onAbort);
      sharedEntry.subscribers -= 1;
      if (!sharedEntry.subscribers && !sharedEntry.settled) {
        if (inFlightReads.get(key) === sharedEntry) inFlightReads.delete(key);
        sharedEntry.controller.abort();
      }
    };
    const onAbort = () => {
      release();
      reject(abortError());
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    sharedEntry.promise.then(
      (value) => {
        if (!subscribed) return;
        release();
        resolve(value as T);
      },
      (error: unknown) => {
        if (!subscribed) return;
        release();
        reject(error);
      },
    );
  });
}

export async function mediaUrl(path: string, externalSignal?: AbortSignal): Promise<string> {
  if (!path) throw new Error("Empty media path");
  if (path.startsWith("blob:") || path.startsWith("data:")) {
    return path;
  }
  const isAbsolute = path.startsWith("http://") || path.startsWith("https://");
  if (isAbsolute && API_BASE && !path.startsWith(API_BASE)) {
    return path;
  }
  const url = isAbsolute ? path : `${API_BASE}${path}`;
  const headers = buildAuthHeaders(undefined, true);
  const { signal, cleanup } = combineSignals(STANDARD_TIMEOUT_MS, externalSignal);
  try {
    const res = await fetch(url, { headers, signal });
    if (!res.ok) {
      throw new Error(`Failed to load media (${res.status})`);
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } finally {
    cleanup();
  }
}

export async function warmupBackend(
  onSlowWakeup?: (waking: boolean) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  let slowTimer: number | null = null;
  if (onSlowWakeup) {
    slowTimer = window.setTimeout(() => {
      if (!signal?.aborted) onSlowWakeup(true);
    }, 3000);
  }
  try {
    await apiCached<unknown>("/api/health", { signal, ttlMs: 5_000 });
    return true;
  } catch {
    return false;
  } finally {
    if (slowTimer !== null) window.clearTimeout(slowTimer);
    if (!signal?.aborted) onSlowWakeup?.(false);
  }
}
