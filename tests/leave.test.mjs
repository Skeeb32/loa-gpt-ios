import { withTimeout } from '../src/lib/network.ts';
import { createAuthStorage } from '../src/lib/auth-storage.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { allRows, approvedDays, createSubmission, directoryTotals, draftIssue, localDay, receipt } from '../src/lib/leave.ts';

const draft = {
  p_leave_type: 'Vacation', p_start_date: '2026-03-07', p_end_date: '2026-03-09',
  p_day_part: 'FULL_DAY', p_other_details: null, p_notes: null,
};

test('edits use a fresh key, retries use the same key, overlapping submissions are ignored', () => {
  let seq = 0;
  const submissions = createSubmission(() => String(++seq));
  assert.equal(submissions.start(draft).p_idempotency_key, '1');
  assert.equal(submissions.start(draft), undefined);
  submissions.finish(false);
  assert.equal(submissions.start({ ...draft }).p_idempotency_key, '1');
  submissions.finish(false);
  assert.equal(submissions.start({ ...draft, p_notes: 'Updated' }).p_idempotency_key, '2');
  submissions.finish(true);
  assert.equal(submissions.start(draft).p_idempotency_key, '3');
});

test('a replay shows the status actually returned by the server', () => {
  assert.match(receipt('SUBMITTED'), /will review/);
  assert.match(receipt('DECLINED'), /declined/);
  assert.match(receipt('APPROVED'), /approved/);
  assert.match(receipt('CANCELLED'), /cancelled/);
  assert.equal(receipt('INVALID'), '');
});

test('validation enforces one-day partial leave, date order and field lengths', () => {
  assert.equal(draftIssue(draft), '');
  assert.ok(draftIssue({ ...draft, p_end_date: '2026-03-06' }));
  assert.ok(draftIssue({ ...draft, p_leave_type: 'Other' }));
  assert.ok(draftIssue({ ...draft, p_day_part: 'AFTERNOON' }));
  assert.ok(draftIssue({ ...draft, p_leave_type: 'Other', p_other_details: 'z'.repeat(201) }));
  assert.ok(draftIssue({ ...draft, p_notes: 'z'.repeat(2001) }));
  assert.equal(draftIssue({ ...draft, p_day_part: 'MORNING', p_end_date: draft.p_start_date }), '');
});

test('calendar days include leap day, clip to the year, and ignore daylight saving changes', () => {
  const request = (start_date, end_date, day_part = 'FULL_DAY', status = 'APPROVED') =>
    ({ start_date, end_date, day_part, status });
  assert.equal(localDay(new Date(2026, 2, 8, 23, 55)), '2026-03-08');
  assert.equal(approvedDays([request('2028-02-28', '2028-03-01')], 2028), 3);
  assert.equal(approvedDays([
    request('2026-03-07', '2026-03-09'), request('2025-12-29', '2026-01-01'),
    request('2026-12-31', '2027-01-05'), request('2026-11-01', '2026-11-01', 'AFTERNOON'),
    request('2026-04-04', '2026-04-10', 'FULL_DAY', 'SUBMITTED'),
  ], 2026), 5.5);
});

test('directory preserves case start year and approved day totals by employee', () => {
  const row = { employee_id: 'one', start_date: '2026-03-08', approved_leave_days: 3 };
  const totals = directoryTotals([row, row, { ...row, employee_id: 'two' }, { ...row, start_date: '2025-01-01' }], 2026);
  assert.equal(totals.get('one'), 6);
  assert.equal(totals.get('two'), 3);
});

test('paging tolerates server caps and refuses incomplete or changing totals', async () => {
  const rows = Array.from({ length: 1121 }, (_, index) => index);
  const result = await allRows(async start => ({ data: rows.slice(start, start + 200), count: rows.length }));
  assert.deepEqual(result, rows);
  await assert.rejects(allRows(async () => ({ data: [], count: 1 })));
  await assert.rejects(allRows(async start => ({ data: [start], count: start ? 3 : 2 })));
});

test('network calls time out and propagate caller cancellation', async () => {
  const stalled = (_, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('cancelled')));
  });
  await assert.rejects(withTimeout(stalled, 10)('https://example.invalid'), /cancelled/);
  const control = new AbortController();
  const request = withTimeout(stalled)('https://example.invalid', { signal: control.signal });
  control.abort();
  await assert.rejects(request, /cancelled/);
  assert.equal(await withTimeout(async () => 42)('https://example.invalid'), 42);
});

test('native auth storage migrates existing sessions and removes legacy copies', async () => {
  const secureValues = new Map();
  const legacyValues = new Map([['session', 'old-session']]);
  const secure = {
    async getItemAsync(key) { return secureValues.get(key) ?? null; },
    async setItemAsync(key, value) { secureValues.set(key, value); },
    async deleteItemAsync(key) { secureValues.delete(key); },
  };
  const legacy = {
    getItem(key) { return legacyValues.get(key) ?? null; },
    setItem(key, value) { legacyValues.set(key, value); },
    removeItem(key) { legacyValues.delete(key); },
  };
  const storage = createAuthStorage(secure, legacy, false);
  assert.equal(await storage.getItem('session'), 'old-session');
  assert.equal(secureValues.get('session'), 'old-session');
  assert.equal(legacyValues.has('session'), false);
  await storage.setItem('session', 'new-session');
  assert.equal(await storage.getItem('session'), 'new-session');
  await storage.removeItem('session');
  assert.equal(await storage.getItem('session'), null);
});

test('web auth storage stays on the browser storage contract', async () => {
  const values = new Map();
  const legacy = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
  const secure = { async getItemAsync() { throw new Error('native storage should not be used on web'); } };
  const storage = createAuthStorage(secure, legacy, true);
  await storage.setItem('session', 'browser-session');
  assert.equal(await storage.getItem('session'), 'browser-session');
  await storage.removeItem('session');
  assert.equal(await storage.getItem('session'), null);
});
