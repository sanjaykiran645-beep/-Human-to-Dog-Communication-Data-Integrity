# CanineSense AI — Automated Red-Team Audit

- **Generated UTC:** 2026-11-28T06:15:07Z
- **Repo Root:** `E:\CanineSense_AI_Complete_Project (1)\CanineSense_AI`
- **Git HEAD:** `052784bdbe7974ff57a8843c50a583e8620973eb` (branch ref: `ref: refs/heads/main`)
- **GitHub Pages Ref:** `388eb17f5cc082780b64208094cb3c9f4fdfbdd8`
- **APK SHA-256:** `AA69BFBAF7BC233ADA5D47425F61BBDD888F23AA31B25985224B9573CA03CED0`
- **Total Files Audited (excluding build/git/cache):** 15856

## Classification Totals

| Classification | Count |
|---|---:|
| SECURITY RISK | 1 |
| OBSOLETE | 1 |
| REQUIRES OWNER INPUT | 2 |
| PASS | 15833 |
| MISSING | 0 |
| UNUSED | 0 |
| DUPLICATE | 17 |
| DEFECTIVE | 2 |

## Verified Findings

| ID | Severity | Category | File | Status | Summary |
|---|---|---|---|---|---|
| RT-INFRA-01 | MEDIUM | CI/CD | `.github/workflows` | MISSING | No .github/workflows directory exists; GitHub Pages/CI deployment is manual or external. |
| RT-FE-01 | HIGH | Deployment/Routing | `frontend/src/api.ts` | DEFECTIVE | getBackendUrl() ignores import.meta.env.VITE_API_URL on static GitHub Pages host. |
| RT-SEC-01 | MEDIUM | Authorization/Privacy | `backend/app/routers/experiments.py` | SECURITY RISK | submit_independent_review hides primary_observer_category during blind reviews, but relies on trial UUID secrecy rather than an explicit reviewer invite/assignment table. |
| RT-DEP-01 | HIGH | Persistence | `render.yaml` | DEFECTIVE | Render free tier without persistent disk makes SQLite (/app/data/caninesense.sqlite3) and /app/data/storage ephemeral across deploys/restarts. |
| RT-MOB-02 | HIGH | ReleaseConsistency | `CanineSense_AI_v1.0.0.apk` | OBSOLETE | Packaged APK (3117930 bytes, LastWrite=2026-11-28 05:49:48Z, SHA256=AA69BFBAF7BC233ADA5D47425F61BBDD888F23AA31B25985224B9573CA03CED0) contains Nov 7 minimal assets (index-B_fOKfw7.js) and stub dex, diverging from Priority 7/8 web source. |
| RT-DUP-01 | LOW | DuplicateAsset | `data/releases/CanineSense_AI_v1.0.0.apk` | DUPLICATE | Identical binary copy of root CanineSense_AI_v1.0.0.apk. |
| RT-DUP-02 | LOW | Documentation | `docs/*` | DUPLICATE | 16 report/spec files exist in both repo root and docs/ (1 diverges: engine_b_action_taxonomy.md). |
