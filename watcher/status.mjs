#!/usr/bin/env node
// The state of each repository in a few lines, for a person or a coordinating session: the board,
// the open pull requests, what each worktree waits for, and what the watcher did and would do.
// It reads and changes nothing, and it runs while the watcher runs.
//
//   node watcher/status.mjs <path of a repository>...
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ciState, decide } from './decide.mjs';
import { login, readFacts } from './facts.mjs';
import { logFile, readStarted } from './machine.mjs';
import { nextLines, short, time } from './report.mjs';

const SHOWN = ['Todo', 'In progress', 'In review'];
const LOGGED = 4;

const paths = process.argv.slice(2);
if (!paths.length || paths.some((p) => p.startsWith('-'))) {
  console.error('usage: node watcher/status.mjs <path of a repository>...');
  process.exit(1);
}

// The lines of a hand-off note that say what comes next and what waits for the owner, with its
// date: an old note may no longer be true.
function handoff(path) {
  const file = join(path, '.rr', 'handoff.md');
  if (!existsSync(file)) return [];
  const written = `note of ${time(statSync(file).mtime.toISOString())}`;
  return [written, ...readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => /^\s*-?\s*\*{0,2}(Next|Waiting)\*{0,2}:\s*(.+)/.exec(l))
    .filter(Boolean)
    .map(([, key, text]) => `${key}: ${short(text, 110)}`)];
}

function logged(slug) {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, 'utf8')
    .split('\n')
    .filter((l) => l.slice(25).startsWith(`${slug}: `))
    .slice(-LOGGED)
    .map((l) => `${time(l.slice(0, 24))} ${short(l.slice(25 + slug.length + 2), 110)}`);
}

function audit(pr) {
  const state = pr.checks.find((c) => c.context === 'audit-pr')?.state;
  if (state === 'SUCCESS') return pr.suggestions ? `audit passed, ${pr.suggestions} suggestions without an answer` : 'audit passed';
  if (state === 'FAILURE' || state === 'ERROR') return 'audit blocks';
  return pr.audits ? 'no audit of its last commit' : 'not audited';
}

const me = await login();
const results = await Promise.allSettled(paths.map((path) => readFacts(path, me, { mayBeStale: true })));
console.log(`State at ${time(new Date().toISOString())}`);
let started = {};
try {
  started = readStarted();
} catch (error) {
  console.log(`The watcher's memory cannot be read: ${error.message}`);
}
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
    const notes = handoff(worktree.path);
    const unsaved = worktree.unsaved.length ? ` (${worktree.unsaved.length} unsaved)` : '';
    if (!notes.length && worktree.main && !unsaved) continue;
    out(`${worktree.main ? 'Main folder' : 'Worktree'} on ${worktree.branch ?? 'no branch'}${unsaved}`);
    for (const note of notes) out(`  ${note}`);
  }

  const next = decide(facts);
  out(next.length ? 'The watcher, next:' : 'The watcher, next: nothing');
  for (const line of nextLines(facts.repo.slug, next, started)) out(`  ${line}`);
  const done = logged(facts.repo.slug);
  if (done.length) out('Its log:');
  for (const line of done) out(`  ${line}`);
}
