import {
  addDaysIsoIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  todayIsoIst,
} from '../utils/istDate';

export type TenantId = 'meridian-cloud' | 'apex-fintech' | (string & {});

export type RoleCode =
  | 'SUPER_ADMIN'
  | 'TENANT_ADMIN'
  | 'HR_ADMIN'
  | 'PAYROLL_ADMIN'
  | 'PAYROLL_REVIEWER'
  | 'MANAGER'
  | 'EMPLOYEE';

export type TaxRegime = 'NEW' | 'OLD';
export type EmployeeStatus = 'ACTIVE' | 'PROBATION' | 'ON_LEAVE';
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'WFH' | 'ABSENT';
export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type LeaveTypeCode = 'PL' | 'CL' | 'SL' | 'CO';
export type PayrollStage = 'DRAFT' | 'CALCULATED' | 'REVIEWED' | 'LOCKED' | 'EXPORTED';

export interface LegalEntity {
  id: string;
  tenantId: TenantId;
  code: string;
  name: string;
  ptState: 'Karnataka' | 'Telangana' | 'Maharashtra';
  cin: string;
  pan: string;
  tan: string;
  pfCode: string;
  city: string;
}

export interface Persona {
  id: string;
  email: string;
  name: string;
  role: RoleCode;
  roleLabel: string;
  tenantId: TenantId;
  tenantName: string;
  employeeId?: string;
  summary: string;
}

export interface LeaveBalance {
  PL: number;
  CL: number;
  SL: number;
  CO: number;
}

export interface Employee {
  id: string;
  tenantId: TenantId;
  entityId: string;
  code: string;
  name: string;
  email: string;
  department: 'Platform Engineering' | 'Product & Design' | 'People & Culture' | 'Finance & Payroll';
  designation: string;
  managerId: string | null;
  location: string;
  joinDate: string;
  annualCtc: number;
  taxRegime: TaxRegime;
  pan: string;
  uan: string;
  bankLast4: string;
  status: EmployeeStatus;
  shift: 'General IST (09:30–18:30)' | 'Hybrid Flex (10:00–19:00)' | 'Product Core (09:00–18:00)';
  leaveBalance: LeaveBalance;
  avatarIndex: 0 | 1 | 2 | 3;
}

export interface AttendanceRecord {
  id: string;
  tenantId: TenantId;
  entityId: string;
  employeeId: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  workedHours: number;
  shift: string;
  status: AttendanceStatus;
  regularization?: {
    reason: string;
    requestedCheckIn: string;
    requestedCheckOut: string;
    status: ApprovalStatus;
  };
}

export interface LeaveRequest {
  id: string;
  tenantId: TenantId;
  entityId: string;
  employeeId: string;
  type: LeaveTypeCode;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: ApprovalStatus;
  appliedOn: string;
  decidedBy?: string;
}

export interface PublicHoliday {
  id: string;
  state: 'Karnataka' | 'Telangana' | 'Maharashtra' | 'National';
  date: string;
  name: string;
  day: string;
}

export type NotificationAudience = 'ADMIN_HR' | 'MANAGER' | 'PAYROLL' | 'EMPLOYEE';

export interface NotificationItem {
  id: string;
  tenantId: TenantId;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  module: 'dashboard' | 'people' | 'attendance' | 'leave' | 'payroll';
  /** Individual recipient employee ID for personal self-service notifications */
  recipientEmployeeId?: string;
  /** Optional subject employee ID for manager reporting-subtree scoping */
  subjectEmployeeId?: string;
  /** Authorized audience groups for tenant-scoped operational notifications */
  audience?: NotificationAudience[];
}

export interface PayrollRunState {
  monthLabel: string;
  stage: PayrollStage;
  lastUpdated: string;
  calculatedBy?: string;
  modifiedBy?: string[];
  reviewedBy?: string;
  lockedBy?: string;
  exportedAt?: string;
  lopDaysByEmployee: Record<string, number>;
}

export interface PayslipBreakdown {
  employeeId: string;
  grossMonthly: number;
  basic: number;
  hra: number;
  specialAllowance: number;
  lopDays: number;
  lopDeduction: number;
  epfEmployee: number;
  epfEmployer: number;
  esicEmployee: number;
  professionalTax: number;
  tdsMonthly: number;
  totalDeductions: number;
  netPay: number;
}

export const HALDEN_ASSETS = {
  skyFull:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_093712_934889a1-5507-486a-85e0-31c87bb725b2.png&w=2400&q=88',
  skySmall:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_093712_934889a1-5507-486a-85e0-31c87bb725b2.png&w=640&q=70',
  painting:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_093759_e422d95f-ccf0-42a4-ad64-da55c989689a.png&w=2400&q=88',
  hand:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094238_0cb8b41c-6868-49d6-b48c-0012d95b2932.png&w=900&q=90',
  statues:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094339_21b17037-cb1b-43e1-9e92-030a5e55fb67.png&w=1400&q=88',
  nightSky:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094037_b5fcf34f-3245-4e3e-9e1d-9d2a2d441bf9.png&w=2400&q=88',
  avatars:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094139_ba6408ec-3977-49ad-bba9-e0e20f5f557a.png&w=200&q=85',
} as const;

export const LEGAL_ENTITIES: LegalEntity[] = [
  {
    id: 'ent-mcs-blr',
    tenantId: 'meridian-cloud',
    code: 'MCS-BLR',
    name: 'Meridian Cloud Systems Pvt. Ltd.',
    ptState: 'Karnataka',
    cin: 'U72900KA2021PTC148920',
    pan: 'AABCM4821K',
    tan: 'BLRM12940E',
    pfCode: 'BGBNG0048291000',
    city: 'Bengaluru',
  },
  {
    id: 'ent-mdl-hyd',
    tenantId: 'meridian-cloud',
    code: 'MDL-HYD',
    name: 'Meridian Digital Labs India Pvt. Ltd.',
    ptState: 'Telangana',
    cin: 'U72200TG2023PTC172410',
    pan: 'AADCM9012L',
    tan: 'HYDM08412C',
    pfCode: 'APHYD0091823000',
    city: 'Hyderabad',
  },
  {
    id: 'ent-apex-mum',
    tenantId: 'apex-fintech',
    code: 'APX-MUM',
    name: 'Apex FinTech Solutions Pvt. Ltd.',
    ptState: 'Maharashtra',
    cin: 'U65990MH2022PTC390112',
    pan: 'AAECA7410P',
    tan: 'MUMA44120F',
    pfCode: 'MHBAN0077210000',
    city: 'Mumbai',
  },
];

export const PERSONAS: Persona[] = [
  {
    id: 'p-super',
    email: 'superadmin@vetanos.in',
    name: 'Aarav Kulkarni',
    role: 'SUPER_ADMIN',
    roleLabel: 'Tenant Super Admin',
    tenantId: 'meridian-cloud',
    tenantName: 'Meridian Cloud Systems',
    employeeId: 'emp-1',
    summary: 'Tenant-scoped senior admin across legal entities, approvals, and payroll lock.',
  },
  {
    id: 'p-hr',
    email: 'hr@meridiancloud.in',
    name: 'Meera Nair',
    role: 'HR_ADMIN',
    roleLabel: 'HR Admin',
    tenantId: 'meridian-cloud',
    tenantName: 'Meridian Cloud Systems',
    employeeId: 'emp-2',
    summary: 'Directory CRUD, org chart, attendance & leave approvals.',
  },
  {
    id: 'p-payroll',
    email: 'payroll@meridiancloud.in',
    name: 'Rohan Deshmukh',
    role: 'PAYROLL_ADMIN',
    roleLabel: 'Payroll Admin (Maker)',
    tenantId: 'meridian-cloud',
    tenantName: 'Meridian Cloud Systems',
    employeeId: 'emp-3',
    summary: 'Calculates monthly INR payroll, statutory PF/PT/TDS & export.',
  },
  {
    id: 'p-reviewer',
    email: 'reviewer@meridiancloud.in',
    name: 'Kavita Rao',
    role: 'PAYROLL_REVIEWER',
    roleLabel: 'Payroll Reviewer (Checker)',
    tenantId: 'meridian-cloud',
    tenantName: 'Meridian Cloud Systems',
    employeeId: 'emp-4',
    summary: 'Audits variances and approves maker-checker payroll runs.',
  },
  {
    id: 'p-manager',
    email: 'manager@meridiancloud.in',
    name: 'Siddharth Menon',
    role: 'MANAGER',
    roleLabel: 'Engineering Manager',
    tenantId: 'meridian-cloud',
    tenantName: 'Meridian Cloud Systems',
    employeeId: 'emp-5',
    summary: 'Approves direct-report leave & attendance regularizations.',
  },
  {
    id: 'p-employee',
    email: 'employee@meridiancloud.in',
    name: 'Ananya Iyer',
    role: 'EMPLOYEE',
    roleLabel: 'Employee',
    tenantId: 'meridian-cloud',
    tenantName: 'Meridian Cloud Systems',
    employeeId: 'emp-6',
    summary: 'Self-service clock-in, leave application, and payslip download.',
  },
  {
    id: 'p-apex-hr',
    email: 'hr@apexfintech.in',
    name: 'Neha Joshi',
    role: 'HR_ADMIN',
    roleLabel: 'Tenant 2 HR Admin',
    tenantId: 'apex-fintech',
    tenantName: 'Apex FinTech Solutions',
    employeeId: 'emp-a1',
    summary: 'Isolated Mumbai FinTech tenant with independent payroll data.',
  },
];

export const INITIAL_EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mcs-blr',
    code: 'MCS-001',
    name: 'Aarav Kulkarni',
    email: 'superadmin@vetanos.in',
    department: 'Platform Engineering',
    designation: 'Chief Technology Officer',
    managerId: null,
    location: 'Bengaluru, KA',
    joinDate: '2021-06-14',
    annualCtc: 4800000,
    taxRegime: 'NEW',
    pan: 'ABCPK4821M',
    uan: '101482910421',
    bankLast4: '8421',
    status: 'ACTIVE',
    shift: 'General IST (09:30–18:30)',
    leaveBalance: { PL: 16, CL: 7, SL: 8, CO: 2 },
    avatarIndex: 0,
  },
  {
    id: 'emp-2',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mcs-blr',
    code: 'MCS-002',
    name: 'Meera Nair',
    email: 'hr@meridiancloud.in',
    department: 'People & Culture',
    designation: 'VP People Operations',
    managerId: 'emp-1',
    location: 'Bengaluru, KA',
    joinDate: '2021-09-01',
    annualCtc: 3100000,
    taxRegime: 'OLD',
    pan: 'ADEPN9102K',
    uan: '101482910538',
    bankLast4: '3910',
    status: 'ACTIVE',
    shift: 'General IST (09:30–18:30)',
    leaveBalance: { PL: 14, CL: 6, SL: 7, CO: 1 },
    avatarIndex: 1,
  },
  {
    id: 'emp-3',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mcs-blr',
    code: 'MCS-003',
    name: 'Rohan Deshmukh',
    email: 'payroll@meridiancloud.in',
    department: 'Finance & Payroll',
    designation: 'Senior Payroll Manager',
    managerId: 'emp-2',
    location: 'Bengaluru, KA',
    joinDate: '2022-02-10',
    annualCtc: 2400000,
    taxRegime: 'NEW',
    pan: 'AFGPD3318R',
    uan: '101482910719',
    bankLast4: '5514',
    status: 'ACTIVE',
    shift: 'General IST (09:30–18:30)',
    leaveBalance: { PL: 12, CL: 5, SL: 6, CO: 0 },
    avatarIndex: 2,
  },
  {
    id: 'emp-4',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mdl-hyd',
    code: 'MDL-011',
    name: 'Kavita Rao',
    email: 'reviewer@meridiancloud.in',
    department: 'Finance & Payroll',
    designation: 'Financial Controller',
    managerId: 'emp-1',
    location: 'Hyderabad, TG',
    joinDate: '2023-04-03',
    annualCtc: 3400000,
    taxRegime: 'OLD',
    pan: 'AHIPR7712Q',
    uan: '101918230114',
    bankLast4: '9024',
    status: 'ACTIVE',
    shift: 'Hybrid Flex (10:00–19:00)',
    leaveBalance: { PL: 15, CL: 6, SL: 8, CO: 1 },
    avatarIndex: 3,
  },
  {
    id: 'emp-5',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mcs-blr',
    code: 'MCS-008',
    name: 'Siddharth Menon',
    email: 'manager@meridiancloud.in',
    department: 'Platform Engineering',
    designation: 'Engineering Manager',
    managerId: 'emp-1',
    location: 'Bengaluru, KA',
    joinDate: '2022-07-18',
    annualCtc: 3600000,
    taxRegime: 'NEW',
    pan: 'AJKPM6290T',
    uan: '101482910902',
    bankLast4: '1187',
    status: 'ACTIVE',
    shift: 'Product Core (09:00–18:00)',
    leaveBalance: { PL: 11, CL: 4, SL: 6, CO: 2 },
    avatarIndex: 0,
  },
  {
    id: 'emp-6',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mcs-blr',
    code: 'MCS-014',
    name: 'Ananya Iyer',
    email: 'employee@meridiancloud.in',
    department: 'Product & Design',
    designation: 'Staff Product Designer',
    managerId: 'emp-5',
    location: 'Bengaluru, KA',
    joinDate: '2023-08-21',
    annualCtc: 2650000,
    taxRegime: 'NEW',
    pan: 'ALMPA2048D',
    uan: '101482911205',
    bankLast4: '6732',
    status: 'ACTIVE',
    shift: 'Hybrid Flex (10:00–19:00)',
    leaveBalance: { PL: 13, CL: 5, SL: 7, CO: 1 },
    avatarIndex: 1,
  },
  {
    id: 'emp-7',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mdl-hyd',
    code: 'MDL-019',
    name: 'Vikramaditya Reddy',
    email: 'vikram.reddy@meridiancloud.in',
    department: 'Platform Engineering',
    designation: 'Senior Backend Engineer',
    managerId: 'emp-5',
    location: 'Hyderabad, TG',
    joinDate: '2024-01-08',
    annualCtc: 2200000,
    taxRegime: 'NEW',
    pan: 'ANOPR5120L',
    uan: '101918230488',
    bankLast4: '4409',
    status: 'ON_LEAVE',
    shift: 'Product Core (09:00–18:00)',
    leaveBalance: { PL: 9, CL: 3, SL: 5, CO: 0 },
    avatarIndex: 2,
  },
  {
    id: 'emp-8',
    tenantId: 'meridian-cloud',
    entityId: 'ent-mdl-hyd',
    code: 'MDL-024',
    name: 'Divya Krishnan',
    email: 'divya.k@meridiancloud.in',
    department: 'Product & Design',
    designation: 'Associate Product Analyst',
    managerId: 'emp-6',
    location: 'Hyderabad, TG',
    joinDate: '2025-11-04',
    annualCtc: 240000,
    taxRegime: 'NEW',
    pan: 'AQWPK1189C',
    uan: '101918230711',
    bankLast4: '2291',
    status: 'PROBATION',
    shift: 'General IST (09:30–18:30)',
    leaveBalance: { PL: 5, CL: 4, SL: 6, CO: 0 },
    avatarIndex: 3,
  },
  // Tenant 2: Apex FinTech Solutions (Isolated)
  {
    id: 'emp-a1',
    tenantId: 'apex-fintech',
    entityId: 'ent-apex-mum',
    code: 'APX-001',
    name: 'Neha Joshi',
    email: 'hr@apexfintech.in',
    department: 'People & Culture',
    designation: 'Head of People & Compliance',
    managerId: null,
    location: 'Mumbai, MH',
    joinDate: '2022-05-02',
    annualCtc: 2950000,
    taxRegime: 'OLD',
    pan: 'ABGPJ8102N',
    uan: '101772100102',
    bankLast4: '7741',
    status: 'ACTIVE',
    shift: 'General IST (09:30–18:30)',
    leaveBalance: { PL: 14, CL: 6, SL: 8, CO: 1 },
    avatarIndex: 1,
  },
  {
    id: 'emp-a2',
    tenantId: 'apex-fintech',
    entityId: 'ent-apex-mum',
    code: 'APX-004',
    name: 'Arjun Malhotra',
    email: 'arjun.m@apexfintech.in',
    department: 'Platform Engineering',
    designation: 'Principal Payments Architect',
    managerId: 'emp-a1',
    location: 'Mumbai, MH',
    joinDate: '2022-10-17',
    annualCtc: 4100000,
    taxRegime: 'NEW',
    pan: 'ACHPM9320F',
    uan: '101772100219',
    bankLast4: '3108',
    status: 'ACTIVE',
    shift: 'Hybrid Flex (10:00–19:00)',
    leaveBalance: { PL: 11, CL: 5, SL: 7, CO: 2 },
    avatarIndex: 0,
  },
  {
    id: 'emp-a3',
    tenantId: 'apex-fintech',
    entityId: 'ent-apex-mum',
    code: 'APX-009',
    name: 'Priya Chatterjee',
    email: 'priya.c@apexfintech.in',
    department: 'Finance & Payroll',
    designation: 'Treasury & Statutory Lead',
    managerId: 'emp-a1',
    location: 'Mumbai, MH',
    joinDate: '2023-07-11',
    annualCtc: 2500000,
    taxRegime: 'OLD',
    pan: 'ADLPC4412H',
    uan: '101772100441',
    bankLast4: '5092',
    status: 'ACTIVE',
    shift: 'General IST (09:30–18:30)',
    leaveBalance: { PL: 13, CL: 6, SL: 6, CO: 0 },
    avatarIndex: 3,
  },
];

export interface SeedDataset {
  employees: Employee[];
  attendance: AttendanceRecord[];
  leaveRequests: LeaveRequest[];
  notifications: NotificationItem[];
  payrollByTenant: Record<string, PayrollRunState>;
}

export function createInitialSeedData(referenceDate: Date = new Date()): SeedDataset {
  const today = todayIsoIst(referenceDate);
  const yesterday = addDaysIsoIst(today, -1);
  const monthLabel = currentMonthLabelIst(referenceDate);
  const todayPretty = formatIsoDateDisplay(today);

  const leave1From = addDaysIsoIst(today, 5);
  const leave1To = addDaysIsoIst(today, 7);
  const leave2From = addDaysIsoIst(today, -1);
  const leave2To = today;
  const leave3Date = addDaysIsoIst(today, 9);
  const leave4From = addDaysIsoIst(today, 11);
  const leave4To = addDaysIsoIst(today, 13);

  const attendance: AttendanceRecord[] = [
    // Today (IST) — Meridian Cloud Systems
    {
      id: `att-1-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-1',
      date: today,
      checkIn: '09:18',
      checkOut: null,
      workedHours: 6.4,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    {
      id: `att-2-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-2',
      date: today,
      checkIn: '09:26',
      checkOut: null,
      workedHours: 6.2,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    {
      id: `att-3-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-3',
      date: today,
      checkIn: '09:47',
      checkOut: null,
      workedHours: 5.9,
      shift: 'General IST (09:30–18:30)',
      status: 'LATE',
      regularization: {
        reason: 'Outer Ring Road metro delay — joined 09:30 standup remotely.',
        requestedCheckIn: '09:30',
        requestedCheckOut: '18:30',
        status: 'PENDING',
      },
    },
    {
      id: `att-4-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mdl-hyd',
      employeeId: 'emp-4',
      date: today,
      checkIn: '09:52',
      checkOut: null,
      workedHours: 5.8,
      shift: 'Hybrid Flex (10:00–19:00)',
      status: 'WFH',
    },
    {
      id: `att-5-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-5',
      date: today,
      checkIn: '09:04',
      checkOut: null,
      workedHours: 6.6,
      shift: 'Product Core (09:00–18:00)',
      status: 'PRESENT',
    },
    {
      id: `att-6-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-6',
      date: today,
      checkIn: '09:58',
      checkOut: null,
      workedHours: 5.7,
      shift: 'Hybrid Flex (10:00–19:00)',
      status: 'WFH',
    },
    {
      id: `att-7-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mdl-hyd',
      employeeId: 'emp-7',
      date: today,
      checkIn: null,
      checkOut: null,
      workedHours: 0,
      shift: 'Product Core (09:00–18:00)',
      status: 'ABSENT',
    },
    {
      id: `att-8-${today}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mdl-hyd',
      employeeId: 'emp-8',
      date: today,
      checkIn: '09:32',
      checkOut: null,
      workedHours: 6.1,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    // Today (IST) — Apex FinTech Solutions
    {
      id: `att-a1-${today}`,
      tenantId: 'apex-fintech',
      entityId: 'ent-apex-mum',
      employeeId: 'emp-a1',
      date: today,
      checkIn: '09:22',
      checkOut: null,
      workedHours: 6.3,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    {
      id: `att-a2-${today}`,
      tenantId: 'apex-fintech',
      entityId: 'ent-apex-mum',
      employeeId: 'emp-a2',
      date: today,
      checkIn: '10:08',
      checkOut: null,
      workedHours: 5.5,
      shift: 'Hybrid Flex (10:00–19:00)',
      status: 'WFH',
    },
    {
      id: `att-a3-${today}`,
      tenantId: 'apex-fintech',
      entityId: 'ent-apex-mum',
      employeeId: 'emp-a3',
      date: today,
      checkIn: '09:35',
      checkOut: null,
      workedHours: 6.0,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    // Historical previous day (IST) — Immutable prior-day records
    {
      id: `att-1-${yesterday}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-1',
      date: yesterday,
      checkIn: '09:12',
      checkOut: '18:34',
      workedHours: 9.4,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    {
      id: `att-2-${yesterday}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-2',
      date: yesterday,
      checkIn: '09:25',
      checkOut: '18:28',
      workedHours: 9.1,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
    {
      id: `att-5-${yesterday}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-5',
      date: yesterday,
      checkIn: '09:02',
      checkOut: '18:15',
      workedHours: 9.2,
      shift: 'Product Core (09:00–18:00)',
      status: 'PRESENT',
    },
    {
      id: `att-6-${yesterday}`,
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-6',
      date: yesterday,
      checkIn: '09:54',
      checkOut: '19:02',
      workedHours: 9.1,
      shift: 'Hybrid Flex (10:00–19:00)',
      status: 'WFH',
    },
    {
      id: `att-a1-${yesterday}`,
      tenantId: 'apex-fintech',
      entityId: 'ent-apex-mum',
      employeeId: 'emp-a1',
      date: yesterday,
      checkIn: '09:20',
      checkOut: '18:32',
      workedHours: 9.2,
      shift: 'General IST (09:30–18:30)',
      status: 'PRESENT',
    },
  ];

  const leaveRequests: LeaveRequest[] = [
    {
      id: 'lv-1',
      tenantId: 'meridian-cloud',
      entityId: 'ent-mcs-blr',
      employeeId: 'emp-6',
      type: 'PL',
      fromDate: leave1From,
      toDate: leave1To,
      days: 3,
      reason: 'Family travel to Kochi',
      status: 'PENDING',
      appliedOn: addDaysIsoIst(today, -2),
    },
    {
      id: 'lv-2',
      tenantId: 'meridian-cloud',
      entityId: 'ent-mdl-hyd',
      employeeId: 'emp-7',
      type: 'SL',
      fromDate: leave2From,
      toDate: leave2To,
      days: 2,
      reason: 'Viral fever recovery',
      status: 'APPROVED',
      appliedOn: addDaysIsoIst(today, -2),
      decidedBy: 'Siddharth Menon',
    },
    {
      id: 'lv-3',
      tenantId: 'meridian-cloud',
      entityId: 'ent-mdl-hyd',
      employeeId: 'emp-8',
      type: 'CL',
      fromDate: leave3Date,
      toDate: leave3Date,
      days: 1,
      reason: 'Passport renewal appointment',
      status: 'PENDING',
      appliedOn: yesterday,
    },
    {
      id: 'lv-4',
      tenantId: 'apex-fintech',
      entityId: 'ent-apex-mum',
      employeeId: 'emp-a2',
      type: 'PL',
      fromDate: leave4From,
      toDate: leave4To,
      days: 3,
      reason: 'Planned annual break',
      status: 'PENDING',
      appliedOn: yesterday,
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'ntf-1',
      tenantId: 'meridian-cloud',
      title: 'Payroll Cycle Ready for Checker Review',
      detail: `${monthLabel} INR payroll calculated for 8 employees across MCS-BLR & MDL-HYD.`,
      timestamp: '14m ago',
      read: false,
      module: 'payroll',
      audience: ['ADMIN_HR', 'PAYROLL'],
    },
    {
      id: 'ntf-2',
      tenantId: 'meridian-cloud',
      title: '2 Leave Requests Pending Approval',
      detail: 'Ananya Iyer (3d PL) and Divya Krishnan (1d CL) await manager decision.',
      timestamp: '1h ago',
      read: false,
      module: 'leave',
      subjectEmployeeId: 'emp-6',
      audience: ['ADMIN_HR', 'MANAGER'],
    },
    {
      id: 'ntf-3',
      tenantId: 'meridian-cloud',
      title: 'Attendance Regularization Submitted',
      detail: `Rohan Deshmukh requested 09:30 check-in correction for ${todayPretty}.`,
      timestamp: '2h ago',
      read: false,
      module: 'attendance',
      subjectEmployeeId: 'emp-3',
      audience: ['ADMIN_HR', 'MANAGER'],
    },
    {
      id: 'ntf-emp6-1',
      tenantId: 'meridian-cloud',
      title: 'Your Leave Application Is Pending Review',
      detail: `3d PL (${formatIsoDateDisplay(leave1From)} – ${formatIsoDateDisplay(leave1To)}) is awaiting manager approval.`,
      timestamp: '1h ago',
      read: false,
      module: 'leave',
      recipientEmployeeId: 'emp-6',
      audience: ['EMPLOYEE'],
    },
    {
      id: 'ntf-a1',
      tenantId: 'apex-fintech',
      title: 'Leave Request Pending Approval',
      detail: `Arjun Malhotra applied for 3 days Privilege Leave (${formatIsoDateDisplay(leave4From)} – ${formatIsoDateDisplay(leave4To)}).`,
      timestamp: '40m ago',
      read: false,
      module: 'leave',
      subjectEmployeeId: 'emp-a2',
      audience: ['ADMIN_HR', 'MANAGER'],
    },
  ];

  const payrollByTenant: Record<TenantId, PayrollRunState> = {
    'meridian-cloud': {
      monthLabel,
      stage: 'CALCULATED',
      lastUpdated: `${todayPretty}, 11:15 IST`,
      calculatedBy: 'Rohan Deshmukh',
      lopDaysByEmployee: {},
    },
    'apex-fintech': {
      monthLabel,
      stage: 'DRAFT',
      lastUpdated: `${todayPretty}, 09:40 IST`,
      lopDaysByEmployee: {},
    },
  };

  return {
    employees: INITIAL_EMPLOYEES.map((e) => ({ ...e, leaveBalance: { ...e.leaveBalance } })),
    attendance,
    leaveRequests,
    notifications,
    payrollByTenant,
  };
}

const DEFAULT_SEED = createInitialSeedData();
export const INITIAL_ATTENDANCE: AttendanceRecord[] = DEFAULT_SEED.attendance;
export const INITIAL_LEAVE_REQUESTS: LeaveRequest[] = DEFAULT_SEED.leaveRequests;
export const INITIAL_NOTIFICATIONS: NotificationItem[] = DEFAULT_SEED.notifications;
export const INITIAL_PAYROLL_BY_TENANT: Record<TenantId, PayrollRunState> =
  DEFAULT_SEED.payrollByTenant;

export const PUBLIC_HOLIDAYS: PublicHoliday[] = [
  { id: 'hol-1', state: 'National', date: '2026-01-26', name: 'Republic Day', day: 'Mon' },
  { id: 'hol-2', state: 'Karnataka', date: '2026-03-19', name: 'Ugadi', day: 'Thu' },
  { id: 'hol-3', state: 'Telangana', date: '2026-03-19', name: 'Ugadi', day: 'Thu' },
  { id: 'hol-4', state: 'National', date: '2026-04-14', name: 'Dr. Ambedkar Jayanti', day: 'Tue' },
  { id: 'hol-5', state: 'Maharashtra', date: '2026-05-01', name: 'Maharashtra Day', day: 'Fri' },
  { id: 'hol-6', state: 'Karnataka', date: '2026-05-01', name: 'May Day', day: 'Fri' },
  { id: 'hol-7', state: 'Telangana', date: '2026-06-02', name: 'Telangana Formation Day', day: 'Tue' },
  { id: 'hol-8', state: 'National', date: '2026-08-15', name: 'Independence Day', day: 'Sat' },
  { id: 'hol-9', state: 'National', date: '2026-10-02', name: 'Gandhi Jayanti', day: 'Fri' },
  { id: 'hol-10', state: 'Karnataka', date: '2026-11-01', name: 'Kannada Rajyotsava', day: 'Sun' },
  { id: 'hol-11', state: 'National', date: '2026-11-08', name: 'Diwali / Deepavali', day: 'Sun' },
];

/**
 * India-First Statutory Payroll Calculator (FY 2026-27)
 * Computes Monthly Gross, Basic (40%), HRA (20%), Special Allowance (40%),
 * Employee & Employer EPF (12% capped at ₹1,800/mo on ₹15k ceiling),
 * ESIC (0.75% employee share when gross <= ₹21,000),
 * State Professional Tax (Karnataka / Telangana / Maharashtra = ₹200/mo),
 * and Monthly TDS under New Tax Regime (FY26 slabs) vs Old Tax Regime (with 80C + HRA).
 */
export function calculateIndianPayroll(
  emp: Employee,
  entity: LegalEntity | undefined,
  lopDays = 0
): PayslipBreakdown {
  const fullMonthly = Math.round(emp.annualCtc / 12);
  const lopDeduction = Math.round((fullMonthly / 30) * lopDays);
  const grossMonthly = Math.max(0, fullMonthly - lopDeduction);

  const basic = Math.round(grossMonthly * 0.4);
  const hra = Math.round(grossMonthly * 0.2);
  const specialAllowance = Math.max(0, grossMonthly - basic - hra);

  // Statutory EPF: 12% of Basic capped at ₹1,800 (wage ceiling ₹15,000)
  const epfWage = Math.min(basic, 15000);
  const epfEmployee = Math.round(epfWage * 0.12);
  const epfEmployer = epfEmployee;

  // ESIC: 0.75% employee contribution if monthly gross <= ₹21,000
  const esicEmployee = grossMonthly > 0 && grossMonthly <= 21000 ? Math.ceil(grossMonthly * 0.0075) : 0;

  // State PT: Karnataka / Telangana / Maharashtra standard slab ₹200/mo for gross >= ₹25,000 (or ₹15,000 in TS)
  const ptThreshold = entity?.ptState === 'Telangana' ? 15000 : 25000;
  const professionalTax = grossMonthly >= ptThreshold ? 200 : 0;

  // Annualized Income Tax & Monthly TDS
  const annualGross = grossMonthly * 12;
  let annualTax = 0;

  if (emp.taxRegime === 'NEW') {
    // New Regime FY26-27: ₹75,000 standard deduction; rebate u/s 87A up to ₹12L taxable
    const taxable = Math.max(0, annualGross - 75000);
    if (taxable > 1200000) {
      if (taxable > 400000) annualTax += Math.min(taxable - 400000, 400000) * 0.05;
      if (taxable > 800000) annualTax += Math.min(taxable - 800000, 400000) * 0.1;
      if (taxable > 1200000) annualTax += Math.min(taxable - 1200000, 400000) * 0.15;
      if (taxable > 1600000) annualTax += Math.min(taxable - 1600000, 400000) * 0.2;
      if (taxable > 2000000) annualTax += Math.min(taxable - 2000000, 400000) * 0.25;
      if (taxable > 2400000) annualTax += (taxable - 2400000) * 0.3;
    }
  } else {
    // Old Regime: ₹50k std deduction + ₹1.5L 80C + estimated HRA exemption (12% gross)
    const hraExemption = Math.round(annualGross * 0.12);
    const taxable = Math.max(0, annualGross - 50000 - 150000 - hraExemption);
    if (taxable > 500000) {
      if (taxable > 250000) annualTax += Math.min(taxable - 250000, 250000) * 0.05;
      if (taxable > 500000) annualTax += Math.min(taxable - 500000, 500000) * 0.2;
      if (taxable > 1000000) annualTax += (taxable - 1000000) * 0.3;
    }
  }

  // Add 4% Health & Education Cess
  const annualTaxWithCess = annualTax * 1.04;
  const tdsMonthly = Math.round(annualTaxWithCess / 12);

  const totalDeductions = epfEmployee + esicEmployee + professionalTax + tdsMonthly;
  const netPay = Math.max(0, grossMonthly - totalDeductions);

  return {
    employeeId: emp.id,
    grossMonthly,
    basic,
    hra,
    specialAllowance,
    lopDays,
    lopDeduction,
    epfEmployee,
    epfEmployer,
    esicEmployee,
    professionalTax,
    tdsMonthly,
    totalDeductions,
    netPay,
  };
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatINRCompact(amount: number): string {
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(2)} Cr`;
  }
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(2)} L`;
  }
  return formatINR(amount);
}
