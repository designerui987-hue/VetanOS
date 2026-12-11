import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import type { Persona } from '../data/vetanosSeed';
import {
  AuthorizationDecision,
  AuthorizationResourceContext,
  Permission,
  RbacModule,
  TrustedAuthPrincipal,
  authorizeAction,
  buildDemoRbacPrincipal,
  buildLiveRbacPrincipal,
  canAccessModule,
  getAccessibleModules,
  getPermissionsForRole,
} from '../rbac';

export interface UseRbacResult {
  principal: TrustedAuthPrincipal | null;
  isLiveSession: boolean;
  isDemoPreview: boolean;
  permissions: readonly Permission[];
  accessibleModules: RbacModule[];
  can: (permission: Permission, context?: AuthorizationResourceContext) => boolean;
  evaluate: (permission: Permission, context?: AuthorizationResourceContext) => AuthorizationDecision;
  canAccessModule: (moduleId: RbacModule) => boolean;
}

/**
 * React hook exposing centralized RBAC checks derived ONLY from:
 * - Verified Firebase Auth + Firestore `/users/{uid}` profile when in Live mode
 * - Explicitly isolated local Demo persona when in Demo Preview mode
 *
 * Demo Preview principals can never evaluate `environment: 'live'` checks as allowed.
 */
export function useRbac(demoPersona?: Persona | null): UseRbacResult {
  const auth = useAuth();
  const isLiveSession = auth.access.mode === 'live';
  const isDemoPreview = auth.access.mode === 'demo_preview';

  const principal = useMemo<TrustedAuthPrincipal | null>(() => {
    if (isLiveSession) {
      return buildLiveRbacPrincipal(auth.firebaseUser, auth.userProfile);
    }
    if (isDemoPreview) {
      return buildDemoRbacPrincipal(demoPersona ?? null);
    }
    return null;
  }, [auth.firebaseUser, auth.userProfile, demoPersona, isDemoPreview, isLiveSession]);

  const requiredEnvironment = isLiveSession ? 'live' : isDemoPreview ? 'demo_preview' : undefined;

  const permissions = useMemo<readonly Permission[]>(() => {
    if (!principal) return [];
    if (isLiveSession && (!principal.emailVerified || principal.status !== 'ACTIVE')) {
      return [];
    }
    return getPermissionsForRole(principal.role);
  }, [isLiveSession, principal]);

  const accessibleModules = useMemo<RbacModule[]>(
    () => getAccessibleModules(principal, requiredEnvironment),
    [principal, requiredEnvironment]
  );

  return useMemo<UseRbacResult>(
    () => ({
      principal,
      isLiveSession,
      isDemoPreview,
      permissions,
      accessibleModules,
      can: (permission, context) =>
        authorizeAction(principal, permission, {
          environment: requiredEnvironment,
          ...context,
        }).allowed,
      evaluate: (permission, context) =>
        authorizeAction(principal, permission, {
          environment: requiredEnvironment,
          ...context,
        }),
      canAccessModule: (moduleId) => canAccessModule(principal, moduleId, requiredEnvironment),
    }),
    [accessibleModules, isDemoPreview, isLiveSession, permissions, principal, requiredEnvironment]
  );
}
