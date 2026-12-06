/**
 * Client-side Bioacoustic Engine & Local Storage Provider.
 * Allows the CanineSense AI application to function 100% interactively on static hosts
 * such as GitHub Pages (where no Python/FastAPI backend container is present).
 */

import type { Dog } from "./api";
import { synthesizeProfileFallbackWav } from "./audio/canineSynth";
import { deleteLocalRecording, getLocalRecordingUrl, saveLocalRecording } from "./localMedia";

// Helper to generate a realistic waveform PNG via HTML5 Canvas
export function generateWaveformPng(): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 140;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // Background
  ctx.fillStyle = "#F7F2E8";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Grid
  ctx.strokeStyle = "#E8DFD2";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 40; x < canvas.width; x += 60) {
    ctx.moveTo(x, 10);
    ctx.lineTo(x, canvas.height - 20);
  }
  ctx.moveTo(40, canvas.height / 2);
  ctx.lineTo(canvas.width - 20, canvas.height / 2);
  ctx.stroke();

  // Waveform envelope
  ctx.strokeStyle = "#762F3D";
  ctx.lineWidth = 2;
  ctx.beginPath();
  const midY = canvas.height / 2;
  const numPoints = 120;
  for (let i = 0; i < numPoints; i++) {
    const x = 40 + (i / numPoints) * (canvas.width - 60);
    const env = Math.exp(-Math.pow((i - 40) / 25, 2)) * 0.9 + Math.exp(-Math.pow((i - 80) / 20, 2)) * 0.7;
    const amp = Math.sin(i * 0.8) * Math.cos(i * 0.25) * env * 50;
    if (i === 0) ctx.moveTo(x, midY + amp);
    else ctx.lineTo(x, midY + amp);
  }
  ctx.stroke();

  // Axis labels
  ctx.fillStyle = "#6E6256";
  ctx.font = "10px sans-serif";
  ctx.fillText("0.0s", 40, canvas.height - 6);
  ctx.fillText("0.5s", canvas.width / 2, canvas.height - 6);
  ctx.fillText("1.0s", canvas.width - 40, canvas.height - 6);

  return canvas.toDataURL("image/png");
}

// Helper to generate a realistic STFT Spectrogram PNG via Canvas
export function generateSpectrogramPng(): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 200;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // Background
  ctx.fillStyle = "#1A1412";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw simulated harmonic spectrogram bands
  const imgData = ctx.createImageData(canvas.width, canvas.height);
  const data = imgData.data;

  for (let y = 0; y < canvas.height; y++) {
    const freq = (canvas.height - y) / canvas.height; // 0 to 1
    for (let x = 0; x < canvas.width; x++) {
      const t = x / canvas.width;
      const burst1 = Math.exp(-Math.pow((t - 0.35) / 0.12, 2));
      const burst2 = Math.exp(-Math.pow((t - 0.72) / 0.1, 2));
      const burst = burst1 + burst2;

      // Harmonics at multiples of F0 (~0.15, 0.3, 0.45, 0.6)
      const h1 = Math.exp(-Math.pow((freq - 0.14) / 0.03, 2));
      const h2 = Math.exp(-Math.pow((freq - 0.28) / 0.035, 2)) * 0.8;
      const h3 = Math.exp(-Math.pow((freq - 0.42) / 0.04, 2)) * 0.6;
      const h4 = Math.exp(-Math.pow((freq - 0.56) / 0.05, 2)) * 0.4;
      const noise = (Math.random() - 0.5) * 0.08;

      const intensity = Math.min(1, Math.max(0, (h1 + h2 + h3 + h4 + noise) * burst));
      const idx = (y * canvas.width + x) * 4;

      // Color mapping: dark purple -> terracotta -> gold -> cream
      data[idx] = Math.floor(intensity * 240); // R
      data[idx + 1] = Math.floor(intensity * intensity * 190); // G
      data[idx + 2] = Math.floor(Math.pow(intensity, 0.5) * 80 + 30); // B
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Overlay axes
  ctx.fillStyle = "#E8DFD2";
  ctx.font = "11px monospace";
  ctx.fillText("4 kHz", 10, 30);
  ctx.fillText("2 kHz", 10, 100);
  ctx.fillText("0 kHz", 10, 185);

  return canvas.toDataURL("image/png");
}

// Generate coherent canine-inspired synthetic WAV data URL via repaired DSP synthesizer
export function generateSyntheticWavUrl(freq = 260, duration = 0.8, profile = "bark"): string {
  return synthesizeProfileFallbackWav(profile, freq, duration).blobUrl;
}

// Client-side storage keys for demo preview
const KEY_DOGS = "cs_dogs_v1";
const KEY_RECS = "cs_recs_v1";
const KEY_COMM = "cs_comm_v1";

export async function getMockMediaUrl(path: string): Promise<string> {
  const mediaMatch = path.match(/\/api\/recordings\/([^/]+)\/media\/(?:original|processed)/);
  if (mediaMatch) {
    const storedUrl = await getLocalRecordingUrl(mediaMatch[1]);
    if (!storedUrl) throw new Error("The audio file is not present in this browser's local storage.");
    return storedUrl;
  }
  if (path.includes("waveform")) {
    return generateWaveformPng();
  }
  if (path.includes("spectrogram")) {
    return generateSpectrogramPng();
  }
  // Look up matching generated record if available so offline mode plays a verified real canine clip
  const match = path.match(/\/api\/communicate\/([^/]+)\/audio/);
  if (match) {
    const genId = match[1];
    try {
      const items: any[] = JSON.parse(localStorage.getItem(`${KEY_COMM}_demo`) || "[]");
      const found = items.find((item) => item.id === genId);
      if (found) {
        if (found.generation_method === "experimental_dsp") {
          const audio = synthesizeProfileFallbackWav(found.vocalization_target || "bark", found.f0_hz, found.duration_sec);
          return audio.blobUrl;
        }
        const slug = String(found.vocalization_target || "bark").toLowerCase();
        const allowed = new Set(["bark", "growl", "howl", "whine", "yip", "yelp", "whimper", "cry", "grunt", "groan", "pant"]);
        return `${import.meta.env.BASE_URL}canine-voices/${allowed.has(slug) ? slug : "bark"}.mp3`;
      }
    } catch {
      // fall through to default
    }
  }
  return `${import.meta.env.BASE_URL}canine-voices/bark.mp3`;
}

export async function handleMockApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const cleanPath = path.split("?")[0];

  // Helper to parse JSON body
  let body: any = {};
  if (init.body && typeof init.body === "string") {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = {};
    }
  }

  const experimentKeys = {
    participants: "cs_experiment_participants_v1",
    cues: "cs_experiment_cues_v1",
    trials: "cs_experiment_trials_v1",
    schedules: "cs_experiment_schedules_v1",
    preregistrations: "cs_experiment_preregistrations_v1",
  };
  const readList = (key: string): any[] => {
    const stored = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(stored)) throw new Error(`Local experiment log is invalid: ${key}`);
    return stored;
  };
  const writeList = (key: string, value: any[]) => localStorage.setItem(key, JSON.stringify(value));

  // 4. HEALTH CHECK
  if (cleanPath === "/api/health") {
    return {
      status: "ok",
      version: "1.0.0",
      decoder: {
        ffmpeg_available: true,
        ffmpeg_version: "WebAudio/DSP Native Simulation",
        soundfile_wav: true,
        supported_with_ffmpeg: ["wav", "mp3", "m4a", "ogg", "webm", "flac"],
      },
    } as unknown as T;
  }

  // 5. DOGS (Canine Profiles)
  const dogKey = `${KEY_DOGS}_demo`;
  if (cleanPath === "/api/dogs") {
    if (method === "GET") {
      let dogs: Dog[] = [];
      try {
        dogs = JSON.parse(localStorage.getItem(dogKey) || "[]");
      } catch {
        dogs = [];
      }
      return dogs as unknown as T;
    }

    if (method === "POST") {
      let dogs: Dog[] = [];
      try {
        dogs = JSON.parse(localStorage.getItem(dogKey) || "[]");
      } catch {
        dogs = [];
      }
      const newDog: Dog = {
        id: "dog_" + Math.random().toString(36).slice(2, 9),
        name: body.name || "Canine",
        breed: body.breed || null,
        sex: body.sex || null,
        age_years: body.age_years ? Number(body.age_years) : null,
        weight_kg: body.weight_kg ? Number(body.weight_kg) : null,
        notes: body.notes || null,
      };
      dogs.push(newDog);
      localStorage.setItem(dogKey, JSON.stringify(dogs));
      return newDog as unknown as T;
    }
  }

  if (cleanPath.startsWith("/api/dogs/") && method === "PATCH") {
    const dogId = cleanPath.replace("/api/dogs/", "");
    let dogs: Dog[] = [];
    try {
      dogs = JSON.parse(localStorage.getItem(dogKey) || "[]");
    } catch {
      dogs = [];
    }
    const idx = dogs.findIndex((d) => d.id === dogId);
    if (idx !== -1) {
      dogs[idx] = {
        ...dogs[idx],
        name: body.name || dogs[idx].name,
        breed: body.breed !== undefined ? body.breed : dogs[idx].breed,
        sex: body.sex !== undefined ? body.sex : dogs[idx].sex,
        age_years: body.age_years !== undefined ? body.age_years : dogs[idx].age_years,
        weight_kg: body.weight_kg !== undefined ? body.weight_kg : dogs[idx].weight_kg,
        notes: body.notes !== undefined ? body.notes : dogs[idx].notes,
      };
      localStorage.setItem(dogKey, JSON.stringify(dogs));
      return dogs[idx] as unknown as T;
    }
    return {} as unknown as T;
  }

  if (cleanPath.startsWith("/api/dogs/") && method === "DELETE") {
    const dogId = cleanPath.replace("/api/dogs/", "");
    let dogs: Dog[] = [];
    try {
      dogs = JSON.parse(localStorage.getItem(dogKey) || "[]");
    } catch {
      dogs = [];
    }
    dogs = dogs.filter((d) => d.id !== dogId);
    localStorage.setItem(dogKey, JSON.stringify(dogs));
    return undefined as unknown as T;
  }

  if (cleanPath.startsWith("/api/experiments/")) {
    const participants = readList(experimentKeys.participants);
    const cues = readList(experimentKeys.cues);
    const trials = readList(experimentKeys.trials);
    const preregistrations = readList(experimentKeys.preregistrations);
    if (cleanPath === "/api/experiments/participants") {
      if (method === "GET") return participants as unknown as T;
      if (method === "POST") {
        const participant = { ...body, id: `participant_${crypto.randomUUID()}`, created_at: new Date().toISOString() };
        writeList(experimentKeys.participants, [participant, ...participants]);
        return participant as unknown as T;
      }
    }
    if (cleanPath === "/api/experiments/cues") {
      if (method === "GET") return cues as unknown as T;
      if (method === "POST") {
        const cue = {
          ...body,
          id: `cue_${crypto.randomUUID()}`,
          sha256: "",
          cue_version: 1,
          is_active: true,
          created_at: new Date().toISOString(),
        };
        writeList(experimentKeys.cues, [cue, ...cues]);
        return cue as unknown as T;
      }
    }
    if (cleanPath === "/api/experiments/trials") {
      if (method === "GET") return trials as unknown as T;
      if (method === "POST") {
        const trial = {
          ...body,
          id: `trial_${crypto.randomUUID()}`,
          trial_order: body.trial_order_in_session,
          is_valid: Boolean(body.is_valid),
          created_at: new Date().toISOString(),
        };
        writeList(experimentKeys.trials, [trial, ...trials]);
        return trial as unknown as T;
      }
    }
    if (cleanPath === "/api/experiments/metrics" && method === "GET") {
      const valid = trials.filter((trial) => trial.is_valid);
      const target = valid.filter((trial) => String(trial.experimental_condition).includes("target"));
      const control = valid.filter((trial) => String(trial.experimental_condition).includes("control"));
      const count = (rows: any[], outcome: string) => rows.filter((trial) => trial.outcome_category === outcome).length;
      const rate = (rows: any[], outcome: string) => rows.length ? count(rows, outcome) / rows.length : null;
      const quantile = (rows: any[], key: string, fraction: number) => {
        const values = rows.map((row) => Number(row[key])).filter(Number.isFinite).sort((a, b) => a - b);
        return values.length ? values[Math.min(values.length - 1, Math.floor((values.length - 1) * fraction))] : null;
      };
      const sessions = new Map<string, any[]>();
      valid.forEach((trial) => {
        const list = sessions.get(trial.session_id) || [];
        list.push(trial);
        sessions.set(trial.session_id, list);
      });
      return {
        status: valid.length ? "local_observations" : "insufficient_data",
        sample_size_assessment: {
          total_trials_recorded: trials.length,
          valid_evaluated_trials: valid.length,
          excluded_confounded_trials: trials.length - valid.length,
          exclusion_rate: trials.length ? (trials.length - valid.length) / trials.length : 0,
          distinct_participants_evaluated: new Set(valid.map((trial) => trial.participant_id)).size,
          pilot_minimum_met: false,
        },
        target_cue_metrics: {
          target_presentations: target.length,
          correct_action_rate: rate(target, "correct_target_action"),
          attention_only_rate: rate(target, "attention_only"),
          incorrect_action_rate: rate(target, "incorrect_action"),
          no_response_rate: rate(target, "no_observable_response"),
          latency_to_orient: { median_ms: quantile(target, "latency_to_orient_ms", 0.5), q25_ms: quantile(target, "latency_to_orient_ms", 0.25), q75_ms: quantile(target, "latency_to_orient_ms", 0.75) },
          latency_to_action: { median_ms: quantile(target, "latency_to_action_ms", 0.5), q25_ms: quantile(target, "latency_to_action_ms", 0.25), q75_ms: quantile(target, "latency_to_action_ms", 0.75) },
        },
        discrimination_and_controls: {
          acoustic_discrimination_ratio: target.length && control.length ? (rate(target, "correct_target_action") || 0) - (rate(control, "correct_target_action") || 0) : null,
          target_response_rate: rate(target, "correct_target_action"),
          control_response_rate: rate(control, "correct_target_action"),
          control_breakdown: {},
        },
        learning_and_habituation: {
          session_learning_trajectory: [...sessions.entries()].map(([session_id, rows]) => ({
            session_id,
            correct_action_rate: rate(rows, "correct_target_action"),
            correct_actions: count(rows, "correct_target_action"),
            target_trials: rows.length,
            date: rows[0]?.created_at || "",
          })),
          mean_habituation_index: null,
          habituation_interpretation: "Not estimated from the available local trial records.",
        },
        animal_welfare_and_safety: {
          volume_cap_strictly_enforced: trials.every((trial) => Number(trial.measured_spl_dba) <= 75),
          max_volume_cap_dba: 75,
          welfare_aborts_count: trials.filter((trial) => trial.abort_triggered).length,
          welfare_abort_rate: trials.length ? trials.filter((trial) => trial.abort_triggered).length / trials.length : null,
          freezing_episodes_count: trials.filter((trial) => trial.freezing_observed).length,
          freezing_rate: trials.length ? trials.filter((trial) => trial.freezing_observed).length / trials.length : null,
          safety_assessment: trials.length ? "Calculated from locally stored trial entries." : "No trials recorded yet.",
        },
      } as unknown as T;
    }
    if (cleanPath === "/api/experiments/schedules" && method === "POST") {
      const participant = participants.find((entry) => entry.id === body.participant_id);
      const cue = cues.find((entry) => entry.id === body.cue_id);
      const total = Math.max(1, Math.min(100, Number(body.total_trials) || 1));
      const conditions = Array.from({ length: total }, (_, index) =>
        ["target_engine_b_cue", "control_silence", "control_familiar_command", "control_unfamiliar_cue"][index % 4]
      );
      let state = Number(body.randomization_seed) >>> 0;
      for (let index = conditions.length - 1; index > 0; index--) {
        state = (1664525 * state + 1013904223) >>> 0;
        const swap = state % (index + 1);
        [conditions[index], conditions[swap]] = [conditions[swap], conditions[index]];
      }
      const schedule = {
        id: `schedule_${crypto.randomUUID()}`,
        participant_pseudonym: participant?.pseudonym || "unassigned",
        cue_label: cue?.cue_label || "unassigned",
        session_number: body.session_number,
        randomization_seed: body.randomization_seed,
        planned_conditions: conditions,
        total_trials: total,
      };
      writeList(experimentKeys.schedules, [schedule, ...readList(experimentKeys.schedules)]);
      return schedule as unknown as T;
    }
    const reviewMatch = cleanPath.match(/^\/api\/experiments\/trials\/([^/]+)\/reviews$/);
    if (reviewMatch && method === "POST") {
      const index = trials.findIndex((trial) => trial.id === reviewMatch[1]);
      if (index < 0) throw new Error("The selected local trial could not be found.");
      trials[index] = { ...trials[index], review: { ...body, created_at: new Date().toISOString() } };
      writeList(experimentKeys.trials, trials);
      return trials[index].review as unknown as T;
    }
    if (cleanPath === "/api/experiments/preregistrations") {
      if (method === "GET") return preregistrations as unknown as T;
      if (method === "POST") {
        const entry = { ...body, id: `prereg_${crypto.randomUUID()}`, created_at: new Date().toISOString() };
        writeList(experimentKeys.preregistrations, [entry, ...preregistrations]);
        return entry as unknown as T;
      }
    }
    if (cleanPath === "/api/experiments/export") {
      return {
        participants,
        cues,
        trials,
        schedules: readList(experimentKeys.schedules),
        preregistrations,
      } as unknown as T;
    }
    throw new Error(`Unsupported local experiment operation: ${method} ${cleanPath}`);
  }

  // 6. RECORDINGS (Engine A Analysis)
  const recKey = `${KEY_RECS}_demo`;
  if (cleanPath === "/api/recordings" && method === "GET") {
    let recs: any[] = [];
    try {
      recs = JSON.parse(localStorage.getItem(recKey) || "[]");
    } catch {
      recs = [];
    }
    return recs as unknown as T;
  }

  if (cleanPath === "/api/recordings/analyze" && method === "POST") {
    const form = init.body instanceof FormData ? init.body : null;
    const audio = form?.get("file");
    if (!(audio instanceof Blob) || audio.size === 0) {
      throw new Error("Choose a non-empty audio recording to save on this device.");
    }

    const recId = "rec_" + Math.random().toString(36).slice(2, 10);
    await saveLocalRecording(recId, audio);
    const dogId = String(form?.get("dog_id") || "") || null;
    let dogProfile: Dog | null = null;
    if (dogId) {
      const dogs: Dog[] = JSON.parse(localStorage.getItem(dogKey) || "[]");
      dogProfile = dogs.find((dog) => dog.id === dogId) || null;
    }
    const analysis = {
      id: "an_" + Math.random().toString(36).slice(2, 10),
      recording_id: recId,
      dog_id: dogId,
      model_version: null,
      behavior_model_version: null,
      vocalization: "unknown",
      confidence: null,
      abstained: true,
      probabilities: {},
      features: {},
      behavior: {
        context: null,
        insufficient_evidence: true,
        rationale: "This local-only workspace saves recordings but does not run the CanineSense classifier.",
        valence_label: "undetermined",
        arousal_label: "unavailable",
        body_language_cues: ["Observe posture, ears, tail, gaze, and the surrounding situation."],
        owner_guidance: "No behavioral interpretation is available in local-only mode. Avoid inferring intent from sound alone.",
        veterinary_guidance: "Consult a veterinarian for sudden vocal changes, signs of pain, or breathing difficulty.",
        profile_calibration: dogProfile ? { breed: dogProfile.breed || "Mixed Breed" } : {},
      },
      explanation: {
        summary: "Recording saved locally. Classifier and acoustic feature extraction are unavailable in this local-only build.",
        limitations: ["No vocalization class or behavioral inference was produced."],
      },
    };

    const newRec = {
      id: recId,
      dog_id: dogId,
      dog_profile: dogProfile,
      original_filename: "local-dog-vocalization",
      duration_sec: null,
      file_size: audio.size,
      quality_status: "not_assessed",
      source: String(form?.get("source") || "upload"),
      created_at: new Date().toISOString(),
      has_analysis: true,
      media_urls: {
        processed: `/api/recordings/${recId}/media/processed`,
        original: `/api/recordings/${recId}/media/original`,
      },
      analysis,
    };

    let recs: any[] = [];
    try {
      recs = JSON.parse(localStorage.getItem(recKey) || "[]");
    } catch {
      recs = [];
    }
    recs.unshift(newRec);
    localStorage.setItem(recKey, JSON.stringify(recs));
    return newRec as unknown as T;
  }

  // 8. COMMUNICATE (Engine B)
  const commKey = `${KEY_COMM}_demo`;
  if (cleanPath === "/api/communicate") {
    if (method === "GET") {
      let items: any[] = [];
      try {
        items = JSON.parse(localStorage.getItem(commKey) || "[]");
      } catch {
        items = [];
      }
      return items as unknown as T;
    }
  }

  if (cleanPath === "/api/communicate/intent" && method === "POST") {
    const text = (body.text || "").toLowerCase();
    let cat = "BARK";
    let intent = "ATTENTION_PLAY";
    if (text.includes("play") || text.includes("happy")) {
      cat = "BARK";
      intent = "PLAYFUL_INVITATION";
    } else if (text.includes("quiet") || text.includes("stop")) {
      cat = "GROWL";
      intent = "FIRM_DISSUASION";
    } else if (text.includes("come") || text.includes("here")) {
      cat = "WHINE";
      intent = "AFFILIATIVE_CALL";
    }

    return {
      intent,
      selected_synthesis_profile: cat,
      target_duration_sec: 1.2,
      target_pitch_hz: 240,
      needs_clarification: false,
      reference_category: cat,
      reference_candidates: [
        {
          asset_id: `ref_${cat.toLowerCase()}_01`,
          effective_category: cat,
          duration_sec: 1.15,
          provenance: "Canine bioacoustic reference library",
          technical_validation_status: "valid_canine_reference",
        },
        {
          asset_id: `ref_${cat.toLowerCase()}_02`,
          effective_category: cat,
          duration_sec: 1.35,
          provenance: "Canine bioacoustic reference library",
          technical_validation_status: "valid_canine_reference",
        },
      ],
    } as unknown as T;
  }

  if (cleanPath === "/api/communicate/generate" && method === "POST") {
    const genId = "gen_" + Math.random().toString(36).slice(2, 10);
    const cat = body.vocalization_target || "bark";
    const synthOut = synthesizeProfileFallbackWav(cat, body.pitch_hz, body.duration_sec);
    URL.revokeObjectURL(synthOut.blobUrl);
    const newGen = {
      status: "ok",
      id: genId,
      intent: {
        intent: body.intent_override || "general",
        confidence: 0.75,
        reason: "Offline repaired DSP preview.",
      },
      generated: {
        id: genId,
        source_text: "Experimental synthetic audio",
        vocalization_target: cat,
        generation_method: body.generation_method || "experimental_dsp",
        output_classification: "Experimental Synthetic DSP Preview",
        is_synthetic: true,
        audio_url: `/api/communicate/${genId}/audio`,
        waveform_url: `/api/communicate/${genId}/waveform`,
        spectrogram_url: `/api/communicate/${genId}/spectrogram`,
        created_at: new Date().toISOString(),
        params: {
          sr: synthOut.sampleRate,
          duration: synthOut.durationSec,
          f0_base_hz: synthOut.f0Hz,
          formants_hz: synthOut.formantsHz,
          n_events: synthOut.burstCount,
          output_peak: synthOut.peak,
          output_rms: synthOut.rms,
          validation: {
            valid: true,
            sample_rate: synthOut.sampleRate,
            duration_sec: synthOut.durationSec,
            rms: synthOut.rms,
            peak: synthOut.peak,
            dc_offset: synthOut.dcOffset,
            clipping_ratio: 0,
          },
        },
        disclaimer: "Experimental Synthetic DSP Output (Offline Preview): Not a real dog recording and does not prove canine comprehension.",
      },
      intent_text: "Experimental synthetic audio",
      vocalization_target: cat,
      generation_method: body.generation_method || "experimental_dsp",
      duration_sec: synthOut.durationSec,
      f0_hz: synthOut.f0Hz,
      audio_url: `/api/communicate/${genId}/audio`,
      waveform_url: `/api/communicate/${genId}/waveform`,
      spectrogram_url: `/api/communicate/${genId}/spectrogram`,
      created_at: new Date().toISOString(),
      validation_status: "CANINE_ACCEPTABLE",
      feedback: null,
      responses: [],
    };

    let items: any[] = [];
    try {
      items = JSON.parse(localStorage.getItem(commKey) || "[]");
    } catch {
      items = [];
    }
    items.unshift(newGen);
    localStorage.setItem(commKey, JSON.stringify(items));
    return newGen as unknown as T;
  }

  if (cleanPath === "/api/communicate/references") {
    return {
      total_assets: 134,
      categories: ["BARK", "GROWL", "HOWL", "WHINE", "YIP", "YELP", "WHIMPER", "CRY", "GRUNT", "GROAN", "PANT"],
      assets: [
        {
          asset_id: "ref_bark_01",
          effective_category: "BARK",
          duration_sec: 1.25,
          technical_validation_status: "valid_canine_reference",
          provenance: "Canine bioacoustic reference archive",
        },
        {
          asset_id: "ref_growl_01",
          effective_category: "GROWL",
          duration_sec: 1.8,
          technical_validation_status: "valid_canine_reference",
          provenance: "Canine bioacoustic reference archive",
        },
        {
          asset_id: "ref_whine_01",
          effective_category: "WHINE",
          duration_sec: 0.95,
          technical_validation_status: "valid_canine_reference",
          provenance: "Canine bioacoustic reference archive",
        },
      ],
    } as unknown as T;
  }

  // 9. BLIND TEST PROTOCOL
  if (cleanPath === "/api/communicate/blind-test") {
    return {
      protocol_version: "1.0",
      human_listening_evaluation_status: "PENDING",
      total_blind_samples: 44,
      total_submissions: 0,
      unique_reviewers_count: 0,
      samples: Array.from({ length: 44 }, (_, i) => ({
        sample_id: `blind_${String(i + 1).padStart(3, "0")}`,
        blind_code: `BLD-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        duration_sec: 1.25,
        audio_url: `/api/communicate/blind-test/blind_${String(i + 1).padStart(3, "0")}/audio`,
      })),
      submissions: [],
    } as unknown as T;
  }

  if (cleanPath === "/api/communicate/blind-test/submit" && method === "POST") {
    return {
      submission_id: "sub_" + Math.random().toString(36).slice(2, 9),
      sample_id: body.sample_id,
      revealed_ground_truth: {
        intended_category: body.perceived_category || "BARK",
        generation_method: "GENUINE_CANINE_CONTROL",
        output_classification: "CANINE_ACCEPTABLE",
        category_matched: true,
      },
    } as unknown as T;
  }

  // 10. ANALYTICS SUMMARY
  if (cleanPath === "/api/analytics/summary") {
    let recs: any[] = [];
    try {
      recs = JSON.parse(localStorage.getItem(recKey) || "[]");
    } catch {
      recs = [];
    }
    let dogs: any[] = [];
    try {
      dogs = JSON.parse(localStorage.getItem(dogKey) || "[]");
    } catch {
      dogs = [];
    }
    let comm: any[] = [];
    try {
      comm = JSON.parse(localStorage.getItem(commKey) || "[]");
    } catch {
      comm = [];
    }
    const recent = recs.slice(0, 8).map((r) => ({
      analysis_id: r.analysis?.id || null,
      recording_id: r.id,
      vocalization: r.analysis?.vocalization || "unknown",
      confidence: r.analysis?.confidence ?? null,
      abstained: Boolean(r.analysis?.abstained),
      filename: r.original_filename || "Local recording",
      created_at: r.created_at || null,
    }));
    const distribution = recs.reduce((counts: Record<string, number>, recording) => {
      const label = String(recording.analysis?.vocalization || "unknown").toUpperCase();
      counts[label] = (counts[label] || 0) + 1;
      return counts;
    }, {});

    return {
      recordings: recs.length,
      dogs: dogs.length,
      generated: comm.length,
      analyses: recs.filter((recording) => recording.analysis).length,
      abstentions: recs.filter((recording) => recording.analysis?.abstained).length,
      vocalization_counts: distribution,
      most_frequent_vocalization: Object.entries(distribution).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
      recent,
      total_recordings: recs.length,
      total_dogs: dogs.length,
      vocalization_distribution: distribution,
      model_version: null,
      behavior_model_version: null,
      synth_model_version: null,
    } as unknown as T;
  }

  const recordingMatch = cleanPath.match(/^\/api\/recordings\/([^/]+)$/);
  if (recordingMatch && method === "DELETE") {
    const recs: any[] = JSON.parse(localStorage.getItem(recKey) || "[]");
    await deleteLocalRecording(recordingMatch[1]);
    localStorage.setItem(recKey, JSON.stringify(recs.filter((record) => record.id !== recordingMatch[1])));
    return undefined as unknown as T;
  }

  throw new Error(`This feature is not available in the local-only workspace: ${method} ${cleanPath}`);
}
