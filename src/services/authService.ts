import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { getFirebaseAuth, googleAuthProvider } from '../lib/firebase';

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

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

export function formatAuthError(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completion. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup is already open. Please complete or close it first.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Please check your connection.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication settings. Add it under Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In provider is not enabled in Firebase Authentication. Enable it in the Firebase Console.';
    default:
      return error instanceof Error
        ? error.message
        : 'Unable to complete sign-in. Please try again.';
  }
}

export async function signInWithGoogle(): Promise<AuthUserSummary> {
  const auth = getFirebaseAuth();
  const credential = await signInWithPopup(auth, googleAuthProvider);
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

export function subscribeToAuthChanges(
  onUserChange: (user: AuthUserSummary | null) => void
): () => void {
  const auth = getFirebaseAuth();
  return onAuthStateChanged(auth, (fbUser) => {
    onUserChange(mapFirebaseUser(fbUser));
  });
}
