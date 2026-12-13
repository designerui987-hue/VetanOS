/**
 * Deterministic synthetic dataset strictly for VetanOS Demo Preview Edition.
 * Never imported or persisted in Live Authentication mode.
 */

export interface DemoDepartment {
  id: string;
  name: string;
  code: string;
  headName: string;
  headcount: number;
  location: string;
  costCenter: string;
}

export interface DemoHoliday {
  id: string;
  date: string;
  name: string;
  type: 'NATIONAL' | 'REGIONAL' | 'COMPANY';
  locations: string;
}

export interface DemoJobRequisition {
  id: string;
  title: string;
  department: string;
  location: string;
  openings: number;
  applicants: number;
  stage: 'OPEN' | 'INTERVIEWING' | 'OFFER_EXTENDED';
  hiringManager: string;
}

export interface DemoCandidate {
  id: string;
  name: string;
  role: string;
  stage: 'SCREENING' | 'TECHNICAL' | 'HR_ROUND' | 'OFFERED';
  experienceYears: number;
  source: string;
}

export interface DemoOnboardingTask {
  id: string;
  employeeName: string;
  employeeId: string;
  department: string;
  joiningDate: string;
  checklistItem: string;
  owner: 'HR' | 'IT' | 'EMPLOYEE';
  completed: boolean;
}

export interface DemoGoalOkr {
  id: string;
  employeeName: string;
  department: string;
  objective: string;
  cycle: string;
  progressPct: number;
  rating: 'EXCEEDS' | 'MEETS' | 'ON_TRACK';
}

export interface DemoExpenseClaim {
  id: string;
  employeeName: string;
  category: 'TRAVEL' | 'MEALS' | 'SOFTWARE' | 'EQUIPMENT';
  description: string;
  amountInr: number;
  submittedDate: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface DemoAssetItem {
  id: string;
  assetTag: string;
  model: string;
  category: 'LAPTOP' | 'MONITOR' | 'MOBILE' | 'ACCESS_CARD';
  assignedTo: string | null;
  location: string;
  status: 'ASSIGNED' | 'IN_STOCK' | 'MAINTENANCE';
}

export interface DemoEmployeeDoc {
  id: string;
  title: string;
  category: 'POLICY' | 'OFFER_LETTER' | 'KYC' | 'TAX_FORM';
  ownerName: string;
  updatedDate: string;
  verified: boolean;
}

export interface DemoAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  target: string;
  outcome: 'SUCCESS' | 'DENIED';
}

export const DEMO_DEPARTMENTS: readonly DemoDepartment[] = [
  { id: 'dep-eng', name: 'Platform Engineering', code: 'ENG', headName: 'Rohan Kulkarni', headcount: 42, location: 'Bengaluru', costCenter: 'CC-101' },
  { id: 'dep-prd', name: 'Product & Design', code: 'PRD', headName: 'Meera Nair', headcount: 16, location: 'Bengaluru', costCenter: 'CC-102' },
  { id: 'dep-hr', name: 'People Operations', code: 'HR', headName: 'Priya Menon', headcount: 8, location: 'Hyderabad', costCenter: 'CC-201' },
  { id: 'dep-fin', name: 'Finance & Payroll', code: 'FIN', headName: 'Siddharth Rao', headcount: 9, location: 'Mumbai', costCenter: 'CC-301' },
  { id: 'dep-sal', name: 'Enterprise Sales', code: 'SAL', headName: 'Kavita Deshmukh', headcount: 23, location: 'Delhi NCR', costCenter: 'CC-401' },
];

export const DEMO_HOLIDAYS: readonly DemoHoliday[] = [
  { id: 'hol-1', date: '2026-01-26', name: 'Republic Day', type: 'NATIONAL', locations: 'All India' },
  { id: 'hol-2', date: '2026-03-04', name: 'Holi', type: 'REGIONAL', locations: 'Bengaluru, Delhi NCR, Mumbai' },
  { id: 'hol-3', date: '2026-05-01', name: 'Maharashtra Day / Labour Day', type: 'REGIONAL', locations: 'Mumbai, Bengaluru' },
  { id: 'hol-4', date: '2026-08-15', name: 'Independence Day', type: 'NATIONAL', locations: 'All India' },
  { id: 'hol-5', date: '2026-10-02', name: 'Gandhi Jayanti', type: 'NATIONAL', locations: 'All India' },
  { id: 'hol-6', date: '2026-11-08', name: 'Diwali', type: 'NATIONAL', locations: 'All India' },
];

export const DEMO_REQUISITIONS: readonly DemoJobRequisition[] = [
  { id: 'REQ-204', title: 'Staff Backend Engineer (Node / Firestore)', department: 'Platform Engineering', location: 'Bengaluru', openings: 2, applicants: 34, stage: 'INTERVIEWING', hiringManager: 'Rohan Kulkarni' },
  { id: 'REQ-205', title: 'HR Operations Specialist', department: 'People Operations', location: 'Hyderabad', openings: 1, applicants: 19, stage: 'OFFER_EXTENDED', hiringManager: 'Priya Menon' },
  { id: 'REQ-206', title: 'Senior Product Designer', department: 'Product & Design', location: 'Bengaluru', openings: 1, applicants: 27, stage: 'OPEN', hiringManager: 'Meera Nair' },
];

export const DEMO_CANDIDATES: readonly DemoCandidate[] = [
  { id: 'CAN-11', name: 'Aarav Sharma', role: 'Staff Backend Engineer', stage: 'TECHNICAL', experienceYears: 8, source: 'Referral' },
  { id: 'CAN-12', name: 'Divya Krishnan', role: 'HR Operations Specialist', stage: 'OFFERED', experienceYears: 5, source: 'LinkedIn' },
  { id: 'CAN-13', name: 'Nikhil Verma', role: 'Senior Product Designer', stage: 'SCREENING', experienceYears: 6, source: 'Careers Page' },
  { id: 'CAN-14', name: 'Sneha Joshi', role: 'Staff Backend Engineer', stage: 'HR_ROUND', experienceYears: 7, source: 'Direct' },
];

export const DEMO_ONBOARDING_TASKS: readonly DemoOnboardingTask[] = [
  { id: 'onb-1', employeeName: 'Ishaan Gupta', employeeId: 'MC-1088', department: 'Platform Engineering', joiningDate: '2026-12-15', checklistItem: 'Company email & Firebase invite activated', owner: 'HR', completed: true },
  { id: 'onb-2', employeeName: 'Ishaan Gupta', employeeId: 'MC-1088', department: 'Platform Engineering', joiningDate: '2026-12-15', checklistItem: 'MacBook Pro M4 provisioned & shipped', owner: 'IT', completed: true },
  { id: 'onb-3', employeeName: 'Ishaan Gupta', employeeId: 'MC-1088', department: 'Platform Engineering', joiningDate: '2026-12-15', checklistItem: 'PAN, Aadhaar & UAN KYC verification', owner: 'EMPLOYEE', completed: false },
  { id: 'onb-4', employeeName: 'Tanya Kapoor', employeeId: 'MC-1089', department: 'Enterprise Sales', joiningDate: '2026-12-18', checklistItem: 'Signed offer letter & NDA archived', owner: 'HR', completed: false },
];

export const DEMO_GOALS: readonly DemoGoalOkr[] = [
  { id: 'okr-1', employeeName: 'Rohan Kulkarni', department: 'Platform Engineering', objective: 'Achieve 99.95% uptime & zero cross-tenant regressions across Q4 releases', cycle: 'Q4 2026', progressPct: 92, rating: 'EXCEEDS' },
  { id: 'okr-2', employeeName: 'Priya Menon', department: 'People Operations', objective: 'Reduce new-hire onboarding turnaround to under 48 hours', cycle: 'Q4 2026', progressPct: 84, rating: 'MEETS' },
  { id: 'okr-3', employeeName: 'Ananya Iyer', department: 'Platform Engineering', objective: 'Deliver attendance correction audit trail & mobile responsive table', cycle: 'Q4 2026', progressPct: 78, rating: 'ON_TRACK' },
];

export const DEMO_EXPENSES: readonly DemoExpenseClaim[] = [
  { id: 'EXP-401', employeeName: 'Kavita Deshmukh', category: 'TRAVEL', description: 'Bengaluru -> Mumbai client enterprise demo flight', amountInr: 11450, submittedDate: '2026-12-08', status: 'PENDING' },
  { id: 'EXP-402', employeeName: 'Rohan Kulkarni', category: 'SOFTWARE', description: 'Load-testing cloud runner credits (Dec)', amountInr: 4200, submittedDate: '2026-12-06', status: 'APPROVED' },
  { id: 'EXP-403', employeeName: 'Ananya Iyer', category: 'EQUIPMENT', description: 'Ergonomic USB-C dock for WFH setup', amountInr: 6800, submittedDate: '2026-12-04', status: 'PENDING' },
];

export const DEMO_ASSETS: readonly DemoAssetItem[] = [
  { id: 'ast-1', assetTag: 'MC-LAP-0142', model: 'Apple MacBook Pro 14" M4 Pro', category: 'LAPTOP', assignedTo: 'Ananya Iyer (MC-1042)', location: 'Bengaluru', status: 'ASSIGNED' },
  { id: 'ast-2', assetTag: 'MC-LAP-0198', model: 'Apple MacBook Air 13" M3', category: 'LAPTOP', assignedTo: null, location: 'Hyderabad IT Store', status: 'IN_STOCK' },
  { id: 'ast-3', assetTag: 'MC-MON-0087', model: 'Dell UltraSharp 27" 4K USB-C', category: 'MONITOR', assignedTo: 'Rohan Kulkarni (MC-1010)', location: 'Bengaluru', status: 'ASSIGNED' },
  { id: 'ast-4', assetTag: 'MC-LAP-0115', model: 'Lenovo ThinkPad X1 Carbon', category: 'LAPTOP', assignedTo: null, location: 'Mumbai IT Desk', status: 'MAINTENANCE' },
];

export const DEMO_DOCUMENTS: readonly DemoEmployeeDoc[] = [
  { id: 'doc-1', title: 'VetanOS Employee Handbook & POSH Policy (2026)', category: 'POLICY', ownerName: 'All Employees', updatedDate: '2026-04-01', verified: true },
  { id: 'doc-2', title: 'Signed Employment Offer — Ananya Iyer', category: 'OFFER_LETTER', ownerName: 'Ananya Iyer', updatedDate: '2024-06-12', verified: true },
  { id: 'doc-3', title: 'Form 16 Part A/B — FY 2025-26', category: 'TAX_FORM', ownerName: 'Siddharth Rao', updatedDate: '2026-06-15', verified: true },
  { id: 'doc-4', title: 'PAN & UAN Verification Packet — Ishaan Gupta', category: 'KYC', ownerName: 'Ishaan Gupta', updatedDate: '2026-12-10', verified: false },
];

export const DEMO_AUDIT_ENTRIES: readonly DemoAuditEntry[] = [
  { id: 'aud-demo-1', timestamp: '2026-12-13 09:42 IST', actor: 'Priya Menon', role: 'HR_ADMIN', action: 'invitation.sent', target: 'employee: MC-1088', outcome: 'SUCCESS' },
  { id: 'aud-demo-2', timestamp: '2026-12-13 09:15 IST', actor: 'Rohan Kulkarni', role: 'MANAGER', action: 'attendance.correction_approved', target: 'attendance_correction: corr-902', outcome: 'SUCCESS' },
  { id: 'aud-demo-3', timestamp: '2026-12-12 18:10 IST', actor: 'Vikram Mehta', role: 'TENANT_OWNER', action: 'user.role_changed', target: 'user: MC-1022', outcome: 'SUCCESS' },
  { id: 'aud-demo-4', timestamp: '2026-12-12 16:04 IST', actor: 'Ananya Iyer', role: 'EMPLOYEE', action: 'administration.view_audit_logs', target: 'auditLogs: meridian-cloud', outcome: 'DENIED' },
];
