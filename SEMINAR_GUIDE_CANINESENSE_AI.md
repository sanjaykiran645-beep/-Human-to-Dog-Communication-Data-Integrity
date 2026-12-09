# CanineSense AI — Seminar Guide & Study File

> **Purpose:** A source-grounded speaking guide for the current CanineSense AI codebase. Describe this as an experimental canine bioacoustics workspace—not a dog-mind translator, emotion detector, veterinary tool, or proven communication system.

## 1. Elevator Pitch & Seminar Hook — 60-Second Opening

“A bark recorded in a living room is more than a label: the microphone, room noise, distance, duration, and the individual dog all affect what we can measure. A responsible system should show what acoustic evidence it found—and admit when that evidence is not enough—instead of confidently guessing what a dog feels.

CanineSense AI is an experimental workspace for organizing dog profiles, recording vocalizations, inspecting acoustic features, and logging controlled communication experiments. Its web app and Android wrapper connect to a FastAPI backend. The backend validates and preprocesses audio, extracts acoustic and time-frequency features, runs an eligible supervised model when available or a heuristic fallback, and preserves an explicit unknown/abstention path. A separate experimental engine can generate synthetic or reference-driven sounds, but that is not proof a dog will understand them.

What makes this build distinct is the engineering around uncertainty and data boundaries: no owner login is required, workspaces are isolated by a device key, signal quality affects reported confidence, and the dashboard distinguishes an offline benchmark from live workspace metrics. Today I’ll show the pipeline—and be clear about what it can and cannot tell us.”

**One-sentence takeaway:** CanineSense AI is a private, workspace-key-isolated lab for acoustic analysis and structured experimentation; it is not a validated translator of canine intent.

## 2. Problem Statement

### Why vocalization interpretation is difficult

- A vocalization label is not an emotion or an explanation of intent. A bark may occur in different situations; the application therefore treats behavior context as tentative and includes cues to observe in the dog’s body language and surroundings.
- Recorded signals vary with duration, loudness, noise, silence, clipping, microphone, and environment. The backend measures RMS/peak levels, estimated SNR, silence ratio, and clipping ratio; poor or unusable input can reduce confidence or trigger abstention.
- Breed, size, age, sex, and an individual dog’s history can affect profile context, but profile ranges in the implementation are approximate allometric priors—not measured breed norms or an individually validated acoustic model.
- The stored candidate benchmark is an offline evaluation result. It does not guarantee performance on an unseen household recording, a new breed, a different microphone, or a clinical/behavioral outcome.

### Data integrity, privacy, and reliability challenges

- Asking for an owner account, email, and password adds friction and unnecessary human identity data for the main application workflow. The active UI instead creates a browser-generated `X-Workspace-Key`.
- A missing or malformed workspace key is rejected; it is not treated as a shared default workspace. The backend hashes a valid key before using it as the internal workspace owner ID.
- Local and remote state have different boundaries: dog photo bytes are stored in browser IndexedDB, while audio sent for analysis is uploaded to the backend and persisted using the configured server storage.
- Hosted services may be cold or unavailable. The UI warms up `/api/health`, shows a wake-up status after a delay, supports retry/error states, and has a local DSP fallback for the communication sound-generation view.
- A stale HTML shell can point to removed JavaScript chunks after a deployment. The app uses content-hashed assets, bounded lazy-import retries, and a service worker that does not retain HTML or JavaScript chunks.

## 3. Proposed Solution & Architecture Overview

### System map

```text
Browser (React + TypeScript + Vite; HashRouter)
  ├─ localStorage: cs_workspace_key and local preferences
  ├─ IndexedDB: custom dog-photo bytes (and local-media helpers)
  └─ X-Workspace-Key on API requests
          │
          ▼
FastAPI (backend/app/main.py)
  ├─ workspace dependency: validate key → SHA-256-derived owner ID
  ├─ SQLAlchemy models / SQLite by default; PostgreSQL by configured URL
  ├─ local storage by default; S3-compatible storage is configurable
  ├─ Engine A: decode → quality/preprocess → features → model/fallback
  │           → abstention/confidence → cautious behavior context
  └─ Engine B: keyword intent rules → experimental DSP/reference audio
          │
          ▼
Workspace-scoped database rows and server-side audio/media files

Capacitor Android app (frontend/android)
  └─ bundles the web build; uses its own device/app browser storage
```

### Workspace isolation, end to end

1. The frontend creates a random UUID when no valid key exists and saves it in `localStorage` as `cs_workspace_key`.
2. The API client adds the key as an `X-Workspace-Key` request header. It does not attach a bearer token for this flow.
3. `get_workspace_id` validates the header against a 16–128-character allowlist and derives the database ID from SHA-256 (the first 36 hexadecimal characters).
4. `get_current_user` finds or creates an internal workspace-owner row. Dog, recording, analysis, generated-audio, and experiment queries are scoped to that owner ID.
5. Settings can rotate the browser key or request deletion of workspace data. Rotating changes the local key; deleting calls the workspace-deletion API before rotating it.

**Be precise about “zero PII”:** The active UI does not ask an owner for an email or password. The backend currently creates a synthetic `ws-…@workspace.local` email-shaped database value and a placeholder password hash marker for its internal user row. This is not an owner’s email/password, but it means the accurate claim is **no human account credentials are required**, not “the database contains no email-shaped field.” Research participant forms also collect pseudonyms and optional study/profile fields.

### Main API surfaces

| Purpose | Current route(s) |
|---|---|
| Health and runtime status | `GET /api/health` |
| Dog profiles | `GET`, `POST /api/dogs`; `GET`, `PATCH`, `DELETE /api/dogs/{dog_id}` |
| Engine A analysis | `POST /api/recordings/analyze` (multipart `file`, optional `dog_id` and `source`) |
| Recording archive | `GET /api/recordings`; item, media, spectrogram, annotation, and delete routes are also present |
| Workspace analytics | `GET /api/analytics` (also `/api/analytics/summary`); `GET /api/analytics/validation-card` |
| Engine B | `POST /api/communicate/intent`; `POST /api/communicate/generate` (also `POST /api/communicate`); `GET /api/communicate` |
| Experiment logging | `/api/experiments/participants`, `/cues`, `/schedules`, `/trials`, `/reviews`, `/adverse-events`, `/metrics`, and `/export` |
| API schema | `/api/docs` and `/api/openapi.json` |

`/api/health` is public. Workspace data routes use the key dependency. Invalid/missing keys and invalid input should produce an appropriate client error; do not promise “zero 401/422” for invalid requests.

## 4. How It Works — Step-by-Step Pipeline & User Flow

### Step 1 — Dog profile and portrait

- A profile can include name, breed, sex, age, weight, notes, `avatar_url`, and a `breed_photo_key`.
- The frontend normalizes and fuzzy-matches breed text to one of eight bundled local portraits: Beagle, German Shepherd, Golden Retriever, Husky, Indie, Labrador, Pitbull, and Pug. Aliases include `gsd`, `staffy`, `ski`, `desidog`, and `mixed`.
- An uploaded JPEG, PNG, or WebP (up to 8 MB) is saved as a Blob in IndexedDB on that device. The backend profile stores its key, not the photo bytes. The portrait component falls back through a provided photo, local photo, avatar URL, bundled breed image, and an inline SVG fallback.
- Portrait selection is presentation only. It does not make the classifier breed-specific or prove that breed priors are calibrated.

### Step 2 — Capture/upload, quality checks, and features

- The Analyze page can request microphone access or accept an audio upload. The UI sends the clip as multipart data to `POST /api/recordings/analyze`; it does not classify the uploaded file entirely in the browser.
- The backend accepts configured WAV/MP3/M4A/OGG/WEBM/FLAC formats, checks the file signature, enforces a 50 MB upload limit and a 0.08–300 second duration range, then decodes and preprocesses to mono at 22,050 Hz. WAV/FLAC can be read with SoundFile; other formats generally require FFmpeg, with a librosa fallback.
- The original is retained in server storage along with processed audio and derived waveform/spectrogram images. The active storage provider defaults to local; database and object-storage providers are configurable.
- Quality assessment measures signal energy, peak, clipping ratio, silence ratio, and an estimated SNR. These are engineering quality indicators, not a guarantee that a recording is clean in every environment.
- Feature extraction includes RMS, zero-crossing, spectral centroid/bandwidth/rolloff/flatness/contrast, MFCC, pitch and harmonic/event cues, and optional pretrained YAMNet ONNX summary features. A separate spectrogram module computes an STFT representation. The visualization/STFT parameters are not the same thing as the nominal 22.05 kHz sample rate.

### Step 3 — Inference, abstention, and behavioral mapping

- `inference.py` checks for the promoted `rf_candidate.joblib`. The runtime only accepts it if it is marked promoted, reports dog-independent verification, meets the configured balanced-accuracy and minimum-class-recall gates, and contains the model/label encoder. If it is absent, invalid, or prediction fails, the code uses the heuristic classifier.
- The candidate model exposes class probabilities. The fallback uses literature-informed acoustic scoring followed by softmax; that fallback softmax is explicitly marked unvalidated. In either path, the reported confidence is adjusted by a signal-quality factor based on duration, SNR, clipping, and quality status.
- Low quality, insufficient features, weak evidence, or closely competing scores can produce `unknown`/abstention. `unknown` is not an emotion and is not simply another confident class.
- Behavior output is a separate, cautious layer. Arousal is a feature-based heuristic; valence comes from context guidance, not a calibrated emotion model. When the classifier abstains, the behavior layer returns insufficient evidence and undetermined valence. The app advises observing body language and consulting a veterinarian for concerning symptoms.

### Step 4 — Dashboard, history, and response workflow

- The dashboard loads workspace dogs and recordings, shows recent recording metadata, and lets the user switch the selected dog. The recent list uses saved analysis results; the active-dog average is computed from that dog’s confidence values in the recordings returned by `GET /api/recordings` (currently capped at 200), and it says “No scans yet” when there are none.
- `/api/analytics` aggregates workspace counts and recent classifications, and returns a separately labeled offline benchmark when its metadata is valid. `/api/health` reports the active artifact status, model name, inference count, and most recent measured inference duration.
- History can filter recordings and display analysis, audio, and cautious behavior summaries. Analytics aggregates the workspace’s saved recordings and generated-audio counts; it is not a new model-evaluation run.
- In the communication workflow, the user may generate a synthetic/reference-driven sound and optionally upload a dog response. The response is analyzed separately. A response following playback is **not proof** that the dog understood the sound.

## 5. Key Features Walkthrough — What We Built & Why It Matters

### Bioacoustic telemetry dashboard

- A responsive workspace shell with navigation for Dashboard, Analyze, Communicate, Validation Lab, Dog Profiles, History, Analytics, and Settings.
- The hero provides Record Bark and Speak to Dog actions. The right rail presents model status, offline benchmark metadata, latest backend inference latency, workspace recording count, active-dog average confidence, and dog profiles.
- Quick tools route to the analyzer, analytics, history, and reference library workflow. The recent list links to History and displays dog, vocalization, context, confidence, and time.
- **Important UI distinction:** The recent-row waveform SVG and the dashboard harmonic-profile illustration are static illustrations, not per-recording plots. The “128 Validated Clips” dashboard label is static UI copy, not a live corpus counter. The actual reference-library manifest has 169 rows, including records that are not necessarily valid model-training examples. Do not use the illustration or “128” tile as measured telemetry.

### Dog profiles, breed resolution, history, and analytics

- Breed aliases and edit-distance matching make portrait selection resilient to common variants and typos; images are bundled locally to avoid external image hotlinks.
- Dog photos uploaded through Dog Profiles stay in that browser/app’s IndexedDB. A separate Android installation or browser does not automatically inherit those bytes or the workspace key.
- Recordings are persisted with analysis provenance: model probability, quality factor, confidence basis, abstention, features, behavior output, and explanation. This supports a more auditable history than a single label alone.
- The analytics page summarizes stored workspace data. It does not claim that a user’s saved clips independently validate the model.

### Vocalization and communication tools

- Engine A labels acoustic categories including bark, growl, whine, howl, yip, grunt, and other; unknown is the abstention state. It includes alternatives, quality information, plots, and explanatory limitations.
- Engine B’s intent parser is keyword/rule-based. Its mappings are experimental. Sound output can use parametric DSP synthesis or reference-driven audio, depending on the selected generation method and available data.
- The communication UI includes cue templates and shows “DSP MODEL PRIOR … (UNVALIDATED IN DOGS).” The hard-coded percentage values on those templates are **not measured dog-response accuracy**. Do not quote them as scientific results.
- The Validation Lab supports pseudonymous participant setup, consent and welfare checks, cue definitions, counterbalanced schedules, trial outcomes, independent reviews, adverse events, and metrics. It is an experiment-recording workflow; empty or pilot data are not conclusive behavioral evidence.

### Performance and reliability engineering

- Secondary routes use `React.lazy`/`Suspense`; a failed route import is retried and guarded against repeated full-page reloads.
- `React.memo` is used on reusable display components and dashboard recording rows; dashboard selection and derived values use `useMemo`/`useCallback`.
- API reads can be deduplicated and cached with workspace-aware keys. Route changes cancel requests through `AbortController`; analysis requests use a longer timeout than ordinary API calls.
- The service worker is versioned, removes old app caches, does not cache HTML or JavaScript modules, and bypasses API/private data. Only suitable static assets can be cached.
- Frontend quality checks and a production build, backend regression suite, browser route preview, and Android release build were run for the release. The recorded backend run passed **147 tests with 24 skipped**; frontend Oxlint/TypeScript/build passed; Android `assembleRelease` succeeded and the v1.3.0 APK was signature-verified.

## 6. Data Integrity, Privacy & Engineering Trade-offs

### Workspace and storage boundaries

- The workspace key is an access capability: anyone who obtains it can make requests as that workspace. Keep it private; do not put it in screenshots, public logs, or seminar slides.
- The backend scopes owned rows by its SHA-256-derived workspace ID. The frontend key is persisted in browser localStorage; the Android WebView has its own storage origin. Web and Android are therefore separate device workspaces by default, even when both call the same backend.
- Dog-photo bytes uploaded in the profile form remain in local IndexedDB; the server stores `breed_photo_key`/profile metadata. Audio uploaded for server analysis is different: it is transmitted to the configured backend and stored with the configured server storage.
- SQLite is the local default, PostgreSQL can be selected with a database URL, and local/S3-compatible storage options exist. This code capability does not prove a particular hosted environment is durable. `/api/health` reports storage/persistence status; the repository durability report documents an earlier Render configuration with ephemeral local storage. Check live health before claiming data survives redeploys.
- Local photos are not server-backed and may not transfer to another browser/device. Rotating a key disconnects the current device from the prior workspace; deletion is a separate explicit operation.

### What the benchmark means—and does not mean

The saved candidate report at `data/models/candidates/rf_candidate_metrics.json` records:

- **740** evaluated clips and **418** distinct dog IDs.
- **92.26% balanced accuracy** (0.9226), with 91.35% ordinary accuracy and 90.40% macro-F1 in that report.
- A five-fold `StratifiedGroupKFold` protocol grouped by `dog_id`; the training code checks that dog IDs do not overlap between each training/validation fold.
- The benchmark report’s six labels are bark, growl, whine, howl, yip, and unknown. This is an offline candidate-validation result—not the live accuracy of a new upload, a guarantee on every breed/device, or a proof of emotional interpretation.

The local checkout’s artifact inspection during guide preparation returned `Loaded` with active model `SoftVoting_YAMNetBalancedEnsemble`; that observation is local, not a measurement of Render. On a deployed service, use `/api/health` to see which artifact is actually available. Its inference latency is the latest measured model call, not a benchmark average. `accuracy_target_met` is tied to the eligible artifact gate and must not be presented as a clinical or universal accuracy guarantee.

### Deployment references for the current release

- Repository main: [GitHub repository](https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity) — release commit `e020fb98dd4bb814e60f468ae380a084f0e2b06b`.
- Static web frontend: [GitHub Pages app](https://sanjaykiran645-beep.github.io/-Human-to-Dog-Communication-Data-Integrity/) — published from `gh-pages` commit `1889ba36922fe4d3d3c7975e78998fda93cdbac6`.
- Backend base URL: [Render API](https://caninesense-backend.onrender.com); health endpoint: [`/api/health`](https://caninesense-backend.onrender.com/api/health).
- Android: Capacitor project is under `frontend/android` (application ID `ai.caninesense.app`, version name `1.3.0`, version code `4`). The signed release is [v1.3.0 Android](https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity/releases/tag/v1.3.0-android); [latest APK download](https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity/releases/latest/download/CanineSense_AI_latest.apk).
- Before a live seminar, check `/api/health` and warm the Render service early. A successful Pages response does not imply the backend is awake or that its storage is durable.

### Source-of-truth notes to avoid seminar contradictions

Several repository documents/UI strings are older than the current implementation:

1. `README.md` and `docs/API.md` describe registration/login and JWT-protected routes. The current `backend/app/main.py` does not mount the auth router; the active app uses `X-Workspace-Key`.
2. `docs/MODEL_CARD.md` describes a heuristic-only production model and says no dog-held-out labeled benchmark is bundled. Current inference code can load a promoted candidate artifact, and the current metrics JSON contains the offline grouped benchmark described above. Present the benchmark with its scope and caveats; do not repeat the stale model-card summary as current runtime state.
3. The dashboard’s “128 Validated Clips” and harmonic/waveform visuals are static UI copy/illustrations. They are not database-derived clip counts or live STFTs.
4. Communication cue cards contain hand-authored numeric “prior” percentages and explicitly label them unvalidated in dogs; they are not outcome metrics.
5. Older Android readiness documents predate the current `frontend/android` build and v1.3.0 release.

For code-backed details, use [backend/app/main.py](backend/app/main.py), [backend/app/deps.py](backend/app/deps.py), [backend/app/services/audio.py](backend/app/services/audio.py), [backend/app/services/features.py](backend/app/services/features.py), [backend/app/services/inference.py](backend/app/services/inference.py), [backend/app/services/behavior.py](backend/app/services/behavior.py), [backend/app/routers/recordings.py](backend/app/routers/recordings.py), [frontend/src/api.ts](frontend/src/api.ts), [frontend/src/App.tsx](frontend/src/App.tsx), and [frontend/src/pages/Dashboard.tsx](frontend/src/pages/Dashboard.tsx).

## 7. Live Demo Flow & Anticipated Seminar Q&A

### 3-to-5 minute walkthrough script (about 4 minutes)

**Before the room:** Open the Pages app and test `/api/health`; have a short, known-good audio sample ready; check microphone permission; open the v1.3.0 APK on an Android device if available. Use a disposable demo workspace. Do not expose the workspace key or upload an attendee’s recording without consent. If Render is waking up, start it before the talk or use a local backend.

| Time | Demo | Suggested narration |
|---|---|---|
| 0:00–0:35 | Hook and Dashboard | “This is an acoustic workspace, not a translation of a dog’s thoughts. The dashboard separates saved user activity from the offline evaluation benchmark.” Point out the recent recordings, active dog, model artifact status, and “No scans yet” behavior when appropriate. |
| 0:35–1:05 | Workspace settings | Show the masked device key, not the raw value. Explain there is no owner login; the key scopes backend data. Note that web and Android each have their own key by default. |
| 1:05–1:35 | Dog Profiles | Add/select a demo dog and show a breed alias resolving to a bundled portrait. Explain that uploaded photo bytes stay in that device’s IndexedDB. Avoid implying the breed portrait calibrates the model. |
| 1:35–2:25 | Analyze | Upload a short clip or record with permission. Walk through quality checks, acoustic class, confidence basis, alternatives/abstention, spectrogram, and behavior caveat. Say explicitly that context and emotion cannot be established from audio alone. |
| 2:25–2:55 | History and Analytics | Show that a saved recording can be reviewed and that analytics counts the current workspace’s records. Separate the **offline candidate benchmark** from a user’s own scan confidence. Identify any dashboard waveform art as illustrative if asked. |
| 2:55–3:30 | Communicate and Validation Lab | Show intent parsing and the generated/reference audio controls without presenting cue-template percentages as measured results. Explain control conditions, consent/welfare fields, and that response logging is not proof of comprehension. Avoid playing a sound to a dog as a surprise. |
| 3:30–4:00 | Android APK and close | Open the installed v1.3.0 app and identify the same Capacitor UI. Explain it calls the backend but starts with its own device workspace. Close with the limits: experimental labels, cautious abstention, and the need for prospective validation. |

### Tough questions and honest answers

**Q: Does CanineSense translate what a dog is saying?**  
**A:** No. Engine A classifies acoustic patterns into candidate vocalization categories and may return unknown. Behavior output is a tentative heuristic/context layer, not a translation of thoughts or intent.

**Q: What happens with noisy, clipped, or very short audio?**  
**A:** The backend checks duration, silence, clipping, and estimated SNR. Those quality signals reduce the reported confidence, and unusable input or weak evidence can cause abstention. The checks cannot remove every environmental confound or guarantee a correct label.

**Q: Is the 92.26% score the accuracy users get?**  
**A:** No. It is the saved offline candidate benchmark’s balanced accuracy over 740 clips from 418 dog IDs using five dog-grouped folds. It is not a live average, a universal deployment guarantee, or an emotion-recognition score.

**Q: Does it work on a breed the system has never seen?**  
**A:** The portrait resolver has aliases and a fallback for display. It does not establish model generalization to every breed. Breed/size profile ranges are approximate priors; unseen-dog and unseen-environment performance still needs validation.

**Q: What about false positives?**  
**A:** They are possible. The classifier returns alternatives and has an unknown/abstain path. The behavior layer becomes insufficient-evidence when the classification is unknown; users should check the surrounding situation and body language, not act on a label as a diagnosis.

**Q: Does the sound-generation engine make commands dogs understand?**  
**A:** That has not been demonstrated. The intent parser is rule-based and the audio is experimental DSP or reference-driven output. Only a controlled study with appropriate comparison conditions and outcome recording can test a behavioral effect.

**Q: Is the Validation Lab proof of effectiveness?**  
**A:** No. It provides forms, schedules, controls, trial/review logging, welfare fields, and metrics. The quality of any conclusion depends on the collected study data and protocol; the interface itself is not evidence.

**Q: Is all data local or anonymous?**  
**A:** Not all data is local. Dog-photo bytes are local to the browser/app; audio analyzed by Engine A is uploaded to the configured backend. There is no owner email/password signup in the active app, but there is a synthetic internal workspace identity, and research forms can contain pseudonyms and optional profile/consent data. The workspace key should be protected.

**Q: Will my web profile appear automatically in the Android app?**  
**A:** No. Each browser/app installation has its own stored workspace key and local photo store by default. Both can call the same backend, but they are isolated until deliberately using the same key; sharing a key has security implications.

**Q: What does “inference latency” on the dashboard measure?**  
**A:** It is the backend’s latest measured prediction-call duration, exposed through health telemetry. It is not end-to-end upload time or a benchmark average; the first request can also include backend cold-start delay.

**Q: What if the backend is asleep during the seminar?**  
**A:** The UI shows a wake-up state and errors can be retried, but the live service may take time or be unavailable. Preflight `/api/health`, keep a local backend/demo option ready, and do not treat static dashboard illustrations as live data.

### Presenter guardrails

- Say **“acoustic class estimate”**, not “meaning,” “emotion detected,” or “translation.”
- Say **“offline dog-disjoint benchmark”** when quoting 92.26%; never call it the live accuracy of an arbitrary dog recording.
- Call the behavior result a **heuristic context hypothesis**; valence is not a calibrated acoustic emotion probability.
- Treat the UI’s 128-clip label, illustrative graphs, and cue-template percentages as static/demo presentation elements, not scientific measurements.
- Protect the demo workspace key, obtain consent for recordings, and avoid testing synthetic sounds on an animal without a controlled, welfare-reviewed protocol.
