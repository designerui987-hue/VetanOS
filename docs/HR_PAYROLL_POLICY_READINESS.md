# VetanOS — HR Payroll Policy & Staging Readiness

## 1. Mid-Period Salary Revision Policy Decision Document

**Current Implemented Behavior:**
`selectEffectiveSalaryStructure()` in `functions/src/payroll/types.ts` selects the latest salary structure version for the employee where `effectiveFrom <= periodEnd` and `(effectiveTo === null || effectiveTo >= periodStart)`. Mid-period pro-rata splitting is **not** implemented, and the Live UI (`LivePayrollView.tsx`) explicitly states that mid-period pro-rata is not active.

### Available Policy Options for HR / Finance Approval

| Option | Rule | Implications |
| :--- | :--- | :--- |
| **Option A — Period-Start Effective Rate** | Apply the salary version effective on `periodStart` for the entire payroll period. | Simple and predictable; mid-period increments take effect in the next full payroll cycle unless arrears are processed separately. |
| **Option B — Period-End Effective Rate (Current)** | Apply the latest salary version effective on or before `periodEnd` for the entire period. | Full-month increment applies immediately in the revision month; may overpay if increment starts late in the month unless HR restricts revisions to the 1st of the month. |
| **Option C — Daily Pro-Rata Split** | Split `[periodStart, periodEnd]` across each active salary version using a defined day-count divisor (calendar days vs fixed 30-day vs working days). | Accurate to the exact effective date; requires formal HR/Finance rules for day-count convention, rounding per segment, and fixed-deduction proration. |

> **Decision Required:** HR and Finance stakeholders must formally approve Option A, B, or C before mid-period revisions are enabled in production.

---

## 2. HR Payroll Policy Readiness Checklist

| Policy Area | Status | Notes |
| :--- | :--- | :--- |
| Payroll period definition (`YYYY-MM`, start/end dates, max 3-month span, overlap locks) | **Implemented and tested** | Enforced via `payrollPeriodLocks` in `payrollCore.ts` |
| Salary effective-date versioning (`effectiveFrom`, `effectiveTo`, history preservation) | **Implemented and tested** | Legacy `tenantId__employeeId` records supported compatibly |
| Mid-period salary revision policy | **Implemented but awaiting business policy** | Uses latest effective version covering period; pro-rata not active |
| Fixed deduction configuration (`fixedDeductionsMonthly`) | **Implemented and tested** | Employer-configured flat monthly deduction only |
| Statutory deductions (Income Tax/TDS slabs, EPF, ESIC, PT, Gratuity) | **Not implemented** / **Requires legal/accounting review** | Intentionally not fabricated in Live Payroll |
| Employee joining and exit treatment (`EXITED` excluded) | **Implemented but awaiting business policy** | `EXITED` excluded; joining/exit day-proration not implemented |
| Unpaid leave (LOP) treatment | **Not implemented** | No automatic Leave-to-Payroll LOP deduction in Live mode |
| Overtime and variable pay | **Not implemented** | Only `otherEarningsMonthly` static component exists |
| Bonus and arrears | **Not implemented** | Requires dedicated off-cycle / arrear policy |
| Rounding policy (`roundCurrency`, half-up to 2 decimals) | **Implemented and tested** | `Math.round((v + Number.EPSILON) * 100) / 100` |
| Currency policy (`INR`) | **Implemented and tested** | Fixed `INR` currency |
| Payroll review responsibility (Maker/Checker separation) | **Implemented and tested** | Enforced by `evaluatePayrollMakerChecker()` |
| Rejection and correction workflow (`REVIEWED` vs `REJECTED` → `DRAFT`) | **Implemented and tested** | Audited with `payroll.rejected` |
| Locking and reopening policy (`LOCKED` / `EXPORTED` immutable) | **Implemented and tested** | Reopening locked runs is intentionally blocked |
| Payslip release timing (released to employees only at `LOCKED` / `EXPORTED`) | **Implemented and tested** | `listPayslips` enforces `releasedOnly` for self-service |
| Payroll export format | **Implemented but awaiting business policy** | Marks run `EXPORTED`; bank-specific NEFT/RTGS file format pending |
| Audit retention (`auditLogs` immutable server writes) | **Requires legal/accounting review** | 8-year statutory retention / archival policy to be configured in GCP |

---

## 3. Staging-Only Deployment Readiness Checklist

- **Firebase Project Identity:** `.firebaserc` -> `staging: "vetanos-hrms-staging"` (never target `production` during staging validation).
- **Authentication Configuration:** Email/Password enabled; email verification required (`auth.emailVerified === true`); Google Sign-In disabled.
- **Cloud Functions Region & Runtime:** `us-central1`, Node.js 22 (`firebase.json` + `functions/src/index.ts`).
- **Firestore Named Database:** `ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179` (`firebase.json`).
- **Firestore Rules:** `firestore.rules` denies direct client read/write on `/payroll`, `/compensation`, `/payslips`, `/payrollPeriodLocks`, `/leaves`, `/leaveBalances`, `/holidays`, `/auditLogs`.
- **Firestore Indexes:** `firestore.indexes.json` includes composite indexes for `compensation`, `payroll`, `payslips`, `leaves`, `leaveBalances`, `holidays`.
- **Emulator Tests:** `npm run test:rules:emulator` configured for `firebase emulators:exec --only firestore --project demo-vetanos-rules` (runs in GitHub Actions CI when local `firebase` CLI is absent).
- **Rollback Strategy:** Redeploy previous Functions revision and restore previous `firestore.rules`; existing versioned `compensation` and `payroll` documents remain backward-compatible.
- **Monitoring & Audit Review:** Verify `/auditLogs` for `payroll.approved` (`DENIED` / `SUCCESS`), `payroll.locked`, and `payroll.exported` after staging smoke testing.
