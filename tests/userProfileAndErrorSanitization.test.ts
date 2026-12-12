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
  FirestoreCursorDisplayNameValue,
  UserProfilePageCursor,
  buildTenantUserProfilePage,
  normalizeUserProfilePageSize,
  validateUserProfilePageCursor,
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
            const cName = cursor.displayName ?? null;
            const nameCmp = String(d.data.displayName).localeCompare(String(cName));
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

  it('BUG-03 edge cases: continues past invalid-only pages, mixed malformed docs, and validates cursors', () => {
    const validTs = makeFirestoreTimestamp();
    const docs: Array<{ id: string; data: Record<string, unknown> }> = [
      // Page 1 (size 2): 2 invalid profiles (bad role & missing createdAt)
      {
        id: 'uid-bad-1',
        data: {
          uid: 'uid-bad-1',
          email: 'bad1@meridiancloud.in',
          displayName: 'Alpha Bad 1',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-b1',
          role: 'NOT_A_ROLE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-bad-2',
        data: {
          uid: 'uid-bad-2',
          email: 'bad2@meridiancloud.in',
          displayName: 'Alpha Bad 2',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-b2',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: 'not-a-timestamp',
          updatedAt: validTs,
        },
      },
      // Page 2 (size 2): 1 valid + 1 invalid
      {
        id: 'uid-good-1',
        data: {
          uid: 'uid-good-1',
          email: 'good1@meridiancloud.in',
          displayName: 'Beta Good 1',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-g1',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-bad-3',
        data: {
          uid: 'uid-bad-3',
          email: 'bad3@meridiancloud.in',
          displayName: 'Gamma Bad 3',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-b3',
          role: 'EMPLOYEE',
          status: 'BOGUS_STATUS',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      // Page 3 (size 2): 1 valid
      {
        id: 'uid-good-2',
        data: {
          uid: 'uid-good-2',
          email: 'good2@meridiancloud.in',
          displayName: 'Zeta Good 2',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-g2',
          role: 'MANAGER',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
    ];

    const queryPage = (cursor?: UserProfilePageCursor | null) => {
      const sorted = [...docs].sort((a, b) => {
        const nameCmp = String(a.data.displayName).localeCompare(String(b.data.displayName));
        return nameCmp !== 0 ? nameCmp : a.id.localeCompare(b.id);
      });
      const after = cursor
        ? sorted.filter((d) => {
            const cName = cursor.displayName ?? null;
            const nameCmp = String(d.data.displayName).localeCompare(String(cName));
            return nameCmp > 0 || (nameCmp === 0 && d.id.localeCompare(cursor.uid) > 0);
          })
        : sorted;
      return buildTenantUserProfilePage(after.slice(0, 3), 'meridian-cloud', 2);
    };

    // Page 1: 0 valid profiles, yet hasMore === true and nextCursor advances past uid-bad-2
    const p1 = queryPage(null);
    assert.equal(p1.profiles.length, 0);
    assert.equal(p1.hasMore, true);
    assert.deepEqual(p1.nextCursor, { displayName: 'Alpha Bad 2', uid: 'uid-bad-2' });

    // Page 2: 1 valid profile (uid-good-1), hasMore === true, nextCursor advances past uid-bad-3
    const p2 = queryPage(p1.nextCursor);
    assert.deepEqual(
      p2.profiles.map((p) => p.uid),
      ['uid-good-1']
    );
    assert.equal(p2.hasMore, true);
    assert.deepEqual(p2.nextCursor, { displayName: 'Gamma Bad 3', uid: 'uid-bad-3' });

    // Page 3: 1 valid profile (uid-good-2), hasMore === false, nextCursor === null
    const p3 = queryPage(p2.nextCursor);
    assert.deepEqual(
      p3.profiles.map((p) => p.uid),
      ['uid-good-2']
    );
    assert.equal(p3.hasMore, false);
    assert.equal(p3.nextCursor, null);

    // Cursor validation rejects malformed cursors and accepts lossless Firestore scalars
    assert.throws(() => validateUserProfilePageCursor('bad'), /Invalid user profile pagination cursor/);
    assert.throws(
      () => validateUserProfilePageCursor({ displayName: 'Alice', uid: '../bad' }),
      /Invalid user profile pagination cursor UID/
    );
    assert.throws(
      () => validateUserProfilePageCursor({ displayName: { nested: true }, uid: 'uid-1' }),
      /Invalid user profile pagination cursor displayName/
    );
    assert.throws(
      () => validateUserProfilePageCursor({ displayName: Number.NaN, uid: 'uid-1' }),
      /Invalid user profile pagination cursor displayName/
    );
    assert.deepEqual(
      validateUserProfilePageCursor({ displayName: 'Alice', uid: ' uid-1 ' }),
      { displayName: 'Alice', uid: 'uid-1' }
    );
    assert.deepEqual(validateUserProfilePageCursor({ displayName: null, uid: 'uid-1' }), {
      displayName: null,
      uid: 'uid-1',
    });
    assert.deepEqual(validateUserProfilePageCursor({ displayName: 42, uid: 'uid-1' }), {
      displayName: 42,
      uid: 'uid-1',
    });
    assert.deepEqual(validateUserProfilePageCursor({ displayName: true, uid: 'uid-1' }), {
      displayName: true,
      uid: 'uid-1',
    });
    const longCursorName = 'L'.repeat(700);
    assert.deepEqual(
      validateUserProfilePageCursor({ displayName: longCursorName, uid: 'uid-1' }),
      { displayName: longCursorName, uid: 'uid-1' }
    );
  });

  it('BUG-03 cursor correctness: preserves null, boolean, number, empty string, and >512-char displayName without truncation or loops', () => {
    const validTs = makeFirestoreTimestamp();
    const longName = 'M'.repeat(700);

    // Firestore type rank: null (0) < boolean (1) < number (2) < string (3)
    const firestoreTypeRank = (v: FirestoreCursorDisplayNameValue): number => {
      if (v === null) return 0;
      if (typeof v === 'boolean') return 1;
      if (typeof v === 'number') return 2;
      return 3;
    };

    const compareFirestoreScalar = (
      a: FirestoreCursorDisplayNameValue,
      b: FirestoreCursorDisplayNameValue
    ): number => {
      const ra = firestoreTypeRank(a);
      const rb = firestoreTypeRank(b);
      if (ra !== rb) return ra - rb;
      if (a === null && b === null) return 0;
      if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
      if (typeof a === 'number' && typeof b === 'number') return a - b;
      const sa = String(a);
      const sb = String(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    };

    const docs: Array<{ id: string; data: Record<string, unknown> }> = [
      {
        id: 'uid-null',
        data: {
          uid: 'uid-null',
          email: 'null@meridiancloud.in',
          displayName: null,
          tenantId: 'meridian-cloud',
          employeeId: 'emp-n',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-bool',
        data: {
          uid: 'uid-bool',
          email: 'bool@meridiancloud.in',
          displayName: true,
          tenantId: 'meridian-cloud',
          employeeId: 'emp-b',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-num',
        data: {
          uid: 'uid-num',
          email: 'num@meridiancloud.in',
          displayName: 42,
          tenantId: 'meridian-cloud',
          employeeId: 'emp-num',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-empty',
        data: {
          uid: 'uid-empty',
          email: 'empty@meridiancloud.in',
          displayName: '',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-e',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-valid-a',
        data: {
          uid: 'uid-valid-a',
          email: 'a@meridiancloud.in',
          displayName: 'Bala Krishnan',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-va',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-valid-b',
        data: {
          uid: 'uid-valid-b',
          email: 'b@meridiancloud.in',
          displayName: 'Bala Krishnan',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-vb',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-valid-c',
        data: {
          uid: 'uid-valid-c',
          email: 'c@meridiancloud.in',
          displayName: 'Cyrus Patel',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-vc',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-long',
        data: {
          uid: 'uid-long',
          email: 'long@meridiancloud.in',
          displayName: longName,
          tenantId: 'meridian-cloud',
          employeeId: 'emp-l',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
      {
        id: 'uid-valid-z',
        data: {
          uid: 'uid-valid-z',
          email: 'z@meridiancloud.in',
          displayName: 'Zoya Khan',
          tenantId: 'meridian-cloud',
          employeeId: 'emp-vz',
          role: 'MANAGER',
          status: 'ACTIVE',
          createdAt: validTs,
          updatedAt: validTs,
        },
      },
    ];

    const queryPage = (cursor?: UserProfilePageCursor | null) => {
      const sorted = [...docs].sort((a, b) => {
        const cmp = compareFirestoreScalar(
          a.data.displayName as FirestoreCursorDisplayNameValue,
          b.data.displayName as FirestoreCursorDisplayNameValue
        );
        return cmp !== 0 ? cmp : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      const after = cursor
        ? sorted.filter((d) => {
            const cmp = compareFirestoreScalar(
              d.data.displayName as FirestoreCursorDisplayNameValue,
              cursor.displayName ?? null
            );
            return cmp > 0 || (cmp === 0 && d.id > cursor.uid);
          })
        : sorted;
      return buildTenantUserProfilePage(after.slice(0, 3), 'meridian-cloud', 2);
    };

    const collectedValid: string[] = [];
    const seenCursors: UserProfilePageCursor[] = [];
    let cursor: UserProfilePageCursor | null = null;
    let guard = 0;

    do {
      guard++;
      assert.ok(guard <= 10, 'Pagination must terminate without infinite loops');
      const page = queryPage(cursor);
      for (const p of page.profiles) {
        assert.equal(collectedValid.includes(p.uid), false);
        collectedValid.push(p.uid);
      }
      if (page.nextCursor) {
        validateUserProfilePageCursor(page.nextCursor);
        seenCursors.push(page.nextCursor);
      }
      cursor = page.nextCursor;
    } while (cursor);

    assert.deepEqual(collectedValid, ['uid-valid-a', 'uid-valid-b', 'uid-valid-c', 'uid-valid-z']);
    // Non-string and >512-char cursors preserved verbatim without truncation or '' coercion
    assert.deepEqual(seenCursors[0], { displayName: true, uid: 'uid-bool' });
    assert.deepEqual(seenCursors[1], { displayName: '', uid: 'uid-empty' });
    assert.equal(seenCursors[2].displayName, 'Bala Krishnan');
    assert.equal(seenCursors[2].uid, 'uid-valid-b');
    assert.equal(seenCursors[3].displayName, longName);
    assert.equal((seenCursors[3].displayName as string).length, 700);
    assert.equal(seenCursors[3].uid, 'uid-long');
  });

  it('BUG-03 snapshot cursor: handles non-scalar Firestore Map/Timestamp values losslessly and validates snapshot UID consistency', () => {
    const validTs = makeFirestoreTimestamp();
    const mapDocData = {
      uid: 'uid-map-1',
      email: 'map@meridiancloud.in',
      displayName: { malformed: true },
      tenantId: 'meridian-cloud',
      employeeId: 'emp-map',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      createdAt: validTs,
      updatedAt: validTs,
    };
    const fakeSnapshot = {
      id: 'uid-map-1',
      exists: () => true,
      data: () => mapDocData,
      ref: {
        id: 'uid-map-1',
        path: 'users/uid-map-1',
        parent: { id: 'users' },
        firestore: { databaseId: 'ai-studio-hrms-caa2d45c-3d76-4071-9100-6e6c74b7a179' },
      },
    };

    // Rejects arbitrary objects lacking real Firestore DocumentReference metadata or wrong collection
    assert.throws(
      () =>
        validateUserProfilePageCursor({
          uid: 'uid-map-1',
          snapshot: { id: 'uid-map-1', exists: () => true, data: () => mapDocData },
        }),
      /Invalid user profile pagination cursor snapshot/
    );
    assert.throws(
      () =>
        validateUserProfilePageCursor({
          uid: 'uid-map-1',
          snapshot: {
            ...fakeSnapshot,
            ref: { ...fakeSnapshot.ref, path: 'employees/uid-map-1', parent: { id: 'employees' } },
          },
        }),
      /Invalid user profile pagination cursor snapshot/
    );
    // Rejects non-existent compat snapshot (exists: false) and accepts existing compat snapshot (exists: true)
    assert.throws(
      () =>
        validateUserProfilePageCursor({
          uid: 'uid-map-1',
          snapshot: { ...fakeSnapshot, exists: false },
        }),
      /Invalid user profile pagination cursor snapshot/
    );
    assert.equal(
      validateUserProfilePageCursor({
        uid: 'uid-map-1',
        snapshot: { ...fakeSnapshot, exists: true },
      }).uid,
      'uid-map-1'
    );

    // Without snapshot, non-scalar displayName fails loudly
    assert.throws(
      () =>
        buildTenantUserProfilePage(
          [
            { id: 'uid-map-1', data: mapDocData },
            { id: 'uid-next', data: { ...mapDocData, uid: 'uid-next', displayName: 'Zara' } },
          ],
          'meridian-cloud',
          1
        ),
      /non-scalar displayName/
    );

    // With DocumentSnapshot attached, non-scalar displayName succeeds losslessly
    const pageWithSnap = buildTenantUserProfilePage(
      [
        { id: 'uid-map-1', data: mapDocData, snapshot: fakeSnapshot },
        { id: 'uid-next', data: { ...mapDocData, uid: 'uid-next', displayName: 'Zara' } },
      ],
      'meridian-cloud',
      1
    );
    assert.equal(pageWithSnap.profiles.length, 0);
    assert.equal(pageWithSnap.hasMore, true);
    assert.equal(pageWithSnap.nextCursor?.uid, 'uid-map-1');
    assert.equal(pageWithSnap.nextCursor?.snapshot, fakeSnapshot);
    assert.equal(pageWithSnap.nextCursor?.displayName, undefined);

    // validateUserProfilePageCursor accepts matching snapshot and rejects UID mismatch
    const validated = validateUserProfilePageCursor(pageWithSnap.nextCursor);
    assert.equal(validated.snapshot, fakeSnapshot);
    assert.throws(
      () =>
        validateUserProfilePageCursor({
          uid: 'uid-other',
          snapshot: fakeSnapshot,
        }),
      /Invalid user profile pagination cursor snapshot/
    );
  });
});
