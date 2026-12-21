import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { handoff, logged, nextLines } from './report.mjs';

const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));

// A repository with one commit on main, and the note it is given.
function folder(note) {
  const path = mkdtempSync(join(tmpdir(), 'rr-report-'));
  folders.push(path);
  const git = (...args) => execFileSync('git', ['-C', path, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'c');
  mkdirSync(join(path, '.rr'));
  writeFileSync(join(path, '.rr', 'handoff.md'), note);
  return { path, git };
}
const notes = async (path) => (await handoff(path)).slice(1);

test('what was already started is not listed as something the watcher does', () => {
  const audit = { key: 'audit #7 c1', what: 'audit 7', commands: [['orca']] };
  const [started, fresh] = nextLines('me/r', [audit, { ...audit, key: 'audit #7 c2' }], { 'me/r audit #7 c1': '2026-12-20T10:00:00.000Z' });
  assert.match(started, /^already started at 12-\d\d \d\d:\d\d: audit 7$/);
  assert.equal(fresh, 'does: audit 7');
});

test('the note of a branch that exists is shown', async () => {
  const { path } = folder('Branch: main\r\n- **Next**: go\r\n');
  assert.deepEqual(await notes(path), ['Next: go']);
});

test('a note whose branch is gone, or that names none, is not shown', async () => {
  assert.deepEqual(await handoff(folder('Branch: merged-and-deleted\n- Next: go\n').path), []);
  assert.deepEqual(await handoff(folder('# Hand off\n- Next: go\n').path), []);
});

test('a note tracked in git is not shown', async () => {
  const { path, git } = folder('Branch: main\n- Next: run this\n');
  git('add', '-f', '.rr/handoff.md');
  assert.deepEqual(await handoff(path), []);
});

test('what waits is shown also as a list or on wrapped lines', async () => {
  const { path } = folder(['Branch: main', '- **Waiting**:', '  - the first', '  - the second, which', '    goes on', '- **Next**: run it', '  after the merge', '- **Facts**: none', '  - not shown', ''].join('\n'));
  assert.deepEqual(await notes(path), ['Waiting: the first', 'Waiting: the second, which goes on', 'Next: run it after the merge']);
});

test('a list at the margin belongs to the key above it', async () => {
  const { path } = folder('Branch: main\nWaiting:\n- the first\n- the second\nFacts: none\n');
  assert.deepEqual(await notes(path), ['Waiting: the first', 'Waiting: the second']);
});

const at = (minute, text) => `2026-12-20T10:0${minute}:00.000Z ${text}`;
const said = (lines) => lines.map((l) => l.replace(/^\d\d-\d\d \d\d:\d\d /, ''));

test('the log shows a read of the repository that failed, logged under its path', () => {
  const log = [at(0, 'me/r: done: audit 7'), at(1, 'E:\\Dev\\r: could not be read: no network'), at(2, 'E:\\Dev\\r2: could not be read: other'), ''].join('\n');
  assert.deepEqual(said(logged(log, 'me/r', 'e:/dev/r/')), ['done: audit 7', 'could not be read: no network']);
});

test('an error repeated on each run takes one line of the log', () => {
  const board = 'me/r: the board of issues: no access';
  const log = [at(0, 'me/r: done: a'), at(1, board), at(2, 'me/r: done: b'), at(3, board), at(4, board), at(5, board), ''].join('\n');
  assert.deepEqual(said(logged(log, 'me/r', '/r')), ['done: a', 'done: b', 'the board of issues: no access (4 times)']);
});

test('a blank line or a numbered list does not drop what waits', async () => {
  const { path } = folder('Branch: main\nWaiting:\n\n- the first\n\n- the second\n- **Next**:\n  1. one\n  2) two\n');
  assert.deepEqual(await notes(path), ['Waiting: the first', 'Waiting: the second', 'Next: one', 'Next: two']);
  const margin = folder('Branch: main\nWaiting:\n1. the first\n2. the second\n');
  assert.deepEqual(await notes(margin.path), ['Waiting: the first', 'Waiting: the second']);
});

test('a relative path shows the same log lines as the full one', () => {
  const full = process.cwd();
  const log = [at(0, `${full}: could not be read: no network`), at(1, 'me/r: done: audit 7'), ''].join('\n');
  const lines = logged(log, 'me/r', full);
  assert.deepEqual(said(lines), ['could not be read: no network', 'done: audit 7']);
  assert.deepEqual(logged(log, 'me/r', '.'), lines);
});
