import {
  EmailAuthProvider,
  User,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import { getFirebaseAuth } from '../lib/firebase';
import { validatePasswordStrength } from './provisioningPolicy';

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface PasswordResetResult {
  ok: boolean;
  message: string;
}

export const PASSWORD_RESET_NEUTRAL_MESSAGE =
  'If an active VetanOS account exists for that company email address, a password reset link has been sent.';

export function mapFirebaseUser(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    emailVerified: user.emailVerified,
  };
}

/**
 * Formats Firebase Auth error codes into safe, non-enumerating user messages.
 * Never reveals whether an email address is registered on credential failures.
 */
export function formatAuthError(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'Invalid company email or password. Please verify your credentials and try again.';
    case 'auth/user-disabled':
      return 'This VetanOS account has been disabled. Please contact your HR administrator.';
    case 'auth/too-many-requests':
      return 'Too many attempts detected. Please wait a few minutes before trying again or reset your password.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Please check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication. Contact your administrator to enable it in Firebase Console.';
    case 'auth/requires-recent-login':
      return 'For security, please re-enter your current password to verify your identity.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 8 characters including letters and numbers).';
    default:
      return 'Unable to complete authentication request. Please check your connection and try again.';
  }
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthUserSummary> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw { code: 'auth/invalid-credential' };
  }
  const auth = getFirebaseAuth();
  const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
  const mapped = mapFirebaseUser(credential.user);
  if (!mapped) {
    throw new Error('Authentication completed without a valid Firebase user identity.');
  }
  return mapped;
}

export async function signOutUser(): Promise<void> {
  const auth = getFirebaseAuth();
  await signOut(auth);
}

/**
 * Triggers Firebase password recovery without exposing whether the email exists.
 * Only genuine network/configuration failures are surfaced; `auth/user-not-found`
 * returns the exact same neutral confirmation message.
 */
export async function executePasswordReset(
  email: string,
  sendResetFn: (targetEmail: string) => Promise<void>
): Promise<PasswordResetResult> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      message: 'Please enter a valid company email address.',
    };
  }

  try {
    await sendResetFn(cleanEmail);
    return {
      ok: true,
      message: PASSWORD_RESET_NEUTRAL_MESSAGE,
    };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';

    // Prevent account enumeration: treat unknown users identically to valid users.
    if (code === 'auth/user-not-found' || code === 'auth/invalid-email') {
      return {
        ok: true,
        message: PASSWORD_RESET_NEUTRAL_MESSAGE,
      };
    }

    if (code === 'auth/network-request-failed' || code === 'auth/too-many-requests') {
      return {
        ok: false,
        message: formatAuthError(error),
      };
    }

    return {
      ok: false,
      message: 'Unable to send password reset email right now. Please try again shortly.',
    };
  }
}

export async function requestPasswordReset(email: string): Promise<PasswordResetResult> {
  const auth = getFirebaseAuth();
  return executePasswordReset(email, (cleanEmail) => sendPasswordResetEmail(auth, cleanEmail));
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  const auth = getFirebaseAuth();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be signed in to request a verification email.');
  }
  await sendEmailVerification(currentUser);
}

export async function reloadCurrentAuthUser(): Promise<AuthUserSummary | null> {
  const auth = getFirebaseAuth();
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  await reload(currentUser);
  return mapFirebaseUser(auth.currentUser);
}

/**
 * Changes the signed-in user's password after mandatory credential re-authentication.
 */
export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const auth = getFirebaseAuth();
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new Error('No active email/password session found. Please sign in again.');
  }
  if (!currentPassword) {
    throw new Error('Please enter your current password.');
  }
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    throw new Error(strengthError);
  }
  if (currentPassword === newPassword) {
    throw new Error('Your new password must be different from your current password.');
  }

  const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
  await reauthenticateWithCredential(currentUser, credential);
  await updatePassword(currentUser, newPassword);
}

export function subscribeToAuthChanges(
  onUserChange: (user: AuthUserSummary | null) => void
): () => void {
  const auth = getFirebaseAuth();
  return onAuthStateChanged(auth, (fbUser) => {
    onUserChange(mapFirebaseUser(fbUser));
  });
}
