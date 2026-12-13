# VetanOS — Live Payroll Staging Operations Runbook

## 1. Staging Environment Identity (Strictly Isolated)

- **Staging Project ID:** `vetanos-hrms-staging` (`.firebaserc` alias `staging`)
- **Prohibited Production Project ID:** `vetanos-hrms-prod` (`.firebaserc` alias `production`) — **NEVER target**
- **Named Firestore Database:** `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` (`firebase.json`)
- **Cloud Functions Region & Runtime:** `us-central1`, `nodejs22` (`firebase.json`, `functions/src/index.ts`)
- **Non-Secret Env Template:** `functions/.env.staging.example` (`VETANOS_FIRESTORE_DATABASE_ID`, `VETANOS_EMAIL_WEBHOOK_URL`, `APP_URL`)
- **Secret Manager:** `VETANOS_EMAIL_WEBHOOK_KEY` managed via `firebase functions:secrets:set`

---

## 2. Explicit Staging Deployment Commands

Run via GitHub Actions `VetanOS Staging Deploy` (`.github/workflows/deploy-staging.yml`) or from an authenticated operator workstation with `firebase-tools`:

```bash
# 1. Verify active project is strictly staging (never production)
firebase use staging --project vetanos-hrms-staging

# 2. Deploy indexes and security rules first
firebase deploy --project vetanos-hrms-staging --only firestore:indexes,firestore:rules --non-interactive

# 3. Verify all composite indexes reach READY state before enabling traffic
firebase firestore:indexes --project vetanos-hrms-staging

# 4. Deploy Cloud Functions
firebase deploy --project vetanos-hrms-staging --only functions --non-interactive
```

### Payroll Cloud Functions Deployed Scope (10 Callables, `us-central1`)
`upsertSalaryStructure`, `listSalaryStructures`, `preparePayrollRun`, `calculatePayrollRun`, `submitPayrollForReview`, `reviewPayrollRun`, `lockPayrollRun`, `exportPayrollRun`, `listPayrollRuns`, `listPayslips`.

---

## 3. Synthetic Staging Test Account Matrix (No Credentials)

| Role | Synthetic Identity | Tenant | Email Verified | Status | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TENANT_OWNER` | `staging-owner@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `ACTIVE` | Org administration & self-approval block test |
| `HR_ADMIN` | `staging-hr@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `ACTIVE` | Verify `listPayrollRuns` denial |
| `PAYROLL_ADMIN` *(Maker)* | `staging-maker@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `ACTIVE` | Salary config, prepare, calculate, submit, lock, export |
| `PAYROLL_REVIEWER` *(Checker)* | `staging-checker@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `ACTIVE` | Independent review, approve, reject, Maker-action denial |
| `MANAGER` | `staging-mgr@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `ACTIVE` | Team-scoped salary structure read only |
| `EMPLOYEE` | `staging-emp@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `ACTIVE` | Released own payslip read only |
| `EMPLOYEE` *(Inactive)* | `staging-inactive@synthetic.vetanos.test` | `staging-tenant-a` | Yes | `INACTIVE` | Access denial verification |
| `PAYROLL_ADMIN` *(Cross-Tenant)* | `staging-other@synthetic.vetanos.test` | `staging-tenant-b` | Yes | `ACTIVE` | Cross-tenant isolation verification |

---

## 4. Staging Monitoring & Operational Alerting Guide

Operators inspect **Google Cloud Logging** and **Firebase Console** for `vetanos-hrms-staging` (never log or export raw salary/PII payloads):

| Signal | Where to Inspect | Investigation Trigger |
| :--- | :--- | :--- |
| Cloud Function `5xx` / `internal` errors | Cloud Logging (`resource.type="cloud_run_revision"`, `region="us-central1"`) | Any `internal` exception in `payroll*` or `salary*` callables |
| Callable p95 latency | Cloud Monitoring (`cloudfunctions.googleapis.com/function/execution_times`) | Sustained p95 > 3,000 ms on `calculatePayrollRun` |
| Auth & `emailVerified` failures | Firebase Auth / Function logs (`unauthenticated`, `permission-denied`) | Spike in unverified or mismatched-email attempts |
| Maker/Checker denials | Firestore `/auditLogs` (`eventType="payroll.approved"`, `outcome="DENIED"`) | Any unexpected `SELF_APPROVAL_PROHIBITED` attempt |
| Duplicate period conflicts | Function logs (`already-exists` on `preparePayrollRun`) | Repeated concurrent period reservation collisions |
| Audit write failures | Cloud Logging transaction rollback errors | Any failure writing to `/auditLogs` inside `runTransaction` |
| Firestore index errors | Cloud Logging (`FAILED_PRECONDITION: The query requires an index`) | Missing or `CREATING` composite index |
| Direct client Firestore access | Firestore Rules / Security Monitoring | Any client `PERMISSION_DENIED` on `/payroll`, `/compensation`, `/payslips`, `/payrollPeriodLocks` |

---

## 5. Staging-Only Rollback & Recovery Plan

> **Strict Rule:** Never roll back, deploy, or modify `vetanos-hrms-prod`. Never delete `/payroll` or `/auditLogs` history automatically.

1. **Function Deployment Failure / Callable Misconfiguration:**
   - Check out the last known good tag/commit on `main` and redeploy **only** `--project vetanos-hrms-staging --only functions`.
2. **Firestore Rules Regression:**
   - Restore the prior `firestore.rules` commit and redeploy `--project vetanos-hrms-staging --only firestore:rules`.
3. **Index Deployment Failure:**
   - Inspect `firebase firestore:indexes --project vetanos-hrms-staging`, resolve conflicting field definitions in `firestore.indexes.json`, and re-run `firestore:indexes` deploy.
4. **Payroll Smoke-Test Failure / Accidental Synthetic Test Data:**
   - Preserve failed run & `/auditLogs` for root-cause inspection; mark synthetic test tenants/periods clearly (`staging-test-*`). Do not purge `/auditLogs`.
5. **Audit Write Failure:**
   - Because all payroll mutations run inside `db.runTransaction()`, an audit write failure atomically rolls back the payroll mutation. Halt staging smoke tests until `/auditLogs` write health is restored.
