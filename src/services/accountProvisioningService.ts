import { httpsCallable } from 'firebase/functions';
import type { RoleCode } from '../data/vetanosSeed';
import { getFirebaseFunctions } from '../lib/firebase';

export interface ProvisionEmployeeRequest {
  email: string;
  displayName: string;
  employeeId: string;
  role: RoleCode;
  tenantId: string;
  status?: 'ACTIVE' | 'INACTIVE';
  initialPassword?: string;
}

export interface ProvisionEmployeeResponse {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: 'ACTIVE' | 'INACTIVE';
  /** One-time display only. Never persist to localStorage, Firestore, or logs. */
  initialPassword: string;
  passwordGenerated: boolean;
}

export function formatProvisioningError(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : '';

  if (code === 'functions/not-found' || code === 'functions/unavailable') {
    return 'The provisionEmployeeAccount Cloud Function is not deployed or unreachable. Deploy functions (`firebase deploy --only functions`) before creating live accounts.';
  }
  if (code === 'functions/permission-denied') {
    return message || 'You do not have permission to provision this role or tenant.';
  }
  if (code === 'functions/already-exists') {
    return message || 'An account with this company email already exists.';
  }
  if (code === 'functions/invalid-argument') {
    return message || 'Please check the employee name, email, employee ID, role, and password.';
  }
  if (code === 'functions/unauthenticated') {
    return 'Your administrator session expired. Please sign in again.';
  }
  return (
    message ||
    'Unable to reach the HR provisioning Cloud Function. Confirm it has been deployed to Firebase.'
  );
}

/**
 * Calls the trusted `provisionEmployeeAccount` Firebase Cloud Function.
 * Admin SDK credentials never exist in the browser.
 */
export async function provisionEmployeeViaCloudFunction(
  payload: ProvisionEmployeeRequest
): Promise<ProvisionEmployeeResponse> {
  const callable = httpsCallable<ProvisionEmployeeRequest, ProvisionEmployeeResponse>(
    getFirebaseFunctions(),
    'provisionEmployeeAccount'
  );
  const response = await callable(payload);
  return response.data;
}
