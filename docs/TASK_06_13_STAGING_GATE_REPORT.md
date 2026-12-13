# VetanOS — TASK 06.13: Pre-Dispatch Gate & Staging Deployment Blocker Report

## 1. Current Staging State
- **Deployment State:** **NOT DEPLOYED** (halted cleanly at Section 4 Pre-Dispatch Gate).
- **Base `origin/main`:** `8c9a07a` (includes TASK 06.12 PR #21).
- **Workflow Inspected:** `.github/workflows/deploy-staging.yml` (`VetanOS Staging Deploy`, workflow ID `451921854`, `state: active`, past runs: `0`).

## 2. Exact Blockers Preventing Dispatch & Smoke Testing

1. **GitHub `staging` Environment & Variables Unverified (`404 Not Found`):**
   - `GET /repos/designerui987-hue/VetanOS/environments/staging` -> `404 Not Found`
   - `GET /repos/designerui987-hue/VetanOS/environments/staging/variables` -> `404 Not Found`
   - Required variables in `.github/workflows/deploy-staging.yml` cannot be verified:
     - `GCP_WIF_PROVIDER`
     - `GCP_DEPLOY_SERVICE_ACCOUNT`
     - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_FIRESTORE_DATABASE_ID`
2. **Firebase / GCP CLI & Staging Credentials Unavailable Locally:**
   - `firebase` and `gcloud` CLIs are not installed in the local workspace environment, preventing local `npm run test:rules:emulator` and direct project inspection.
3. **Production Safety Preserved:**
   - `vetanos-hrms-prod` was never targeted or touched.

## 3. Remediation Steps to Unblock TASK 06.13

1. In GitHub Repository Settings -> **Environments**, create/verify the **`staging`** environment with protection rules and set all required `VITE_FIREBASE_*`, `GCP_WIF_PROVIDER`, and `GCP_DEPLOY_SERVICE_ACCOUNT` variables (scoped strictly to `vetanos-hrms-staging`).
2. Confirm `VETANOS_EMAIL_WEBHOOK_KEY` is stored in Firebase Secret Manager for `vetanos-hrms-staging`.
3. Trigger **Actions -> VetanOS Staging Deploy -> Run workflow** with `deploy_targets: firestore:indexes,firestore:rules,functions` (or `hosting` if frontend staging is also desired).
4. Verify all composite indexes reach `READY` (`firebase firestore:indexes --project vetanos-hrms-staging`), provision the synthetic staging test accounts in Firebase Auth (Email/Password, email verified), and execute the synthetic Maker/Checker smoke test.
