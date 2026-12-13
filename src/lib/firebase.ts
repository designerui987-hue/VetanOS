import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth } from 'firebase/auth';
import { Firestore, doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { Functions, getFunctions } from 'firebase/functions';
import { FirebaseStorage, getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export type FirestoreErrorCategory =
  | 'permission'
  | 'not_found'
  | 'network'
  | 'validation'
  | 'auth'
  | 'conflict'
  | 'internal';

export interface FirestoreErrorInfo {
  operationType: OperationType;
  code: string;
  category: FirestoreErrorCategory;
  message: string;
}

const SAFE_ERROR_CODES = new Set([
  'permission-denied',
  'unauthenticated',
  'not-found',
  'already-exists',
  'failed-precondition',
  'invalid-argument',
  'unavailable',
  'deadline-exceeded',
  'resource-exhausted',
  'aborted',
  'cancelled',
]);

export function sanitizeFirestoreError(
  error: unknown,
  operationType: OperationType
): FirestoreErrorInfo {
  const rawCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
          .replace(/^firestore\//, '')
          .trim()
      : '';
  const code = SAFE_ERROR_CODES.has(rawCode) ? rawCode : 'unknown';

  let category: FirestoreErrorCategory = 'internal';
  let message = `Unable to complete Firestore ${operationType} operation. Please try again.`;

  switch (code) {
    case 'permission-denied':
      category = 'permission';
      message = 'You do not have permission to access this Firestore resource.';
      break;
    case 'unauthenticated':
      category = 'auth';
      message = 'Authentication is required to access this resource. Please sign in again.';
      break;
    case 'not-found':
      category = 'not_found';
      message = 'The requested record was not found.';
      break;
    case 'already-exists':
    case 'aborted':
      category = 'conflict';
      message = 'The operation conflicted with an existing or concurrent update. Please retry.';
      break;
    case 'invalid-argument':
    case 'failed-precondition':
      category = 'validation';
      message = 'The Firestore request did not satisfy required preconditions.';
      break;
    case 'unavailable':
    case 'deadline-exceeded':
    case 'cancelled':
      category = 'network';
      message = 'Firestore is temporarily unavailable. Please check your connection and retry.';
      break;
    default:
      break;
  }

  return {
    operationType,
    code,
    category,
    message,
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedFunctions: Functions | null = null;
let cachedStorage: FirebaseStorage | null = null;
let connectionTested = false;

interface ResolvedFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

export function getResolvedFirebaseConfig(): ResolvedFirebaseConfig {
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;
  const envProjectId =
    env && typeof env.VITE_FIREBASE_PROJECT_ID === 'string'
      ? env.VITE_FIREBASE_PROJECT_ID.trim()
      : '';

  if (envProjectId) {
    return {
      projectId: envProjectId,
      appId: String(env?.VITE_FIREBASE_APP_ID ?? '').trim(),
      apiKey: String(env?.VITE_FIREBASE_API_KEY ?? '').trim(),
      authDomain: String(env?.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
      firestoreDatabaseId: String(env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID ?? '').trim(),
      storageBucket: String(env?.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
      messagingSenderId: String(env?.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
    };
  }

  return firebaseConfig;
}

export function getFirebaseApp(): FirebaseApp {
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(getResolvedFirebaseConfig());
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp());
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (!cachedDb) {
    const resolved = getResolvedFirebaseConfig();
    // CRITICAL: Always pass the configured firestoreDatabaseId explicitly when present.
    cachedDb = resolved.firestoreDatabaseId
      ? getFirestore(getFirebaseApp(), resolved.firestoreDatabaseId)
      : getFirestore(getFirebaseApp());
  }
  return cachedDb;
}

export function getFirebaseFunctions(): Functions {
  if (!cachedFunctions) {
    cachedFunctions = getFunctions(getFirebaseApp(), 'us-central1');
  }
  return cachedFunctions;
}

export function isFirebaseStorageConfigured(): boolean {
  return Boolean(getResolvedFirebaseConfig().storageBucket.trim());
}

export function getFirebaseStorage(): FirebaseStorage {
  if (!cachedStorage) {
    const resolved = getResolvedFirebaseConfig();
    if (!resolved.storageBucket.trim()) {
      throw new Error('Firebase Storage bucket is not configured for this environment.');
    }
    cachedStorage = getStorage(getFirebaseApp(), `gs://${resolved.storageBucket.replace(/^gs:\/\//, '')}`);
  }
  return cachedStorage;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  _path?: string | null
): never {
  const sanitized = sanitizeFirestoreError(error, operationType);
  console.error('Firestore Error:', JSON.stringify(sanitized));
  throw new Error(sanitized.message);
}

/**
 * Startup connectivity check against the provisioned Firestore database.
 * Runs once in browser environments; ignores permission denials (which still prove
 * the client reached Firestore) and logs configuration errors if offline.
 */
export async function testFirestoreConnection(): Promise<void> {
  if (typeof window === 'undefined' || connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(getFirebaseDb(), 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore client is offline).');
    }
  }
}

export const FIREBASE_PROJECT_INFO = {
  projectId: firebaseConfig.projectId,
  authDomain: firebaseConfig.authDomain,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
} as const;
