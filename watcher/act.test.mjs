import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, trackFailure } from './act.mjs';

const audit = { kind: 'audit', key: 'audit #7 c1', what: 'audit 7', commands: [['orca', 'agent']] };
const clean = { kind: 'clean', what: 'clean 7', commands: [['git', 'worktree'], ['git', 'branch']] };
const start = { kind: 'start', what: 'start 1', commands: [['gh', 'move'], ['orca', 'create']] };
const notice = { kind: 'notice', what: 'merge 7', commands: [] };

function machine({ orca = true, fails = () => false } = {}) {
  const seen = { ran: [], told: [], savedFirst: null };
  const state = { started: {}, told: {}, failures: {}, save: () => (seen.saved = structuredClone(state.started)) };
  const tools = {
    state,
    run: async (command) => {
      seen.ran.push(command.join(' '));
      seen.savedFirst ??= seen.saved;
      if (fails(command)) throw new Error('no');
    },
    notify: (repo, text) => seen.told.push(text),
    orcaReady: async () => orca,
    say: () => {},
    show: (command) => command.join(' '),
  };
  return { seen, tools, set: (more) => Object.assign(tools, more), go: (...actions) => act('me/r', actions, tools) };
}

test('an audit starts once for each commit, and is remembered before it starts', async () => {
  const { seen, go } = machine();
  await go(audit);
  await go(); // the CI runs again
  await go(audit);
  assert.deepEqual(seen.ran, ['orca agent']);
  assert.ok(seen.savedFirst['me/r audit #7 c1']);
  await go({ ...audit, key: 'audit #7 c2' });
  assert.equal(seen.ran.length, 2);
});

test('a start that fails is told and not tried again', async () => {
  const { seen, go } = machine({ fails: () => true });
  await go(audit);
  await go(audit);
  assert.equal(seen.ran.length, 1);
  assert.match(seen.told[0], /will not be tried again/);
});

test('with Orca closed nothing starts, and it starts when Orca opens', async () => {
  const { seen, set, go } = machine({ orca: false });
  await go(start, audit);
  await go(start, audit);
  assert.deepEqual(seen.ran, []);
  assert.equal(seen.told.length, 2);
  set({ orcaReady: async () => true });
  await go(audit);
  assert.deepEqual(seen.ran, ['orca agent']);
});

test('an issue that cannot be moved is not started', async () => {
  const { seen, go } = machine({ fails: ([program]) => program === 'gh' });
  await go(start);
  assert.deepEqual(seen.ran, ['gh move']);
  assert.match(seen.told[0], /will be tried again/);
});

test('an issue that moved and did not start says that it holds the queue', async () => {
  const { seen, go } = machine({ fails: ([program]) => program === 'orca' });
  await go(start);
  assert.match(seen.told[0], /no other one starts.*move it back to Todo/);
});

test('the branch is kept when its worktree could not be deleted, and it is told once', async () => {
  const { seen, go } = machine({ fails: (command) => command[1] === 'worktree' });
  await go(clean);
  await go(clean);
  assert.deepEqual(seen.ran, ['git worktree', 'git worktree']);
  assert.equal(seen.told.length, 1);
});

test('what is deleted goes first', async () => {
  const { seen, go } = machine();
  await go(audit, clean);
  assert.deepEqual(seen.ran, ['git worktree', 'git branch', 'orca agent']);
});

test('a notice is told once while it stays true, and again if it comes back', async () => {
  const { seen, go } = machine();
  await go(notice);
  await go(notice);
  assert.equal(seen.told.length, 1);
  await go();
  await go(notice);
  assert.equal(seen.told.length, 2);
  assert.deepEqual(seen.ran, []);
});

test('a repository that cannot be read is told once, after half an hour', () => {
  const { seen, tools } = machine();
  for (let i = 0; i < 5; i += 1) trackFailure('E:/r', 'HTTP 499', tools);
  assert.equal(seen.told.length, 0);
  for (let i = 0; i < 5; i += 1) trackFailure('E:/r', 'HTTP 499', tools);
  assert.equal(seen.told.length, 1);
});
