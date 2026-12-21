import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ciState, decide, openSuggestions } from './decide.mjs';

const pass = { name: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS' };
const audit = (state) => ({ context: 'audit-pr', state });
const columns = { todo: 'Todo', 'in-progress': 'In progress', 'in-review': 'In review' };
const board = { Todo: 's-todo', 'In progress': 's-progress' };
// The column is written among the labels, to keep the tests short.
const issue = (number, words, more = {}) => ({ id: `i${number}`, number, labels: words.filter((w) => !(w in columns)), column: columns[words.find((w) => w in columns)] ?? 'Backlog', author: 'me', body: '', ...more });
const pull = (more = {}) => ({ number: 7, author: 'me', branch: 'fix/a', draft: false, fork: false, mergeable: 'MERGEABLE', commit: 'c1', checks: [pass], audits: 0, quietMinutes: 60, ...more });
const merged = (more = {}) => ({ number: 7, author: 'me', branch: 'fix/a', commit: 'c1', fork: false, ...more });
const tree = (more = {}) => ({ path: 'C:/x/orca/workspaces/r/issue-1', branch: 'fix/a', main: false, orca: true, unsaved: [], ...more });
const plan = (more) =>
  decide({ me: 'me', repo: { path: 'E:/r', slug: 'me/r', defaultBranch: 'main' }, board, openIssues: [], openPulls: [], mergedPulls: [], branches: [], worktrees: [], emptyFolders: [], ...more });
const one = (more) => {
  const actions = plan(more);
  assert.equal(actions.length, 1, JSON.stringify(actions));
  return actions[0];
};
const branch = [{ name: 'fix/a', commit: 'c1', merged: false }];

test('the CI leaves the audit out, and waits for a cancelled check', () => {
  assert.equal(ciState([pass, audit('FAILURE')]), 'pass');
  assert.equal(ciState([audit('SUCCESS')]), 'none');
  assert.equal(ciState([pass, { name: 'B', status: 'IN_PROGRESS', conclusion: '' }]), 'pending');
  assert.equal(ciState([pass, { name: 'B', status: 'COMPLETED', conclusion: 'CANCELLED' }]), 'pending');
  assert.equal(ciState([pass, { name: 'B', status: 'COMPLETED', conclusion: 'TIMED_OUT' }]), 'fail');
});

test('an issue in the backlog starts nothing', () => assert.deepEqual(plan({ openIssues: [issue(1, ['quick-change'])] }), []));

test('an issue in Todo moves to In progress and starts its skill', () => {
  const action = one({ openIssues: [issue(1, ['todo', 'quick-change'])] });
  assert.equal(action.kind, 'start');
  assert.deepEqual(action.commands[0].slice(-3), ['issue=i1', '-f', 'status=s-progress']);
  assert.equal(action.commands[1].at(-1), '/rr-dev:quick-change 1');
});

test('a spec takes its name from the issue, and asks for it when it is missing', () => {
  const labels = ['todo', 'spec'];
  assert.equal(one({ openIssues: [issue(1, labels, { body: 'Next: `/rr-dev:write-spec a-panel`' })] }).commands[1].at(-1), '/rr-dev:write-spec a-panel');
  assert.equal(one({ openIssues: [issue(1, labels)] }).kind, 'notice');
});

test('the text of an issue cannot add anything to the command', () => {
  const body = '/rr-dev:write-spec a-panel" && calc "';
  assert.equal(one({ openIssues: [issue(1, ['todo', 'spec'], { body })] }).commands[1].at(-1), '/rr-dev:write-spec a-panel');
});

test('an issue in Todo of another person, or one that waits for the owner, is only told', () => {
  assert.equal(one({ openIssues: [issue(1, ['todo', 'quick-change'], { author: 'other' })] }).kind, 'notice');
  assert.equal(one({ openIssues: [issue(1, ['todo', 'quick-change', 'needs-owner'])] }).kind, 'notice');
  assert.equal(one({ openIssues: [issue(1, ['todo'])] }).kind, 'notice');
});

test('one issue at a time, the oldest first', () => {
  const ready = [issue(3, ['todo', 'quick-change']), issue(2, ['todo', 'quick-change'])];
  assert.match(one({ openIssues: ready }).what, /^#2 /);
  assert.equal(one({ openIssues: [...ready, issue(1, ['in-progress'])] }).kind, 'notice');
  assert.equal(one({ openIssues: [...ready, issue(1, ['in-review'])] }).kind, 'notice');
});

test('a pull request is audited only when its CI finished well', () => {
  assert.equal(one({ openPulls: [pull()] }).kind, 'audit');
  assert.match(one({ openPulls: [pull()] }).what, /its CI finished, start the audit$/);
  assert.deepEqual(plan({ openPulls: [pull({ checks: [], quietMinutes: 1 })] }), []);
  const none = one({ openPulls: [pull({ checks: [], quietMinutes: 3 })] });
  assert.equal(none.kind, 'audit');
  assert.match(none.what, /it has no CI, start the audit$/);
  assert.deepEqual(plan({ openPulls: [pull({ checks: [{ name: 'CI', status: 'QUEUED' }] })] }), []);
  assert.equal(one({ openPulls: [pull({ checks: [{ name: 'CI', status: 'COMPLETED', conclusion: 'FAILURE' }] })] }).kind, 'notice');
});

test('a new commit is another audit, the same commit is not', () => {
  const key = (commit) => one({ openPulls: [pull({ commit })] }).key;
  assert.equal(key('c1'), key('c1'));
  assert.notEqual(key('c1'), key('c2'));
});

test('it stops auditing after two', () => {
  assert.equal(one({ openPulls: [pull({ audits: 1 })] }).kind, 'audit');
  assert.equal(one({ openPulls: [pull({ audits: 2 })] }).kind, 'notice');
});

test('an audit that blocks starts fix-pr in the worktree of the branch, and never elsewhere', () => {
  const openPulls = [pull({ checks: [pass, audit('FAILURE')] })];
  const action = one({ openPulls, worktrees: [tree()] });
  assert.equal(action.kind, 'fix');
  assert.ok(action.commands[0].includes('path:C:/x/orca/workspaces/r/issue-1'));
  assert.equal(one({ openPulls }).kind, 'notice');
});

test('it never merges', () => {
  const action = one({ openPulls: [pull({ checks: [pass, audit('SUCCESS')] })] });
  assert.deepEqual([action.kind, action.commands], ['notice', []]);
});

test('it says when the suggestions of the audit have no answer', () => {
  const told = (suggestions) => one({ openPulls: [pull({ checks: [pass, audit('SUCCESS')], suggestions })] }).what;
  assert.match(told(2), /you can merge it\. First answer .*\(2\)/);
  assert.match(told(0), /you can merge it$/);
});

test('only the suggestions of the last commit that nobody answered count', () => {
  const [c1, c2] = ['c'.repeat(40), 'd'.repeat(40)];
  const verdict = (commit, list) => `Audited with the rules.\r\n\r\n## audit-pr: no blocking findings\r\n\r\n- Commit: \`${commit}\`\r\n\r\n## Blocking\r\n\r\n1. not this\r\n\r\n## Suggestions\r\n\r\n${list}\r\n\r\n## Limits\r\n\r\n1. nor this`;
  const two = verdict(c1, '1. **A** (`a:1`): x\r\n2. **B**: y');
  const answer = `## Answer to the audit of \`${c1}\`\n\n| S1 |`;
  assert.equal(openSuggestions([two], c1), 2);
  assert.equal(openSuggestions([two, 'a comment'], c1), 2);
  assert.equal(openSuggestions([two, answer], c1), 0);
  assert.equal(openSuggestions([two, answer, two], c1), 2);
  assert.equal(openSuggestions([two], c2), 0);
  assert.equal(openSuggestions([verdict(c1, 'None.')], c1), 0);
  assert.equal(openSuggestions([], c1), 0);
});

test('only the items of the template are counted, and only an answer to this commit clears them', () => {
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const verdict = (commit) => `## audit-pr: no blocking findings\n\n- Commit: \`${commit}\`\n\n## Suggestions\n\n1. **A** (\`a:1\`): it fails when\n   1. one\n   2. two\n2. **B**: y\n\n## Limits\n\n- none`;
  const answer = (commit) => `## Answer to the audit of \`${commit}\`\n\n| S1 |`;
  assert.equal(openSuggestions([verdict(sha)], sha), 2);
  assert.equal(openSuggestions([verdict('0'.repeat(40)), verdict(sha), answer('0'.repeat(40))], sha), 2);
  assert.equal(openSuggestions([verdict(sha), answer(sha.slice(0, 7))], sha), 0);
  assert.equal(openSuggestions([verdict(sha), answer(sha.slice(0, 6))], sha), 2);
  assert.equal(openSuggestions([verdict(sha), `\n\n${answer(sha)}`], sha), 0);
  assert.equal(openSuggestions([verdict(sha), `A note.\n\n${answer(sha)}`], sha), 2);
});

test('drafts, forks and pull requests of others are left alone', () => {
  assert.deepEqual(plan({ openPulls: [pull({ draft: true }), pull({ fork: true }), pull({ author: 'other' })] }), []);
});

test('a merged branch goes with its worktree', () => {
  const action = one({ mergedPulls: [merged()], branches: branch, worktrees: [tree()] });
  assert.equal(action.kind, 'clean');
  assert.match(action.commands[0].join(' '), /^orca worktree rm/);
  assert.match(action.commands[1].join(' '), /branch -D fix\/a$/);
  assert.match(one({ mergedPulls: [merged()], branches: branch, worktrees: [tree({ path: 'E:/r-a', orca: false })] }).commands[0].join(' '), /^git -C E:\/r worktree remove/);
});

test('it deletes nothing that could be lost', () => {
  const told = (more) => assert.equal(one({ mergedPulls: [merged()], branches: branch, ...more }).kind, 'notice');
  told({ worktrees: [tree({ unsaved: ['a.dart'] })] });
  told({ worktrees: [tree({ main: true })] });
  told({ branches: [{ name: 'fix/a', commit: 'c2', merged: false }] });
  assert.deepEqual(plan({ mergedPulls: [merged()] }), []);
  assert.deepEqual(plan({ mergedPulls: [merged()], branches: branch, openPulls: [pull({ draft: true })] }), []);
  assert.deepEqual(plan({ mergedPulls: [merged({ branch: 'main' })], branches: [{ name: 'main', commit: 'c1', merged: true }] }), []);
});

test("Orca's own branch goes only when its issue is closed, it holds nothing and nobody uses it", () => {
  const branches = [{ name: 'me/issue-5', commit: 'c1', merged: true }];
  assert.match(one({ branches }).commands[0].join(' '), /branch -d me\/issue-5$/);
  assert.deepEqual(plan({ branches, openIssues: [issue(5, [])] }), []);
  assert.deepEqual(plan({ branches, worktrees: [tree({ branch: 'me/issue-5' })] }), []);
  assert.deepEqual(plan({ branches: [{ ...branches[0], merged: false }] }), []);
});

test('an empty folder that a worktree left is deleted with a command that only takes empty ones', () => {
  assert.deepEqual(one({ emptyFolders: ['E:/r-a'] }).commands, [['rmdir', 'E:/r-a']]);
});

test('without the board no issue starts, and the rest goes on', () => {
  const todo = [issue(1, ['todo', 'quick-change'])];
  for (const broken of [null, {}, { Todo: 's' }]) {
    assert.deepEqual(plan({ board: broken, openIssues: todo, openPulls: [pull()] }).map((a) => a.kind), ['audit', 'notice']);
  }
});

test('it tells apart a board that cannot be read, one with other columns, and issues with no column', () => {
  const todo = [issue(1, ['todo', 'quick-change'])];
  assert.match(one({ board: null, openIssues: todo }).what, /cannot be read/);
  assert.match(one({ board: { Open: 's' }, openIssues: todo }).what, /has no columns/);
  assert.match(one({ openIssues: [issue(1, ['quick-change'], { column: undefined })] }).what, /no open issue has a column/);
  assert.deepEqual(plan({ openIssues: [issue(1, [], { column: undefined }), issue(2, [])] }), []);
});

test('an answer made from the template of audit-pr starts with its heading, and clears the suggestions', () => {
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const template = readFileSync(new URL('../plugins/rr-dev/templates/audit-answer.md', import.meta.url), 'utf8');
  // The heading is the first line of the template itself, so deleting the comment cannot leave a line above it.
  assert.match(template, /^## Answer to the audit of `<audited commit>`\r?\n/);
  // As the template says: fill in the commit and delete the comment.
  const body = template.replace('<audited commit>', sha.slice(0, 9)).replace(/<!--[\s\S]*?-->\r?\n\r?\n/, '');
  assert.match(body, /^## Answer to the audit of `[0-9a-f]+`\r?\n/);
  const verdict = `## audit-pr: no blocking findings\n\n- Commit: \`${sha}\`\n\n## Suggestions\n\n1. **A**: x\n`;
  assert.equal(openSuggestions([verdict, body], sha), 0);
});
