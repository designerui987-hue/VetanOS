# VetanOS — TASK 06.14: GitHub Staging Environment & Workload Identity Federation Setup

## 1. Architecture Summary

VetanOS staging deployments use **GitHub Actions OIDC + Google Cloud Workload Identity Federation (WIF)** with short-lived access tokens and **zero** long-lived JSON service-account keys:

1. Maintainer manually triggers `VetanOS Staging Deploy` (`.github/workflows/deploy-staging.yml`) or `VetanOS Staging Identity Preflight` (`.github/workflows/staging-identity-preflight.yml`) via `workflow_dispatch`.
2. GitHub Actions binds the job to the protected `staging` environment and mints a short-lived OIDC token (`id-token: write`).
3. Google Cloud STS exchanges the GitHub OIDC token only if `attribute.repository == "designerui987-hue/VetanOS"` and `attribute.environment == "staging"`, impersonating `vetanos-staging-deployer@vetanos-hrms-staging.iam.gserviceaccount.com`.
4. Production project `vetanos-hrms-prod` has **no** WIF pool, **no** binding, and **no** IAM grant for the staging deployer.

---

## 2. GitHub `staging` Environment & Required Variables

Configure in **GitHub -> `designerui987-hue/VetanOS` -> Settings -> Environments**:

- **Environment name:** `staging`
- **Deployment branches:** Selected branches -> `main` only (blocks arbitrary branches & fork PRs)
- **Required reviewers:** Enabled for maintainer approval before deployment

### Required Environment Variables (`staging`, names only)
- `GCP_WIF_PROVIDER` — Full resource name: `projects/<STAGING_PROJECT_NUMBER>/locations/global/workloadIdentityPools/github-actions-pool/providers/github-vetanos-provider`
- `GCP_DEPLOY_SERVICE_ACCOUNT` — `vetanos-staging-deployer@vetanos-hrms-staging.iam.gserviceaccount.com`
- `VITE_FIREBASE_API_KEY` — Public Firebase Web API key for `vetanos-hrms-staging`
- `VITE_FIREBASE_AUTH_DOMAIN` — Staging Auth domain
- `VITE_FIREBASE_PROJECT_ID` — Must equal `vetanos-hrms-staging`
- `VITE_FIREBASE_STORAGE_BUCKET` — Staging storage bucket
- `VITE_FIREBASE_MESSAGING_SENDER_ID` — Staging messaging sender ID
- `VITE_FIREBASE_APP_ID` — Staging Firebase app ID
- `VITE_FIREBASE_FIRESTORE_DATABASE_ID` — `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179`

> Never store private keys, service-account JSON, or `VETANOS_EMAIL_WEBHOOK_KEY` in `VITE_*` variables. Manage `VETANOS_EMAIL_WEBHOOK_KEY` in Firebase Secret Manager for `vetanos-hrms-staging`.

---

## 3. Google Cloud Project, WIF Pool/Provider & Dedicated Service Account

Run these commands as a Google Cloud administrator targeting **only** `vetanos-hrms-staging`:

```bash
PROJECT_ID="vetanos-hrms-staging"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format="value(projectNumber)")

# 1. Create dedicated staging deployer service account
gcloud iam service-accounts create vetanos-staging-deployer \
  --project="$PROJECT_ID" \
  --display-name="VetanOS Staging Deployer (GitHub WIF)"

# 2. Create Workload Identity Pool
gcloud iam workload-identity-pools create github-actions-pool \
  --project="$PROJECT_ID" \
  --location="global" \
  --display-name="GitHub Actions Pool"

# 3. Create OIDC Provider restricted to designerui987-hue/VetanOS + staging environment
gcloud iam workload-identity-pools providers create-oidc github-vetanos-provider \
  --project="$PROJECT_ID" \
  --location="global" \
  --workload-identity-pool="github-actions-pool" \
  --display-name="GitHub VetanOS Staging Provider" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_owner=assertion.repository_owner,attribute.environment=assertion.environment,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository == 'designerui987-hue/VetanOS' && assertion.environment == 'staging'"

# 4. Bind repository + staging environment principal to the deployer service account
gcloud iam service-accounts add-iam-policy-binding \
  "vetanos-staging-deployer@${PROJECT_ID}.iam.gserviceaccount.com" \
  --project="$PROJECT_ID" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github-actions-pool/attribute.repository/designerui987-hue/VetanOS"
```

---

## 4. Least-Privilege IAM Role Matrix (`vetanos-hrms-staging` Only)

Never grant `roles/owner` or `roles/editor`. Grant only project-scoped roles on `vetanos-hrms-staging`:

| IAM Role | Scope | Justification |
| :--- | :--- | :--- |
| `roles/cloudfunctions.developer` | `vetanos-hrms-staging` | Deploy & update Cloud Functions v2 in `us-central1` |
| `roles/iam.serviceAccountUser` | Runtime SA only (prefer SA-level binding) | Allow Cloud Functions v2 / Cloud Run deploy to attach the staging runtime SA |
| `roles/datastore.indexAdmin` | `vetanos-hrms-staging` | Deploy `firestore.indexes.json` |
| `roles/firebaserules.admin` | `vetanos-hrms-staging` | Deploy `firestore.rules` |
| `roles/firebasehosting.admin` | `vetanos-hrms-staging` | Deploy `dist/` when `hosting` target is selected |
| `roles/serviceusage.serviceUsageViewer` | `vetanos-hrms-staging` | Allow Firebase CLI to verify enabled APIs |

---

## 5. Verification, Rotation & Troubleshooting

- **Non-deploying verification:** After configuring GitHub `staging` environment and GCP WIF, run **Actions -> VetanOS Staging Identity Preflight -> Run workflow** from `main`.
- **Credential rotation / revocation:** Because WIF issues short-lived OIDC tokens (zero static keys), revoke access immediately by disabling/deleting `github-vetanos-provider` or removing `roles/iam.workloadIdentityUser` on `vetanos-staging-deployer`.
- **Common failure (`Error: google-github-actions/auth failed`):** Verify `attribute.environment == 'staging'` matches the GitHub environment name `staging` and `GCP_WIF_PROVIDER` includes the numeric `PROJECT_NUMBER` (not the string `PROJECT_ID`).
- **Current External Blockers:** Local shell lacks `gcloud` / `firebase` CLI and GCP IAM credentials; GitHub PAT lacks `Administration` / `Environments` scope (`404 Not Found` on `/environments/staging`). A repository/GCP administrator must apply Sections 2–4 above.
