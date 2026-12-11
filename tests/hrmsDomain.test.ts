import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LEGAL_ENTITIES,
  NotificationItem,
  PERSONAS,
  calculateIndianPayroll,
  createInitialSeedData,
} from '../src/data/vetanosSeed';
import {
  advancePayrollStageTransition,
  applyLeaveTransition,
  clockToggleSelfTransition,
  decideLeaveTransition,
  decideRegularizationTransition,
  deduplicateAttendance,
  getRoleCapabilities,
  getRoleScopedPendingQueue,
  getVisibleNotifications,
  markAllNotificationsReadTransition,
  markNotificationReadTransition,
  setEmployeeLopTransition,
  submitRegularizationTransition,
  toggleEmployeeTaxRegimeTransition,
  validateRegularizationInput,
} from '../src/state/hrmsDomain';
import { addDaysIsoIst, calculateWorkedHours, todayIsoIst } from '../src/utils/istDate';

const FIXED_DATE = new Date('2026-12-11T05:30:00Z'); // 2026-12-11 11:00 IST
const TODAY = todayIsoIst(FIXED_DATE);
const YESTERDAY = addDaysIsoIst(TODAY, -1);

const superAdmin = PERSONAS.find((p) => p.id === 'p-super')!;
const hrAdmin = PERSONAS.find((p) => p.id === 'p-hr')!;
const payrollAdmin = PERSONAS.find((p) => p.id === 'p-payroll')!;
const payrollReviewer = PERSONAS.find((p) => p.id === 'p-reviewer')!;
const manager = PERSONAS.find((p) => p.id === 'p-manager')!;
const employee = PERSONAS.find((p) => p.id === 'p-employee')!;
const apexHr = PERSONAS.find((p) => p.id === 'p-apex-hr')!;

describe('1. Payroll maker-checker protection & stage restrictions', () => {
  it('allows LOP and tax regime edits in DRAFT and CALCULATED stages for authorized roles', () => {
    let state = createInitialSeedData(FIXED_DATE);
    assert.equal(state.payrollByTenant['meridian-cloud'].stage, 'CALCULATED');

    const lopRes = setEmployeeLopTransition(state, payrollAdmin, 'emp-6', 2);
    assert.equal(lopRes.ok, true);
    state = lopRes.state;
    assert.equal(state.payrollByTenant['meridian-cloud'].lopDaysByEmployee['emp-6'], 2);

    const beforeRegime = state.employees.find((e) => e.id === 'emp-6')!.taxRegime;
    const regRes = toggleEmployeeTaxRegimeTransition(state, payrollAdmin, 'emp-6');
    assert.equal(regRes.ok, true);
    state = regRes.state;
    assert.notEqual(state.employees.find((e) => e.id === 'emp-6')!.taxRegime, beforeRegime);
  });

  it('blocks LOP days and tax regime changes once payroll reaches REVIEWED', () => {
    let state = createInitialSeedData(FIXED_DATE);

    // Checker approves review (CALCULATED -> REVIEWED)
    const revRes = advancePayrollStageTransition(
      state,
      payrollReviewer,
      'REVIEWED',
      '11 Dec 2026, 12:00 IST'
    );
    assert.equal(revRes.ok, true);
    state = revRes.state;
    assert.equal(state.payrollByTenant['meridian-cloud'].stage, 'REVIEWED');

    // Attempt to mutate LOP in REVIEWED -> blocked in store
    const lopBlocked = setEmployeeLopTransition(state, payrollAdmin, 'emp-6', 3);
    assert.equal(lopBlocked.ok, false);
    assert.equal(state.payrollByTenant['meridian-cloud'].lopDaysByEmployee['emp-6'], undefined);

    // Attempt to toggle tax regime in REVIEWED by Payroll Admin, HR Admin, or Employee -> all blocked
    for (const actor of [payrollAdmin, hrAdmin, employee]) {
      const regBlocked = toggleEmployeeTaxRegimeTransition(state, actor, 'emp-6');
      assert.equal(regBlocked.ok, false, `Expected ${actor.role} tax regime edit to be blocked at REVIEWED`);
    }
  });

  it('allows authorized Payroll Admin to reopen REVIEWED cycle to DRAFT and resume editing', () => {
    let state = createInitialSeedData(FIXED_DATE);
    state = advancePayrollStageTransition(state, payrollReviewer, 'REVIEWED', '11 Dec 2026, 12:00 IST').state;

    // Non-maker (Reviewer) cannot reopen
    const reviewerReopen = advancePayrollStageTransition(state, payrollReviewer, 'DRAFT', '11 Dec 2026, 12:05 IST');
    assert.equal(reviewerReopen.ok, false);

    // Authorized maker (Payroll Admin) can reopen REVIEWED -> DRAFT
    const makerReopen = advancePayrollStageTransition(state, payrollAdmin, 'DRAFT', '11 Dec 2026, 12:06 IST');
    assert.equal(makerReopen.ok, true);
    state = makerReopen.state;
    assert.equal(state.payrollByTenant['meridian-cloud'].stage, 'DRAFT');

    // Inputs are editable again in DRAFT
    const lopRes = setEmployeeLopTransition(state, payrollAdmin, 'emp-6', 1);
    assert.equal(lopRes.ok, true);
    assert.equal(lopRes.state.payrollByTenant['meridian-cloud'].lopDaysByEmployee['emp-6'], 1);
  });

  it('enforces strict immutability at LOCKED and EXPORTED stages (blocks edits and reopening)', () => {
    let state = createInitialSeedData(FIXED_DATE);
    state = advancePayrollStageTransition(state, payrollReviewer, 'REVIEWED', '11 Dec 2026, 12:00 IST').state;
    state = advancePayrollStageTransition(state, payrollAdmin, 'LOCKED', '11 Dec 2026, 12:15 IST').state;
    assert.equal(state.payrollByTenant['meridian-cloud'].stage, 'LOCKED');

    // Reopen from LOCKED must be rejected
    assert.equal(
      advancePayrollStageTransition(state, payrollAdmin, 'DRAFT', '11 Dec 2026, 12:20 IST').ok,
      false
    );
    assert.equal(setEmployeeLopTransition(state, superAdmin, 'emp-6', 4).ok, false);
    assert.equal(toggleEmployeeTaxRegimeTransition(state, superAdmin, 'emp-6').ok, false);

    // Export from LOCKED succeeds
    const expRes = advancePayrollStageTransition(state, payrollAdmin, 'EXPORTED', '11 Dec 2026, 12:30 IST');
    assert.equal(expRes.ok, true);
    state = expRes.state;
    assert.equal(state.payrollByTenant['meridian-cloud'].stage, 'EXPORTED');

    // Reopen and edits from EXPORTED remain strictly blocked
    assert.equal(
      advancePayrollStageTransition(state, superAdmin, 'DRAFT', '11 Dec 2026, 12:35 IST').ok,
      false
    );
    assert.equal(setEmployeeLopTransition(state, superAdmin, 'emp-6', 2).ok, false);
    assert.equal(toggleEmployeeTaxRegimeTransition(state, superAdmin, 'emp-6').ok, false);
  });

  it('preserves existing Indian statutory payroll formulas unchanged', () => {
    const state = createInitialSeedData(FIXED_DATE);
    const emp = state.employees.find((e) => e.id === 'emp-6')!;
    const entity = LEGAL_ENTITIES.find((le) => le.id === emp.entityId);
    const base = calculateIndianPayroll(emp, entity, 0);
    const withLop = calculateIndianPayroll(emp, entity, 3);
    assert.equal(base.epfEmployee, 1800);
    assert.equal(base.professionalTax, 200);
    assert.ok(withLop.lopDeduction > 0);
    assert.ok(withLop.netPay < base.netPay);
  });

  it('blocks SUPER_ADMIN self-approval when they calculated or modified a run and scopes payroll.view_all strictly by RBAC', () => {
    // Only SUPER_ADMIN, PAYROLL_ADMIN, and PAYROLL_REVIEWER have payroll.view_all
    assert.equal(getRoleCapabilities(superAdmin).canViewAllPayroll, true);
    assert.equal(getRoleCapabilities(payrollAdmin).canViewAllPayroll, true);
    assert.equal(getRoleCapabilities(payrollReviewer).canViewAllPayroll, true);
    assert.equal(getRoleCapabilities(hrAdmin).canViewAllPayroll, false);
    assert.equal(getRoleCapabilities(manager).canViewAllPayroll, false);
    assert.equal(getRoleCapabilities(employee).canViewAllPayroll, false);

    // SUPER_ADMIN reopens to DRAFT, calculates cycle, then attempts to approve own run -> blocked
    let state = createInitialSeedData(FIXED_DATE);
    state = advancePayrollStageTransition(state, superAdmin, 'DRAFT', '11 Dec 2026, 11:00 IST').state;
    const calcRes = advancePayrollStageTransition(
      state,
      superAdmin,
      'CALCULATED',
      '11 Dec 2026, 11:05 IST'
    );
    assert.equal(calcRes.ok, true);
    state = calcRes.state;

    const selfApprove = advancePayrollStageTransition(
      state,
      superAdmin,
      'REVIEWED',
      '11 Dec 2026, 11:10 IST'
    );
    assert.equal(selfApprove.ok, false);

    // An independent Payroll Reviewer CAN approve the run calculated by SUPER_ADMIN
    const independentApprove = advancePayrollStageTransition(
      state,
      payrollReviewer,
      'REVIEWED',
      '11 Dec 2026, 11:12 IST'
    );
    assert.equal(independentApprove.ok, true);

    // Modifying LOP on a CALCULATED run also blocks that modifier from approving the same run
    let modState = createInitialSeedData(FIXED_DATE);
    const lopBySuper = setEmployeeLopTransition(modState, superAdmin, 'emp-6', 1);
    assert.equal(lopBySuper.ok, true);
    modState = lopBySuper.state;
    const approveAfterModify = advancePayrollStageTransition(
      modState,
      superAdmin,
      'REVIEWED',
      '11 Dec 2026, 11:15 IST'
    );
    assert.equal(approveAfterModify.ok, false);
  });
});

describe('2. Employee notification privacy & Dashboard approval queue alignment', () => {
  it('shows Employee ONLY notifications explicitly addressed to their employeeId (hides tenant-level and legacy items)', () => {
    const state = createInitialSeedData(FIXED_DATE);
    const legacyNoRecipient: NotificationItem = {
      id: 'ntf-legacy-1',
      tenantId: 'meridian-cloud',
      title: 'Legacy Tenant Broadcast',
      detail: 'Old localStorage item without recipient metadata.',
      timestamp: '3h ago',
      read: false,
      module: 'leave',
    };
    const otherEmpPersonal: NotificationItem = {
      id: 'ntf-other-emp',
      tenantId: 'meridian-cloud',
      title: 'Leave Approved',
      detail: 'Personal notice for emp-7',
      timestamp: '10m ago',
      read: false,
      module: 'leave',
      recipientEmployeeId: 'emp-7',
      audience: ['EMPLOYEE'],
    };
    const notifications = [legacyNoRecipient, otherEmpPersonal, ...state.notifications];
    const meridianEmps = state.employees.filter((e) => e.tenantId === 'meridian-cloud');

    const empVisible = getVisibleNotifications(notifications, employee, meridianEmps);
    assert.ok(empVisible.length >= 1);
    for (const n of empVisible) {
      assert.equal(n.tenantId, 'meridian-cloud');
      assert.equal(n.recipientEmployeeId, employee.employeeId);
    }
    assert.equal(empVisible.some((n) => n.id === 'ntf-legacy-1'), false);
    assert.equal(empVisible.some((n) => n.id === 'ntf-other-emp'), false);
    assert.equal(empVisible.some((n) => n.id === 'ntf-1'), false);
    assert.equal(empVisible.some((n) => n.id === 'ntf-3'), false);
  });

  it('preserves HR/Admin tenant-scoped visibility and prevents cross-tenant leakage', () => {
    const state = createInitialSeedData(FIXED_DATE);
    const meridianEmps = state.employees.filter((e) => e.tenantId === 'meridian-cloud');
    const apexEmps = state.employees.filter((e) => e.tenantId === 'apex-fintech');

    const hrVisible = getVisibleNotifications(state.notifications, hrAdmin, meridianEmps);
    assert.equal(hrVisible.some((n) => n.id === 'ntf-1'), true);
    assert.equal(hrVisible.some((n) => n.id === 'ntf-2'), true);
    assert.equal(hrVisible.some((n) => n.id === 'ntf-3'), true);
    // Personal employee notification addressed to emp-6 is private to emp-6
    assert.equal(hrVisible.some((n) => n.id === 'ntf-emp6-1'), false);
    // Zero Apex FinTech notifications visible in Meridian Cloud
    assert.equal(hrVisible.some((n) => n.tenantId === 'apex-fintech'), false);

    // Manager Siddharth (emp-5) sees emp-6 (direct report) leave alert, not emp-3 (outside subtree) or payroll
    const mgrVisible = getVisibleNotifications(state.notifications, manager, meridianEmps);
    assert.equal(mgrVisible.some((n) => n.id === 'ntf-2'), true);
    assert.equal(mgrVisible.some((n) => n.id === 'ntf-3'), false);
    assert.equal(mgrVisible.some((n) => n.id === 'ntf-1'), false);

    // Apex HR sees only Apex notifications
    const apexVisible = getVisibleNotifications(state.notifications, apexHr, apexEmps);
    assert.equal(apexVisible.length, 1);
    assert.equal(apexVisible[0].id, 'ntf-a1');
  });

  it('scopes markNotificationRead and markAllNotificationsRead strictly to visible notifications', () => {
    let state = createInitialSeedData(FIXED_DATE);
    // Employee marks all read -> should only mark ntf-emp6-1, NOT ntf-1/ntf-2/ntf-3
    state = markAllNotificationsReadTransition(state, employee);
    assert.equal(state.notifications.find((n) => n.id === 'ntf-emp6-1')!.read, true);
    assert.equal(state.notifications.find((n) => n.id === 'ntf-1')!.read, false);
    assert.equal(state.notifications.find((n) => n.id === 'ntf-2')!.read, false);
    assert.equal(state.notifications.find((n) => n.id === 'ntf-a1')!.read, false);

    // Employee attempting to mark an Admin notification read by ID has no effect
    state = markNotificationReadTransition(state, employee, 'ntf-1');
    assert.equal(state.notifications.find((n) => n.id === 'ntf-1')!.read, false);
  });

  it('aligns Dashboard approval queue visibility with role boundaries', () => {
    const state = createInitialSeedData(FIXED_DATE);

    // Employee sees only own pending requests (lv-1 for emp-6, 0 regularizations)
    const empQueue = getRoleScopedPendingQueue(state, employee, 'ALL');
    assert.deepEqual(empQueue.pendingLeaves.map((l) => l.id), ['lv-1']);
    assert.equal(empQueue.pendingRegularizations.length, 0);

    // Manager Siddharth (emp-5) sees direct/indirect reports (emp-6 lv-1, emp-8 lv-3), NOT emp-3's regularization
    const mgrQueue = getRoleScopedPendingQueue(state, manager, 'ALL');
    assert.deepEqual(mgrQueue.pendingLeaves.map((l) => l.id).sort(), ['lv-1', 'lv-3']);
    assert.equal(mgrQueue.pendingRegularizations.length, 0);

    // HR Admin sees all Meridian Cloud pending leaves & regularizations, never Apex
    const hrQueue = getRoleScopedPendingQueue(state, hrAdmin, 'ALL');
    assert.equal(hrQueue.pendingLeaves.length, 2);
    assert.equal(hrQueue.pendingRegularizations.length, 1);
    assert.equal(hrQueue.pendingLeaves.some((l) => l.tenantId === 'apex-fintech'), false);
  });
});

describe('3. Leave approval idempotency & balance protection', () => {
  it('deducts leave balance exactly once on PENDING -> APPROVED and rejects duplicate approvals', () => {
    const initial = createInitialSeedData(FIXED_DATE);
    const empBefore = initial.employees.find((e) => e.id === 'emp-6')!;
    const initialPl = empBefore.leaveBalance.PL; // 13

    // First approval succeeds and deducts 3 PL days
    const first = decideLeaveTransition(initial, manager, 'lv-1', 'APPROVED');
    assert.equal(first.ok, true);
    assert.equal(first.state.leaveRequests.find((l) => l.id === 'lv-1')!.status, 'APPROVED');
    assert.equal(first.state.employees.find((e) => e.id === 'emp-6')!.leaveBalance.PL, initialPl - 3);
    // Personal decision notification addressed to emp-6
    assert.equal(first.state.notifications[0].recipientEmployeeId, 'emp-6');

    // Second approval attempt on already-approved lv-1 is rejected & balance stays untouched
    const second = decideLeaveTransition(first.state, manager, 'lv-1', 'APPROVED');
    assert.equal(second.ok, false);
    assert.equal(second.alreadyProcessed, true);
    assert.equal(second.state.employees.find((e) => e.id === 'emp-6')!.leaveBalance.PL, initialPl - 3);

    // Attempt to reject an already-approved request is also rejected
    const rejectAfterApprove = decideLeaveTransition(first.state, hrAdmin, 'lv-1', 'REJECTED');
    assert.equal(rejectAfterApprove.ok, false);
    assert.equal(rejectAfterApprove.alreadyProcessed, true);
  });

  it('never deducts leave balance when a pending request is rejected and blocks re-approval', () => {
    const initial = createInitialSeedData(FIXED_DATE);
    const initialPl = initial.employees.find((e) => e.id === 'emp-6')!.leaveBalance.PL;

    const rej = decideLeaveTransition(initial, manager, 'lv-1', 'REJECTED');
    assert.equal(rej.ok, true);
    assert.equal(rej.state.leaveRequests.find((l) => l.id === 'lv-1')!.status, 'REJECTED');
    assert.equal(rej.state.employees.find((e) => e.id === 'emp-6')!.leaveBalance.PL, initialPl);

    // Subsequent approve attempt fails and keeps balance unchanged
    const approveAfterReject = decideLeaveTransition(rej.state, hrAdmin, 'lv-1', 'APPROVED');
    assert.equal(approveAfterReject.ok, false);
    assert.equal(approveAfterReject.alreadyProcessed, true);
    assert.equal(approveAfterReject.state.employees.find((e) => e.id === 'emp-6')!.leaveBalance.PL, initialPl);
  });

  it('enforces manager reporting subtree and tenant boundaries on leave decisions', () => {
    const initial = createInitialSeedData(FIXED_DATE);
    // Apply leave for emp-3 (reports to emp-2, NOT manager emp-5)
    const applied = applyLeaveTransition(
      initial,
      payrollAdmin,
      {
        employeeId: 'emp-3',
        type: 'CL',
        fromDate: addDaysIsoIst(TODAY, 2),
        toDate: addDaysIsoIst(TODAY, 2),
        days: 1,
        reason: 'Personal errand',
      },
      TODAY
    );
    assert.equal(applied.ok, true);
    const createdLeaveId = applied.state.leaveRequests[0].id;

    // Manager Siddharth cannot approve emp-3 (outside subtree)
    const mgrBlocked = decideLeaveTransition(applied.state, manager, createdLeaveId, 'APPROVED');
    assert.equal(mgrBlocked.ok, false);

    // Apex HR cannot approve Meridian Cloud lv-1
    const crossTenantBlocked = decideLeaveTransition(applied.state, apexHr, 'lv-1', 'APPROVED');
    assert.equal(crossTenantBlocked.ok, false);
  });
});

describe('4. Attendance regularization validation', () => {
  it('rejects invalid 24-hour HH:mm times, checkOut <= checkIn, invalid dates, and missing employees', () => {
    const state = createInitialSeedData(FIXED_DATE);

    // Invalid time format (25:00)
    const badFormat = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: TODAY,
        requestedCheckIn: '25:00',
        requestedCheckOut: '18:30',
        reason: 'Missed punch',
      },
      TODAY
    );
    assert.equal(badFormat.ok, false);

    // Checkout earlier than checkin (no overnight invention)
    const reversed = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: TODAY,
        requestedCheckIn: '18:30',
        requestedCheckOut: '09:30',
        reason: 'Swapped times',
      },
      TODAY
    );
    assert.equal(reversed.ok, false);

    // Checkout equal to checkin
    const equalTime = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: TODAY,
        requestedCheckIn: '09:30',
        requestedCheckOut: '09:30',
        reason: 'Zero duration',
      },
      TODAY
    );
    assert.equal(equalTime.ok, false);

    // Invalid calendar date (Feb 30)
    const badDate = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: '2026-02-30',
        requestedCheckIn: '09:30',
        requestedCheckOut: '18:30',
        reason: 'Bad calendar date',
      },
      TODAY
    );
    assert.equal(badDate.ok, false);

    // Future date rejected
    const futureDate = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: addDaysIsoIst(TODAY, 2),
        requestedCheckIn: '09:30',
        requestedCheckOut: '18:30',
        reason: 'Future shift',
      },
      TODAY
    );
    assert.equal(futureDate.ok, false);

    // Invalid / cross-tenant employee ID rejected
    const missingEmp = submitRegularizationTransition(
      state,
      hrAdmin,
      {
        employeeId: 'emp-a1', // Apex employee while signed in as Meridian HR
        date: TODAY,
        requestedCheckIn: '09:30',
        requestedCheckOut: '18:30',
        reason: 'Cross-tenant attempt',
      },
      TODAY
    );
    assert.equal(missingEmp.ok, false);

    // Employee trying to submit for another employee rejected
    const otherEmp = validateRegularizationInput({
      employees: state.employees,
      attendance: state.attendance,
      persona: employee,
      input: {
        employeeId: 'emp-5',
        date: TODAY,
        requestedCheckIn: '09:30',
        requestedCheckOut: '18:30',
        reason: 'Impersonation attempt',
      },
      todayIso: TODAY,
    });
    assert.equal(otherEmp.valid, false);
  });

  it('prevents duplicate pending regularization requests for the same attendance record and calculates exact hours on approval', () => {
    let state = createInitialSeedData(FIXED_DATE);

    // First valid submission for emp-6 today succeeds
    const first = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: TODAY,
        requestedCheckIn: '09:15',
        requestedCheckOut: '18:45',
        reason: 'Client workshop check-in',
      },
      TODAY
    );
    assert.equal(first.ok, true);
    state = first.state;

    // Duplicate pending submission for the same (tenant, employee, date) must be rejected
    const duplicate = submitRegularizationTransition(
      state,
      employee,
      {
        employeeId: 'emp-6',
        date: TODAY,
        requestedCheckIn: '09:00',
        requestedCheckOut: '18:00',
        reason: 'Duplicate request',
      },
      TODAY
    );
    assert.equal(duplicate.ok, false);

    // Approve regularization and verify worked hours = 9.5h
    const targetAtt = state.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === TODAY
    )!;
    const approved = decideRegularizationTransition(state, manager, targetAtt.id, 'APPROVED');
    assert.equal(approved.ok, true);
    const updatedAtt = approved.state.attendance.find((a) => a.id === targetAtt.id)!;
    assert.equal(updatedAtt.checkIn, '09:15');
    assert.equal(updatedAtt.checkOut, '18:45');
    assert.equal(updatedAtt.workedHours, calculateWorkedHours('09:15', '18:45'));
    assert.equal(updatedAtt.workedHours, 9.5);
    assert.equal(updatedAtt.regularization?.status, 'APPROVED');
  });
});

describe('5. Attendance date isolation', () => {
  it('updates only today IST attendance on clock-out while preserving historical records unchanged', () => {
    const initial = createInitialSeedData(FIXED_DATE);
    const yestBefore = initial.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === YESTERDAY
    )!;
    assert.ok(yestBefore);

    // Clock out emp-6 today at 18:58 IST (checked in at 09:58 -> 9.0h)
    const clockedOut = clockToggleSelfTransition(initial, employee, TODAY, '18:58');
    assert.equal(clockedOut.ok, true);

    const todayAfter = clockedOut.state.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === TODAY
    )!;
    const yestAfter = clockedOut.state.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === YESTERDAY
    )!;

    assert.equal(todayAfter.checkOut, '18:58');
    assert.equal(todayAfter.workedHours, 9.0);
    // Historical record completely unchanged
    assert.deepEqual(yestAfter, yestBefore);
  });

  it('deduplicates attendance records strictly by (tenantId, employeeId, date)', () => {
    const initial = createInitialSeedData(FIXED_DATE);
    const duplicateRow = { ...initial.attendance[0], id: 'dup-row' };
    const deduped = deduplicateAttendance([...initial.attendance, duplicateRow]);
    assert.equal(deduped.length, initial.attendance.length);
  });

  it('keeps regularization on a historical date isolated from today record', () => {
    const initial = createInitialSeedData(FIXED_DATE);
    const todayBefore = initial.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === TODAY
    )!;

    const res = submitRegularizationTransition(
      initial,
      employee,
      {
        employeeId: 'emp-6',
        date: YESTERDAY,
        requestedCheckIn: '09:30',
        requestedCheckOut: '18:30',
        reason: 'Missed afternoon punch',
      },
      TODAY
    );
    assert.equal(res.ok, true);

    const todayAfter = res.state.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === TODAY
    )!;
    const yestAfter = res.state.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.employeeId === 'emp-6' && a.date === YESTERDAY
    )!;

    assert.deepEqual(todayAfter, todayBefore);
    assert.equal(yestAfter.regularization?.status, 'PENDING');
  });
});

describe('6. Tenant data isolation', () => {
  it('blocks cross-tenant payroll, leave, attendance, and notification operations', () => {
    const state = createInitialSeedData(FIXED_DATE);

    // Meridian Payroll Admin cannot modify Apex employee LOP or tax regime
    assert.equal(setEmployeeLopTransition(state, payrollAdmin, 'emp-a2', 2).ok, false);
    assert.equal(toggleEmployeeTaxRegimeTransition(state, payrollAdmin, 'emp-a2').ok, false);

    // Apex HR cannot decide Meridian leave or regularization
    assert.equal(decideLeaveTransition(state, apexHr, 'lv-1', 'APPROVED').ok, false);
    const meridianRegAtt = state.attendance.find(
      (a) => a.tenantId === 'meridian-cloud' && a.regularization?.status === 'PENDING'
    )!;
    assert.equal(decideRegularizationTransition(state, apexHr, meridianRegAtt.id, 'APPROVED').ok, false);

    // Payroll stages advance independently per tenant
    const meridianReviewed = advancePayrollStageTransition(
      state,
      payrollReviewer,
      'REVIEWED',
      '11 Dec 2026, 12:00 IST'
    );
    assert.equal(meridianReviewed.ok, true);
    assert.equal(meridianReviewed.state.payrollByTenant['meridian-cloud'].stage, 'REVIEWED');
    assert.equal(meridianReviewed.state.payrollByTenant['apex-fintech'].stage, 'DRAFT');
  });
});
