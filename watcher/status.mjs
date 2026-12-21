#!/usr/bin/env node
// The state of each repository in a few lines, for a person or a coordinating session: the board,
// the open pull requests, what each worktree waits for, and what the watcher did and would do.
// It reads and changes nothing, and it runs while the watcher runs.
//
//   node watcher/status.mjs <path of a repository>...
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ciState, decide } from './decide.mjs';
import { login, readFacts } from './facts.mjs';
import { logFile, readStarted, readStopped } from './machine.mjs';
import { handoff, logged, nextLines, short, time } from './report.mjs';

const SHOWN = ['Todo', 'In progress', 'In review'];

const given = process.argv.slice(2);
if (!given.length || given.some((p) => p.startsWith('-'))) {
  console.error('usage: node watcher/status.mjs <path of a repository>...');
  process.exit(1);
}
// As the scheduled watcher has them, so that "." finds what it logged under the full path.
const paths = given.map((p) => resolve(p));

function audit(pr) {
  const state = pr.checks.find((c) => c.context === 'audit-pr')?.state;
  if (state === 'SUCCESS') return pr.suggestions ? `audit passed, ${pr.suggestions} suggestions without an answer` : 'audit passed';
  if (state === 'FAILURE' || state === 'ERROR') return 'audit blocks';
  return pr.audits ? 'no audit of its last commit' : 'not audited';
}

const me = await login();
const results = await Promise.allSettled(paths.map((path) => readFacts(path, me, { mayBeStale: true })));
console.log(`State at ${time(new Date().toISOString())}`);
const stopped = readStopped();
if (stopped) console.log(`The watcher stopped at ${time(stopped.since)} and has not finished a run: ${short(stopped.why, 110)}`);
let started = {};
try {
  started = readStarted();
} catch (error) {
  console.log(`The watcher's memory cannot be read: ${error.message}`);
}
const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
for (const [index, result] of results.entries()) {
  if (result.status === 'rejected') {
    console.log(`\n${paths[index]}: could not be read: ${(result.reason.stderr?.trim() || result.reason.message).split('\n')[0]}`);
    process.exitCode = 1;
    continue;
  }
  const facts = result.value;
  const out = (text) => console.log(`  ${text}`);
  console.log(`\n${facts.repo.slug}${facts.fresh ? '' : ' (branches not fetched now: the watcher may be fetching)'}`);

  if (!facts.board) out(`Board: cannot be read${facts.boardError ? ` (${short(facts.boardError)})` : ''}`);
  const issues = facts.openIssues;
  for (const column of SHOWN) {
    const here = issues.filter((i) => i.column === column);
    out(`${column}: ${here.length ? here.map((i) => `#${i.number} ${short(i.title, 50)}`).join('; ') : '-'}`);
  }
  const rest = issues.filter((i) => !SHOWN.includes(i.column)).length;
  if (rest) out(`Other open issues: ${rest}`);

  for (const pr of facts.openPulls) {
    const ci = { pass: 'CI passed', fail: 'CI fails', pending: 'CI running', none: 'no CI' }[ciState(pr.checks)];
    const who = pr.author === me ? '' : `, by ${pr.author}`;
    out(`PR #${pr.number} ${short(pr.title, 50)}: ${pr.draft ? 'draft, ' : ''}${ci}, ${audit(pr)}${pr.mergeable === 'CONFLICTING' ? ', conflicts' : ''}${who}`);
  }
  if (!facts.openPulls.length) out('No open pull requests');

  for (const worktree of facts.worktrees) {
    const notes = await handoff(worktree.path);
    const unsaved = worktree.unsaved.length ? ` (${worktree.unsaved.length} unsaved)` : '';
    if (!notes.length && worktree.main && !unsaved) continue;
    out(`${worktree.main ? 'Main folder' : 'Worktree'} on ${worktree.branch ?? 'no branch'}${unsaved}`);
    for (const note of notes) out(`  ${note}`);
  }

  const next = decide(facts);
  out(next.length ? 'The watcher, next:' : 'The watcher, next: nothing');
  for (const line of nextLines(facts.repo.slug, next, started)) out(`  ${line}`);
  const done = logged(log, facts.repo.slug, paths[index]);
  if (done.length) out('Its log:');
  for (const line of done) out(`  ${line}`);
}
