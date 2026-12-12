import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  OperationType,
  handleFirestoreError,
  sanitizeFirestoreError,
} from '../src/lib/firebase';
import { TrustedAuthPrincipal } from '../src/rbac';
import { loadLiveTenantProfilesForPrincipal } from '../src/services/peopleDashboardService';
import {
  UserProfilePageCursor,
  buildTenantUserProfilePage,
  normalizeUserProfilePageSize,
} from '../src/services/userProfileService';

function makeFirestoreTimestamp(iso = '2026-12-12T08:00:00.000Z') {
  const d = new Date(iso);
  return {
    seconds: Math.floor(d.getTime() / 1000),
    nanoseconds: 0,
    toDate: () => d,
  };
}

describe('VetanOS TASK 05.1.2 — BUG-01 & BUG-03 Regression Suite', () => {
  it('BUG-01: sanitizes Firestore errors and never logs or throws email, UID, provider info, or raw paths', () => {
    const sensitiveEmail = 'confidential.employee@meridiancloud.in';
    const sensitiveUid = 'uid-secret-998877';
    const sensitivePath = `users/${sensitiveUid}`;
    const rawFirebaseErr = Object.assign(
      new Error(`Missing permissions for ${sensitiveEmail} (${sensitiveUid}) at ${sensitivePath}`),
      { code: 'firestore/permission-denied' }
    );

    const sanitized = sanitizeFirestoreError(rawFirebaseErr, OperationType.GET);
    assert.equal(sanitized.operationType, OperationType.GET);
    assert.equal(sanitized.code, 'permission-denied');
    assert.equal(sanitized.category, 'permission');
    assert.equal(sanitized.message.includes(sensitiveEmail), false);
    assert.equal(sanitized.message.includes(sensitiveUid), false);

    const loggedCalls: string[] = [];
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      loggedCalls.push(args.map((a) => String(a)).join(' '));
    };

    try {
      assert.throws(
        () => handleFirestoreError(rawFirebaseErr, OperationType.GET, sensitivePath),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.equal(err.message, sanitized.message);
          assert.equal(err.message.includes(sensitiveEmail), false);
          assert.equal(err.message.includes(sensitiveUid), false);
          assert.equal(err.message.includes(sensitivePath), false);
          assert.equal(err.message.includes('authInfo'), false);
          assert.equal(err.message.includes('providerInfo'), false);
          return true;
        }
      );
    } finally {
      console.error = originalConsoleError;
    }

    assert.equal(loggedCalls.length, 1);
    const logged = loggedCalls[0];
    assert.equal(logged.includes('permission-denied'), true);
    assert.equal(logged.includes(sensitiveEmail), false);
    assert.equal(logged.includes(sensitiveUid), false);
    assert.equal(logged.includes(sensitivePath), false);
    assert.equal(logged.includes('authInfo'), false);
    assert.equal(logged.includes('providerInfo'), false);
  });

  it('BUG-03: paginates > 100 tenant user profiles alphabetically with no duplicates, strict tenant isolation, and clean end-of-results', async () => {
    const totalMeridian = 125;
    const allDocs: Array<{ id: string; data: Record<string, unknown> }> = [];

    for (let i = 0; i < totalMeridian; i++) {
      const uid = `uid-m-${String(i).padStart(3, '0')}`;
      // Include duplicate displayNames every 10th record to verify uid tie-breaking
      const displayName =
        i % 10 === 0
          ? `Employee Group ${String(Math.floor(i / 10)).padStart(2, '0')}`
          : `Employee ${String(i).padStart(3, '0')}`;
      allDocs.push({
        id: uid,
        data: {
          uid,
          email: `emp${i}@meridiancloud.in`,
          displayName,
          tenantId: 'meridian-cloud',
          employeeId: `emp-${String(i).padStart(3, '0')}`,
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: makeFirestoreTimestamp(),
          updatedAt: makeFirestoreTimestamp(),
        },
      });
    }

    // Add cross-tenant profiles that must never leak into meridian-cloud results
    for (let j = 0; j < 5; j++) {
      const uid = `uid-a-${j}`;
      allDocs.push({
        id: uid,
        data: {
          uid,
          email: `emp${j}@apexfintech.in`,
          displayName: `Apex Employee ${j}`,
          tenantId: 'apex-fintech',
          employeeId: `apex-${j}`,
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: makeFirestoreTimestamp(),
          updatedAt: makeFirestoreTimestamp(),
        },
      });
    }

    const simulateFirestoreQuery = (
      tenantId: string,
      rawPageSize: number,
      cursor?: UserProfilePageCursor | null
    ) => {
      const pageSize = normalizeUserProfilePageSize(rawPageSize);
      const filteredSorted = allDocs
        .filter((d) => d.data.tenantId === tenantId)
        .sort((a, b) => {
          const nameCmp = String(a.data.displayName).localeCompare(String(b.data.displayName));
          return nameCmp !== 0 ? nameCmp : a.id.localeCompare(b.id);
        });

      const afterCursor = cursor
        ? filteredSorted.filter((d) => {
            const nameCmp = String(d.data.displayName).localeCompare(cursor.displayName);
            return nameCmp > 0 || (nameCmp === 0 && d.id.localeCompare(cursor.uid) > 0);
          })
        : filteredSorted;

      return buildTenantUserProfilePage(afterCursor.slice(0, pageSize + 1), tenantId, pageSize);
    };

    const collectedUids = new Set<string>();
    const collectedNames: string[] = [];
    let cursor: UserProfilePageCursor | null = null;
    let pageCount = 0;
    let lastHasMore = true;

    do {
      const page = simulateFirestoreQuery('meridian-cloud', 30, cursor);
      pageCount++;
      for (const p of page.profiles) {
        assert.equal(p.tenantId, 'meridian-cloud');
        assert.equal(collectedUids.has(p.uid), false);
        collectedUids.add(p.uid);
        collectedNames.push(p.displayName);
      }
      cursor = page.nextCursor;
      lastHasMore = page.hasMore;
    } while (cursor);

    assert.equal(pageCount, 5);
    assert.equal(collectedUids.size, totalMeridian);
    assert.equal(lastHasMore, false);

    // Verify alphabetical displayName order across all 125 records
    const sortedExpected = [...collectedNames].sort((a, b) => a.localeCompare(b));
    assert.deepEqual(collectedNames, sortedExpected);

    // Empty final page / cursor past end
    const emptyTail = simulateFirestoreQuery('meridian-cloud', 30, {
      displayName: 'ZZZZZ',
      uid: 'zzzzz',
    });
    assert.equal(emptyTail.profiles.length, 0);
    assert.equal(emptyTail.nextCursor, null);
    assert.equal(emptyTail.hasMore, false);

    // loadLiveTenantProfilesForPrincipal propagates nextCursor & hasMore cleanly
    const hrPrincipal: TrustedAuthPrincipal = {
      uid: 'uid-hr-1',
      email: 'hr@meridiancloud.in',
      emailVerified: true,
      tenantId: 'meridian-cloud',
      employeeId: 'emp-hr',
      role: 'HR_ADMIN',
      status: 'ACTIVE',
      sessionMode: 'live',
    };
    const loadedPage1 = await loadLiveTenantProfilesForPrincipal(
      hrPrincipal,
      async (tenantId, opts) => simulateFirestoreQuery(tenantId, opts?.pageSize ?? 30, opts?.cursor),
      { pageSize: 30 }
    );
    assert.equal(loadedPage1.status, 'loaded');
    assert.equal(loadedPage1.profiles.length, 30);
    assert.equal(loadedPage1.hasMore, true);
    assert.ok(loadedPage1.nextCursor);
  });
});
