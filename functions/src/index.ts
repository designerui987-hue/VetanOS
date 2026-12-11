import { randomInt } from 'node:crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  ProvisionEmployeeInput,
  ProvisioningError,
  StoredUserProfileRecord,
  executeProvisionEmployeeAccount,
} from './provisioningCore';

/**
 * Must match firebase-applet-config.json `firestoreDatabaseId` consistently across
 * frontend, Cloud Functions, emulator, and deployment configuration.
 */
const FIRESTORE_DATABASE_ID =
  process.env.VETANOS_FIRESTORE_DATABASE_ID ||
  'ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179';

function getAdminApp() {
  return getApps().length > 0 ? getApp() : initializeApp();
}

function getNamedFirestore() {
  return getFirestore(getAdminApp(), FIRESTORE_DATABASE_ID);
}

/**
 * Generates a cryptographically secure 14-character initial password
 * containing uppercase, lowercase, digits, and safe special characters.
 */
function generateSecureInitialPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*';
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[randomInt(upper.length)],
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
    digits[randomInt(digits.length)],
    symbols[randomInt(symbols.length)],
  ];

  while (chars.length < 14) {
    chars.push(all[randomInt(all.length)]);
  }

  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export const provisionEmployeeAccount = onCall<Partial<ProvisionEmployeeInput>>(
  { region: 'us-central1' },
  async (request) => {
    const adminAuth = getAuth(getAdminApp());
    const db = getNamedFirestore();

    const callerAuth = request.auth
      ? {
          uid: request.auth.uid,
          email:
            typeof request.auth.token.email === 'string'
              ? request.auth.token.email
              : undefined,
          emailVerified: request.auth.token.email_verified === true,
        }
      : null;

    try {
      return await executeProvisionEmployeeAccount(callerAuth, request.data, {
        getCallerProfile: async (uid: string) => {
          const snap = await db.collection('users').doc(uid).get();
          if (!snap.exists) return null;
          const data = snap.data();
          if (!data) return null;
          return {
            uid: String(data.uid ?? ''),
            email: String(data.email ?? ''),
            displayName: String(data.displayName ?? ''),
            tenantId: String(data.tenantId ?? ''),
            employeeId: String(data.employeeId ?? ''),
            role: data.role,
            status: data.status,
          } as StoredUserProfileRecord;
        },
        createAuthUser: async ({ email, password, displayName, disabled }) => {
          const created = await adminAuth.createUser({
            email,
            password,
            displayName,
            emailVerified: false,
            disabled,
          });
          return { uid: created.uid };
        },
        deleteAuthUser: async (uid: string) => {
          await adminAuth.deleteUser(uid);
        },
        writeUserProfile: async (profile: StoredUserProfileRecord) => {
          await db.collection('users').doc(profile.uid).set({
            uid: profile.uid,
            email: profile.email,
            displayName: profile.displayName,
            tenantId: profile.tenantId,
            employeeId: profile.employeeId,
            role: profile.role,
            status: profile.status,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        },
        generateInitialPassword: generateSecureInitialPassword,
      });
    } catch (err: unknown) {
      if (err instanceof ProvisioningError) {
        throw new HttpsError(err.code, err.message);
      }
      throw new HttpsError(
        'internal',
        'An unexpected error occurred while provisioning the employee account.'
      );
    }
  }
);
