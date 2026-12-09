# CanineSense AI

CanineSense AI analyzes acoustic characteristics of dog vocalizations and estimates probable vocalization categories and behavioral contexts. The app can also browse original validated canine reference recordings; it does not generate or transform audio.

A bark is an acoustic event. This product does **not** translate a dog’s mind, and it does **not** claim that a generated sound will be understood.

The 90% independent-accuracy target is an evaluation goal. **It is not met** in this build: no dog-held-out annotated corpus of sufficient size is bundled.

## 1. Project overview

CanineSense is a single-user-account web application:

- Public landing page, registration, and login
- Authenticated lab: dashboard, analyze, communicate, dog profiles, history, analytics, settings
- Server-side audio inference (not a fake frontend classifier)
- Per-account private storage of recordings and results

## 2. System architecture

```
Browser (React + Vite)
    /api  proxy
FastAPI
    ├── Auth (bcrypt + JWT)
    ├── Engine A  audio → features → classify → behavior → explain
    ├── Reference library  validated original canine recordings only
    ├── SQLite (ownership on every private row)
    └── data/storage/{user_id}/…  (private files, authorized download only)
```

## 3. Prerequisites

- Python 3.11 or newer (3.13 is fine)
- Node.js 20 or newer and npm
- ffmpeg on PATH (audio decode)
- pip

**Windows (PowerShell, run as needed):**

```powershell
winget install Python.Python.3.12
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
```

Confirm:

```powershell
python --version
node --version
ffmpeg -version
```

**macOS / Linux:** install Python, Node, and `ffmpeg` from your package manager.

## 4. Installation

Unzip the archive, then from the project root:

**PowerShell**

```powershell
cd path\to\CanineSense_AI
.\scripts\setup.ps1
```

**bash**

```bash
cd path/to/CanineSense_AI
chmod +x scripts/setup.sh
./scripts/setup.sh
```

Manual equivalent:

```powershell
python -m pip install -r backend/requirements.txt
cd frontend
npm install
cd ..
```

## 5. Environment configuration

Copy the example file. Never commit a real `.env`.

```powershell
Copy-Item .env.example .env
```

| Variable | Purpose |
|---|---|
| `CANINESENSE_SECRET_KEY` | JWT signing key. Replace the placeholder in production with a long random string. |
| `CANINESENSE_ENV` | `development` or `production` |
| `CANINESENSE_DATA_DIR` | Data root (default `./data`) |
| `CANINESENSE_ACCESS_TOKEN_MINUTES` | Token lifetime (default 1440) |

If `CANINESENSE_SECRET_KEY` is unset, the server writes a random key to `data/.secret` (not for production sharing).

## 6. Database setup

SQLite is created automatically on first API start. To create tables explicitly:

```powershell
python scripts/init_db.py
```

Schema lives in SQLAlchemy models (`backend/app/models.py`). `docs/SCHEMA.sql` is documentation only. There is no hosted Postgres/Supabase in this distribution.

## 7. Backend startup

```powershell
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Health check: http://127.0.0.1:8000/api/health  
OpenAPI: http://127.0.0.1:8000/api/docs

## 8. Frontend startup

In a second terminal:

```powershell
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Or both windows at once:

```powershell
.\scripts\dev.ps1
```

## 9. How to access the website

Open **http://127.0.0.1:5173/**

- `/` redirects to the workspace
- `/app` opens the anonymous workspace; no account, email, or password is required

The browser stores a random `X-Workspace-Key` in local storage and sends it with API calls to isolate this workspace's dogs and recordings. Vite proxies `/api/...` calls to port 8000. Do not point the browser at `localhost:8000` from a remote preview.

## 10. Engine A (dog → human)

1. Open **Dog profiles** (optional) → **Analyze**
2. Upload WAV/MP3/M4A/OGG/WEBM within the configured size and duration limits, or use **Rec**
3. Wait for server inference (not a local fake)
4. Read the class, signal-quality-adjusted confidence, unknown/abstention status, spectrogram, evidence, and limitations; heuristic results are not presented as validated probabilities
5. Results persist under **History**

### Source screening and limitations

Before classification, an explainable acoustic-rule baseline checks for cues associated with human imitation or speech, sustained siren-like pitch sweeps, mechanical hums, and noise-like input. Flagged recordings abstain from canine classification and return `unknown` with source indicators.

The source screen uses extracted pitch, harmonicity, formant, timing, and cepstral features. It is an **uncalibrated prototype**, not a trained or independently validated source detector. Its scores are rule scores, not probabilities; an unflagged clip is not authenticated as canine. No labeled human-imitation/siren evaluation corpus or performance figures are currently claimed.

During microphone capture, the browser periodically submits cumulative chunks to the temporary source-check endpoint. Some partial recording containers may not decode; in that case, the UI reports that the live check is unavailable, and the completed clip still goes through the full analysis pipeline.

## 11. Reference audio

The **Communicate** page browses and plays only original reference recordings accepted by the reference-library validation checks. There is no synthetic fallback. Generated and transformed-audio methods return HTTP 410, and experimental cue creation is disabled. A recorded response can be analyzed separately; it is **not** proof the dog understood a sound.

## 12. Source guard training and evaluation

Training data is expected under `backend/data/raw/<source_type>/` with source types `canine`,
`human_imitation`, `human_speech`, and `siren_or_noise`. The repository includes reproducible
verification fixtures, while real canine reference files may be placed or linked into that layout.
No real-human-imitator or real-siren download is claimed until a legitimate local corpus is supplied
and recorded in the manifest provenance fields.

```powershell
Set-Location 'E:\CanineSense_AI_Complete_Project (1)\CanineSense_AI'
.\.venv\Scripts\python.exe -m backend.app.ml.generate_verification_fixtures --out-dir backend\data\raw
.\.venv\Scripts\python.exe -m backend.app.ml.build_manifest --data-dir backend\data\raw --out-csv backend\data\manifest.csv
.\.venv\Scripts\python.exe -m backend.app.ml.train_source_guard --manifest backend\data\manifest.csv --out-dir backend\app\ml\artifacts
.\.venv\Scripts\python.exe -m backend.app.ml.evaluate_source_guard --model-path backend\app\ml\artifacts\source_guard_model.pkl --manifest backend\data\manifest.csv --split test --out-json backend\app\ml\artifacts\source_guard_evaluation.json
```

ESC-50 can be mapped into the source layout when a local ESC-50 checkout is available:

```powershell
.\.venv\Scripts\python.exe -m backend.app.ml.prepare_esc50 --esc50-dir C:\path\to\ESC-50-master --out-dir backend\data\raw
```

The builder derives stable group IDs and uses source-aware, group-disjoint train/validation/test
splits. Group overlap is asserted by the trainer and evaluator. The currently saved artifact is a
real trained tabular classifier, but its held-out report distinguishes real bundled canine references
from generated verification fixtures and must not be read as real-world human/siren accuracy.

## 13. Tests

From the project root:

```powershell
python -m pytest -q
```

Covers auth and ownership isolation, invalid audio, abstention, source screening, and confirmation that generated/experimental audio endpoints are disabled.

## 14. Production build

```powershell
cd frontend
npm run build
cd ..
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

When `frontend/dist` exists, FastAPI also serves the website (SPA fallback). For a static preview with API proxy:

```powershell
cd frontend
npm run preview -- --host 127.0.0.1 --port 4173
```

Set a real `CANINESENSE_SECRET_KEY` before any shared deployment.

## 14. Security configuration

- Identity comes only from the JWT, never from `X-User-Id`
- Every query is scoped to `user_id == token.sub`
- Audio is not publicly listed; media routes require the owner’s token
- No service-role keys, cloud keys, or passwords belong in the frontend
- `.env` and `data/` are gitignored and excluded from the source ZIP
- Recordings are not sent to third-party AI APIs

## Troubleshooting: “Audio decoder is not available on the server”

FFmpeg is required for WEBM/Opus (typical browser MediaRecorder), MP3, M4A, and OGG. WAV/FLAC work without it.

**Windows PowerShell**

```powershell
winget install Gyan.FFmpeg
ffmpeg -version
# If still not found:
# $env:FFMPEG_PATH = "C:\ffmpeg\bin\ffmpeg.exe"
```

**Debian/Ubuntu**

```bash
sudo apt-get install -y ffmpeg
ffmpeg -version
```

This project’s Analyze screen also records PCM WAV in the browser so microphone analysis can succeed even when WEBM decode is unavailable. Check `GET /api/health` → `decoder`.

## 15. Known limitations

- 90% independent accuracy is **not achieved** (no labeled held-out dog corpus)
- The bundled source guard is trained on real bundled canine references plus generated verification fixtures. It is not yet evaluated against a real labeled human-imitation or real-siren corpus.
- Physical microphone and real-world source verification remain hardware/environment dependent; browser capture now uses PCM WAV for reliable live checks and finalized analysis.
- Behavioral valence is undetermined from audio alone
- Engine B serves only original validated canine references; synthetic and transformed playback is disabled
- Reference intent matching is keyword-based
- SQLite is single-node; not a multi-region production database
- Browser microphone and Web Speech require user permission and a capable browser

See `docs/MODEL_CARD.md`, `docs/ANNOTATION_POLICY.md`, `docs/API.md`, and `DELIVERY_REPORT.md`.
