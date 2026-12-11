import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PERSONAS, Persona } from '../data/vetanosSeed';
import { testFirestoreConnection } from '../lib/firebase';
import {
  AuthUserSummary,
  PasswordResetResult,
  changeCurrentUserPassword,
  formatAuthError,
  reloadCurrentAuthUser,
  requestPasswordReset,
  sendVerificationEmailToCurrentUser,
  signInWithEmail,
  signOutUser,
  subscribeToAuthChanges,
} from '../services/authService';
import {
  ProfileResolutionResult,
  UserProfile,
  buildAuthenticatedPersona,
  fetchUserProfile,
  normalizeEmail,
} from '../services/userProfileService';

export type SessionMode = 'live' | 'demo_preview';

export type LiveAuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'email_unverified'
  | 'authenticated_active'
  | 'access_denied'
  | 'auth_error';

export interface AccessDecision {
  canEnterWorkspace: boolean;
  mode: SessionMode;
  liveStatus: LiveAuthStatus;
  denialTitle: string | null;
  denialMessage: string | null;
}

/**
 * Coordinates asynchronous profile fetches so stale responses from an earlier
 * Firebase session or superseded refresh can NEVER overwrite the current user's state.
 */
export class ProfileRequestCoordinator {
  private requestCounter = 0;
  private activeUid: string | null = null;
  private disposed = false;

  setActiveUser(uid: string | null): number {
    this.activeUid = uid;
    this.requestCounter += 1;
    return this.requestCounter;
  }

  beginRequest(uid: string): { requestId: number; uid: string } {
    this.activeUid = uid;
    this.requestCounter += 1;
    return { requestId: this.requestCounter, uid };
  }

  isCurrent(token: { requestId: number; uid: string }): boolean {
    return !this.disposed && token.requestId === this.requestCounter && token.uid === this.activeUid;
  }

  dispose(): void {
    this.disposed = true;
    this.activeUid = null;
    this.requestCounter += 1;
  }
}

/**
 * Pure access-gate resolver used by both AuthContext and automated regression tests.
 * Guarantees:
 * - Demo Preview is blocked until Firebase auth restoration finishes (`authReady === true`)
 *   and confirms there is NO signed-in Firebase user (`firebaseUser === null`).
 * - Normal mode requires Firebase Auth, verified email (`emailVerified === true`),
 *   AND a validated ACTIVE Firestore profile whose UID matches `firebaseUser.uid`
 *   and whose normalized email matches `firebaseUser.email`.
 */
export function resolveWorkspaceAccess(params: {
  demoPreviewEnabled: boolean;
  authReady: boolean;
  firebaseUser: AuthUserSummary | null;
  profileResult: ProfileResolutionResult | null;
  authError: string | null;
}): AccessDecision {
  const { demoPreviewEnabled, authReady, firebaseUser, profileResult, authError } = params;

  // CRITICAL: Never enter Demo Preview or workspace before Firebase Auth restoration completes.
  if (!authReady) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'loading',
      denialTitle: null,
      denialMessage: null,
    };
  }

  // Demo Preview mode is strictly isolated from Firebase Auth and Firestore,
  // and is ONLY permitted once authReady === true confirms no signed-in Firebase user.
  if (demoPreviewEnabled && !firebaseUser) {
    return {
      canEnterWorkspace: true,
      mode: 'demo_preview',
      liveStatus: 'unauthenticated',
      denialTitle: null,
      denialMessage: null,
    };
  }

  if (authError && !firebaseUser) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'auth_error',
      denialTitle: 'Sign-In Error',
      denialMessage: authError,
    };
  }

  if (!firebaseUser) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'unauthenticated',
      denialTitle: null,
      denialMessage: null,
    };
  }

  // Email verification safeguard: block workspace entry until email is verified.
  if (!firebaseUser.emailVerified) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'email_unverified',
      denialTitle: 'Email Verification Required',
      denialMessage:
        'Please verify your company email address before accessing your VetanOS workspace. Check your inbox or request a new verification link below.',
    };
  }

  if (authError) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'auth_error',
      denialTitle: 'Profile Verification Error',
      denialMessage: authError,
    };
  }

  if (!profileResult) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'loading',
      denialTitle: null,
      denialMessage: null,
    };
  }

  if (profileResult.status === 'ACTIVE' && profileResult.profile) {
    // Defense-in-depth: never allow a mismatched or stale user profile to grant access.
    if (profileResult.profile.uid !== firebaseUser.uid) {
      return {
        canEnterWorkspace: false,
        mode: 'live',
        liveStatus: 'access_denied',
        denialTitle: 'Identity Verification Mismatch',
        denialMessage:
          'The loaded VetanOS profile UID does not match your signed-in Firebase identity. Sign out and sign in again.',
      };
    }

    // Where an authenticated email is available, enforce normalized email equality.
    if (firebaseUser.email && firebaseUser.email.trim().length > 0) {
      if (normalizeEmail(profileResult.profile.email) !== normalizeEmail(firebaseUser.email)) {
        return {
          canEnterWorkspace: false,
          mode: 'live',
          liveStatus: 'access_denied',
          denialTitle: 'Identity Email Mismatch',
          denialMessage:
            'Your provisioned VetanOS profile email does not match your signed-in company email address. Contact your HR administrator.',
        };
      }
    }

    return {
      canEnterWorkspace: true,
      mode: 'live',
      liveStatus: 'authenticated_active',
      denialTitle: null,
      denialMessage: null,
    };
  }

  return {
    canEnterWorkspace: false,
    mode: 'live',
    liveStatus: 'access_denied',
    denialTitle: profileResult.title,
    denialMessage: profileResult.message,
  };
}

export interface AuthContextValue {
  authReady: boolean;
  signingIn: boolean;
  firebaseUser: AuthUserSummary | null;
  userProfile: UserProfile | null;
  authenticatedPersona: Persona | null;
  profileResult: ProfileResolutionResult | null;
  authError: string | null;
  demoPreviewEnabled: boolean;
  access: AccessDecision;
  loginWithEmailPassword: (email: string, password: string) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<PasswordResetResult>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  enterDemoPreview: (personaId?: string) => string | null;
  exitDemoPreview: () => void;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<AuthUserSummary | null>(null);
  const [profileResult, setProfileResult] = useState<ProfileResolutionResult | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [demoPreviewEnabled, setDemoPreviewEnabled] = useState(false);

  const coordinatorRef = useRef<ProfileRequestCoordinator>(new ProfileRequestCoordinator());

  // Startup Firestore connectivity check (once per browser session)
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const loadProfileForUser = useCallback(async (user: AuthUserSummary) => {
    const token = coordinatorRef.current.beginRequest(user.uid);
    setProfileResult(null);
    setAuthError(null);
    try {
      const result = await fetchUserProfile(user.uid, user.email);
      if (!coordinatorRef.current.isCurrent(token)) {
        return;
      }
      setProfileResult(result);
    } catch (err) {
      if (!coordinatorRef.current.isCurrent(token)) {
        return;
      }
      const msg =
        err instanceof Error && err.message.includes('Missing or insufficient permissions')
          ? 'Unable to verify your VetanOS account profile due to Firestore security rules. Please contact your administrator.'
          : 'Unable to load your VetanOS user profile from Firestore. Please check your connection and retry.';
      setAuthError(msg);
      setProfileResult(null);
    }
  }, []);

  // Restore authenticated Firebase session automatically across page refreshes
  useEffect(() => {
    const coordinator = new ProfileRequestCoordinator();
    coordinatorRef.current = coordinator;

    const unsubscribe = subscribeToAuthChanges((user) => {
      coordinator.setActiveUser(user?.uid ?? null);
      setProfileResult(null);
      setAuthError(null);
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        return;
      }

      // Real Firebase authentication always exits Demo Preview so local demo state never overrides identity
      setDemoPreviewEnabled(false);

      // Only fetch Firestore profile once email is verified (or let unverified gate display first)
      if (user.emailVerified) {
        void loadProfileForUser(user);
      }
    });

    return () => {
      coordinator.dispose();
      unsubscribe();
    };
  }, [loadProfileForUser]);

  const loginWithEmailPassword = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const user = await signInWithEmail(email, password);
        setDemoPreviewEnabled(false);
        setFirebaseUser(user);
        setAuthReady(true);
        if (user.emailVerified) {
          await loadProfileForUser(user);
        } else {
          coordinatorRef.current.setActiveUser(user.uid);
          setProfileResult(null);
        }
        return true;
      } catch (error) {
        setAuthError(formatAuthError(error));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    [loadProfileForUser]
  );

  const sendPasswordReset = useCallback(async (email: string): Promise<PasswordResetResult> => {
    return requestPasswordReset(email);
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    await sendVerificationEmailToCurrentUser();
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    const refreshed = await reloadCurrentAuthUser();
    if (!refreshed) return false;
    setFirebaseUser(refreshed);
    if (refreshed.emailVerified) {
      await loadProfileForUser(refreshed);
      return true;
    }
    return false;
  }, [loadProfileForUser]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await changeCurrentUserPassword(currentPassword, newPassword);
  }, []);

  const logout = useCallback(async () => {
    coordinatorRef.current.setActiveUser(null);
    setAuthError(null);
    setDemoPreviewEnabled(false);
    setProfileResult(null);
    if (firebaseUser) {
      await signOutUser();
    }
    setFirebaseUser(null);
  }, [firebaseUser]);

  const refreshProfile = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    await loadProfileForUser(firebaseUser);
  }, [firebaseUser, loadProfileForUser]);

  const enterDemoPreview = useCallback(
    (personaId?: string): string | null => {
      // Strictly block Demo Preview until Firebase Auth restoration completes and confirms no user
      if (!authReady || firebaseUser) {
        return null;
      }
      setAuthError(null);
      setDemoPreviewEnabled(true);
      const valid = PERSONAS.find((p) => p.id === personaId) ?? PERSONAS[0];
      return valid.id;
    },
    [authReady, firebaseUser]
  );

  const exitDemoPreview = useCallback(() => {
    setDemoPreviewEnabled(false);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const access = useMemo(
    () =>
      resolveWorkspaceAccess({
        demoPreviewEnabled,
        authReady,
        firebaseUser,
        profileResult,
        authError,
      }),
    [authError, authReady, demoPreviewEnabled, firebaseUser, profileResult]
  );

  const userProfile =
    access.liveStatus === 'authenticated_active' && profileResult?.profile
      ? profileResult.profile
      : null;

  const authenticatedPersona = useMemo(
    () => (userProfile ? buildAuthenticatedPersona(userProfile) : null),
    [userProfile]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      authReady,
      signingIn,
      firebaseUser,
      userProfile,
      authenticatedPersona,
      profileResult,
      authError,
      demoPreviewEnabled: access.mode === 'demo_preview',
      access,
      loginWithEmailPassword,
      sendPasswordReset,
      resendVerificationEmail,
      refreshVerificationStatus,
      changePassword,
      logout,
      refreshProfile,
      enterDemoPreview,
      exitDemoPreview,
      clearAuthError,
    }),
    [
      access,
      authError,
      authReady,
      authenticatedPersona,
      changePassword,
      clearAuthError,
      enterDemoPreview,
      exitDemoPreview,
      firebaseUser,
      loginWithEmailPassword,
      logout,
      profileResult,
      refreshProfile,
      refreshVerificationStatus,
      resendVerificationEmail,
      sendPasswordReset,
      signingIn,
      userProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
