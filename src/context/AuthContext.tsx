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
import {
  callCompleteEmployeeActivation,
  formatInvitationError,
} from '../services/invitationService';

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

export interface SessionRevalidationOutcome {
  ok: boolean;
  user: AuthUserSummary | null;
  profileResult: ProfileResolutionResult | null;
  authError: string | null;
  requiresSignOut: boolean;
}

const PASSIVE_REVALIDATION_COOLDOWN_MS = 15_000;

/**
 * Coordinates asynchronous profile fetches and session revalidations so stale responses
 * from an earlier Firebase session or superseded refresh can NEVER overwrite the current user's state.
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
 * Pure, fail-closed session revalidation helper used both on session restoration /
 * tab-return / pre-privileged actions and in automated regression tests.
 * - Reloads Firebase Auth identity (detecting server-side account disable/revocation).
 * - Re-fetches and validates the Firestore /users/{uid} profile.
 * - Always fails closed if Auth reload or Firestore profile verification fails.
 */
export async function runSessionRevalidation(params: {
  currentUser: AuthUserSummary | null;
  reloadAuthUser: () => Promise<AuthUserSummary | null>;
  fetchProfile: (uid: string, email?: string | null) => Promise<ProfileResolutionResult>;
  completeActivation?: () => Promise<boolean>;
}): Promise<SessionRevalidationOutcome> {
  const { currentUser, reloadAuthUser, fetchProfile, completeActivation } = params;
  if (!currentUser) {
    return {
      ok: false,
      user: null,
      profileResult: null,
      authError: null,
      requiresSignOut: false,
    };
  }

  let refreshedUser: AuthUserSummary | null;
  try {
    refreshedUser = await reloadAuthUser();
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (
      code === 'auth/user-disabled' ||
      code === 'auth/user-token-expired' ||
      code === 'auth/user-not-found'
    ) {
      return {
        ok: false,
        user: null,
        profileResult: null,
        authError:
          'Your VetanOS account has been disabled or your session was revoked. Please contact your HR administrator.',
        requiresSignOut: true,
      };
    }

    // Fail closed when Auth reload cannot verify account state
    return {
      ok: false,
      user: currentUser,
      profileResult: null,
      authError:
        'Unable to verify your active Firebase Authentication session. Please check your connection and retry.',
      requiresSignOut: false,
    };
  }

  if (!refreshedUser || refreshedUser.uid !== currentUser.uid) {
    return {
      ok: false,
      user: refreshedUser,
      profileResult: null,
      authError: 'Your authentication session is no longer active. Please sign in again.',
      requiresSignOut: false,
    };
  }

  if (!refreshedUser.emailVerified) {
    return {
      ok: false,
      user: refreshedUser,
      profileResult: null,
      authError: null,
      requiresSignOut: false,
    };
  }

  let profileResult: ProfileResolutionResult;
  try {
    profileResult = await fetchProfile(refreshedUser.uid, refreshedUser.email);
  } catch (err: unknown) {
    // Fail closed when profile status cannot be verified
    const msg =
      err instanceof Error && err.message.includes('Missing or insufficient permissions')
        ? 'Unable to verify your VetanOS account profile due to Firestore security rules. Please contact your administrator.'
        : 'Unable to verify your VetanOS account status from Firestore. Please check your connection and retry.';
    return {
      ok: false,
      user: refreshedUser,
      profileResult: null,
      authError: msg,
      requiresSignOut: false,
    };
  }

  if (profileResult.status === 'INACTIVE_ACCOUNT' && completeActivation) {
    try {
      const activated = await completeActivation();
      if (activated) {
        profileResult = await fetchProfile(refreshedUser.uid, refreshedUser.email);
      }
    } catch (err: unknown) {
      return {
        ok: false,
        user: refreshedUser,
        profileResult: null,
        authError: formatInvitationError(err, 'account activation'),
        requiresSignOut: false,
      };
    }
  }

  const isActiveAndConsistent =
    profileResult.status === 'ACTIVE' &&
    profileResult.profile !== null &&
    profileResult.profile.uid === refreshedUser.uid &&
    (!refreshedUser.email ||
      refreshedUser.email.trim().length === 0 ||
      normalizeEmail(profileResult.profile.email) === normalizeEmail(refreshedUser.email));

  return {
    ok: isActiveAndConsistent,
    user: refreshedUser,
    profileResult,
    authError: null,
    requiresSignOut: false,
  };
}

/**
 * Pure access-gate resolver used by both AuthContext and automated regression tests.
 * Guarantees:
 * - Demo Preview is blocked until Firebase auth restoration finishes (`authReady === true`)
 *   and confirms there is NO signed-in Firebase user (`firebaseUser === null`).
 * - Normal mode requires Firebase Auth, verified email (`emailVerified === true`),
 *   AND a validated ACTIVE Firestore profile whose UID matches `firebaseUser.uid`
 *   and whose normalized email matches `firebaseUser.email`.
 * - Fails closed whenever `authError` is present or `profileResult` is missing/non-ACTIVE.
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
  revalidateSession: () => Promise<boolean>;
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
  const lastPassiveRevalidationRef = useRef<number>(0);

  // Startup Firestore connectivity check (once per browser session)
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const loadProfileForUser = useCallback(async (user: AuthUserSummary): Promise<boolean> => {
    const token = coordinatorRef.current.beginRequest(user.uid);
    setProfileResult(null);
    setAuthError(null);
    try {
      let result = await fetchUserProfile(user.uid, user.email);
      if (!coordinatorRef.current.isCurrent(token)) {
        return false;
      }
      if (result.status === 'INACTIVE_ACCOUNT') {
        const activation = await callCompleteEmployeeActivation();
        if (!coordinatorRef.current.isCurrent(token)) {
          return false;
        }
        if (activation.activated) {
          result = await fetchUserProfile(user.uid, user.email);
          if (!coordinatorRef.current.isCurrent(token)) {
            return false;
          }
        }
      }
      setProfileResult(result);
      return result.status === 'ACTIVE' && result.profile !== null;
    } catch (err) {
      if (!coordinatorRef.current.isCurrent(token)) {
        return false;
      }
      const msg =
        err instanceof Error && err.message.includes('Missing or insufficient permissions')
          ? 'Unable to verify your VetanOS account profile due to Firestore security rules. Please contact your administrator.'
          : 'Unable to load your VetanOS user profile from Firestore. Please check your connection and retry.';
      setAuthError(msg);
      setProfileResult(null);
      return false;
    }
  }, []);

  const revalidateForUser = useCallback(
    async (user: AuthUserSummary, options: { silent?: boolean } = {}): Promise<boolean> => {
      const token = coordinatorRef.current.beginRequest(user.uid);
      if (!options.silent) {
        setAuthError(null);
      }

      const outcome = await runSessionRevalidation({
        currentUser: user,
        reloadAuthUser: reloadCurrentAuthUser,
        fetchProfile: fetchUserProfile,
        completeActivation: async () => {
          const res = await callCompleteEmployeeActivation();
          return res.activated;
        },
      });

      if (!coordinatorRef.current.isCurrent(token)) {
        return false;
      }

      if (outcome.requiresSignOut) {
        coordinatorRef.current.setActiveUser(null);
        setDemoPreviewEnabled(false);
        setProfileResult(null);
        setFirebaseUser(null);
        setAuthError(outcome.authError);
        try {
          await signOutUser();
        } catch {
          // Best-effort sign out after server-side disable/revocation
        }
        return false;
      }

      setFirebaseUser(outcome.user);
      setProfileResult(outcome.profileResult);
      setAuthError(outcome.authError);
      return outcome.ok;
    },
    []
  );

  // Restore authenticated Firebase session automatically across page refreshes
  // and revalidate both Firebase Auth state and Firestore profile status.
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
      lastPassiveRevalidationRef.current = Date.now();

      // Always revalidate restored sessions against Firebase Auth + Firestore (fails closed if disabled/inactive)
      void revalidateForUser(user);
    });

    return () => {
      coordinator.dispose();
      unsubscribe();
    };
  }, [revalidateForUser]);

  // Passive session revalidation when returning to an open tab (throttled for Firestore quota efficiency)
  useEffect(() => {
    if (!authReady || !firebaseUser || demoPreviewEnabled) {
      return;
    }

    const triggerPassiveRevalidation = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastPassiveRevalidationRef.current < PASSIVE_REVALIDATION_COOLDOWN_MS) {
        return;
      }
      lastPassiveRevalidationRef.current = now;
      void revalidateForUser(firebaseUser, { silent: true });
    };

    document.addEventListener('visibilitychange', triggerPassiveRevalidation);
    window.addEventListener('focus', triggerPassiveRevalidation);
    return () => {
      document.removeEventListener('visibilitychange', triggerPassiveRevalidation);
      window.removeEventListener('focus', triggerPassiveRevalidation);
    };
  }, [authReady, demoPreviewEnabled, firebaseUser, revalidateForUser]);

  const loginWithEmailPassword = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const user = await signInWithEmail(email, password);
        setDemoPreviewEnabled(false);
        setFirebaseUser(user);
        setAuthReady(true);
        lastPassiveRevalidationRef.current = Date.now();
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

  const revalidateSession = useCallback(async (): Promise<boolean> => {
    if (!firebaseUser) return false;
    lastPassiveRevalidationRef.current = Date.now();
    return revalidateForUser(firebaseUser);
  }, [firebaseUser, revalidateForUser]);

  const refreshProfile = useCallback(async () => {
    if (!firebaseUser) return;
    await revalidateSession();
  }, [firebaseUser, revalidateSession]);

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
      revalidateSession,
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
      revalidateSession,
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
