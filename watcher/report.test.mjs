import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextLines } from './report.mjs';

test('what was already started is not listed as something the watcher does', () => {
  const audit = { key: 'audit #7 c1', what: 'audit 7', commands: [['orca']] };
  const [started, fresh] = nextLines('me/r', [audit, { ...audit, key: 'audit #7 c2' }], { 'me/r audit #7 c1': '2026-12-20T10:00:00.000Z' });
  assert.match(started, /^already started at 12-\d\d \d\d:\d\d: audit 7$/);
  assert.equal(fresh, 'does: audit 7');
});
