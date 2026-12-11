import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PERSONAS, Persona } from '../data/vetanosSeed';
import { testFirestoreConnection } from '../lib/firebase';
import {
  AuthUserSummary,
  formatAuthError,
  signInWithGoogle,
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

  /**
   * Immediately binds the coordinator to a new identity (or null on sign-out)
   * and invalidates every prior in-flight request.
   */
  setActiveUser(uid: string | null): number {
    this.activeUid = uid;
    this.requestCounter += 1;
    return this.requestCounter;
  }

  /**
   * Starts a new request token for the specified UID, invalidating earlier requests.
   */
  beginRequest(uid: string): { requestId: number; uid: string } {
    this.activeUid = uid;
    this.requestCounter += 1;
    return { requestId: this.requestCounter, uid };
  }

  /**
   * Returns true ONLY if the response belongs to the latest non-disposed request
   * for the currently active Firebase UID.
   */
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
 * - Demo Preview is strictly explicit and never overrides an authenticated Firebase user.
 * - Normal mode requires Firebase Auth AND a validated ACTIVE Firestore profile whose
 *   UID matches `firebaseUser.uid` and whose normalized email matches `firebaseUser.email`
 *   whenever an authenticated email is present.
 */
export function resolveWorkspaceAccess(params: {
  demoPreviewEnabled: boolean;
  authReady: boolean;
  firebaseUser: AuthUserSummary | null;
  profileResult: ProfileResolutionResult | null;
  authError: string | null;
}): AccessDecision {
  const { demoPreviewEnabled, authReady, firebaseUser, profileResult, authError } = params;

  // Demo Preview mode is strictly isolated from Firebase Auth and Firestore.
  // If a real Firebase user is signed in, live identity always takes precedence.
  if (demoPreviewEnabled && !firebaseUser) {
    return {
      canEnterWorkspace: true,
      mode: 'demo_preview',
      liveStatus: authReady ? 'unauthenticated' : 'loading',
      denialTitle: null,
      denialMessage: null,
    };
  }

  if (!authReady) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'loading',
      denialTitle: null,
      denialMessage: null,
    };
  }

  if (authError && !firebaseUser) {
    return {
      canEnterWorkspace: false,
      mode: 'live',
      liveStatus: 'auth_error',
      denialTitle: 'Authentication Error',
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
            'Your provisioned VetanOS profile email does not match your signed-in Google account email. Contact your HR administrator.',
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
  loginWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  enterDemoPreview: (personaId?: string) => string;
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
    // Immediately clear prior profile & error state before awaiting Firestore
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
      // Immediately clear previous profile & invalidate in-flight requests on any identity change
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
      void loadProfileForUser(user);
    });

    return () => {
      coordinator.dispose();
      unsubscribe();
    };
  }, [loadProfileForUser]);

  const loginWithGoogle = useCallback(async (): Promise<boolean> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const user = await signInWithGoogle();
      setDemoPreviewEnabled(false);
      setFirebaseUser(user);
      setAuthReady(true);
      await loadProfileForUser(user);
      return true;
    } catch (error) {
      setAuthError(formatAuthError(error));
      return false;
    } finally {
      setSigningIn(false);
    }
  }, [loadProfileForUser]);

  const logout = useCallback(async () => {
    // Invalidate all in-flight profile fetches immediately before signing out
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
    if (!firebaseUser) return;
    await loadProfileForUser(firebaseUser);
  }, [firebaseUser, loadProfileForUser]);

  const enterDemoPreview = useCallback(
    (personaId?: string): string => {
      // Demo Preview cannot be entered while signed into a real Firebase account
      if (firebaseUser) {
        return PERSONAS[0].id;
      }
      setAuthError(null);
      setDemoPreviewEnabled(true);
      const valid = PERSONAS.find((p) => p.id === personaId) ?? PERSONAS[0];
      return valid.id;
    },
    [firebaseUser]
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
      loginWithGoogle,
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
      firebaseUser,
      enterDemoPreview,
      exitDemoPreview,
      clearAuthError,
      loginWithGoogle,
      logout,
      profileResult,
      refreshProfile,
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
