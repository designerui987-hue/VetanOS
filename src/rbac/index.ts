import type { User } from 'firebase/auth';
import type { Persona } from '../data/vetanosSeed';
import type { UserProfile } from '../services/userProfileService';
import type { TrustedAuthPrincipal } from '../../functions/src/rbac';

/**
 * Frontend RBAC barrel — re-exports the single canonical RBAC foundation from
 * `functions/src/rbac` (pure TypeScript, zero Node/Admin SDK imports) so frontend UI,
 * domain logic, tests, and Firebase Cloud Functions evaluate identical permission rules.
 */
export * from '../../functions/src/rbac';

/**
 * Constructs a `live` TrustedAuthPrincipal strictly from verified Firebase Auth +
 * Firestore `/users/{uid}` profile. Returns null if either is absent.
 */
export function buildLiveRbacPrincipal(
  firebaseUser: Pick<User, 'uid' | 'email' | 'emailVerified'> | null | undefined,
  userProfile: UserProfile | null | undefined
): TrustedAuthPrincipal | null {
  if (!firebaseUser || !userProfile) {
    return null;
  }
  const authUid = firebaseUser.uid.trim();
  const profileUid = userProfile.uid.trim();
  if (!authUid || authUid !== profileUid) {
    return null;
  }
  const authEmail = (firebaseUser.email ?? '').trim().toLowerCase();
  const profileEmail = userProfile.email.trim().toLowerCase();
  if (!authEmail || authEmail !== profileEmail) {
    return null;
  }

  return {
    uid: profileUid,
    email: profileEmail,
    emailVerified: firebaseUser.emailVerified === true,
    tenantId: userProfile.tenantId,
    employeeId: userProfile.employeeId,
    role: userProfile.role,
    status: userProfile.status,
    sessionMode: 'live',
  };
}

/**
 * Constructs an isolated `demo_preview` principal strictly for offline Demo Preview UI.
 * Tagged with `sessionMode: 'demo_preview'` so it can NEVER authorize `live` resources.
 */
export function buildDemoRbacPrincipal(persona: Persona | null | undefined): TrustedAuthPrincipal | null {
  if (!persona) return null;
  return {
    uid: `demo-${persona.id}`,
    email: persona.email.trim().toLowerCase(),
    emailVerified: true,
    tenantId: persona.tenantId,
    employeeId: persona.employeeId,
    role: persona.role,
    status: 'ACTIVE',
    sessionMode: 'demo_preview',
  };
}
