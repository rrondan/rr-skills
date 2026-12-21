import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { readEmptyFolders, readWorktrees } from './facts.mjs';

const path = mkdtempSync(join(tmpdir(), 'rr-facts-'));
after(() => rmSync(path, { recursive: true, force: true }));

test('unsaved work in the main folder is counted', async () => {
  const git = (...args) => execFileSync('git', ['-C', path, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(path, 'a'), 'one\n');
  git('add', 'a');
  git('commit', '-q', '-m', 'c');
  assert.deepEqual((await readWorktrees(path))[0].unsaved, []);
  writeFileSync(join(path, 'a'), 'two\n');
  writeFileSync(join(path, 'b'), 'new\n');
  assert.deepEqual((await readWorktrees(path))[0].unsaved, ['a', 'b']);
});

test('a repository whose main entry is bare can be read', async () => {
  const bare = join(path, 'bare.git');
  const linked = join(path, 'linked');
  execFileSync('git', ['clone', '-q', '--bare', path, bare]);
  execFileSync('git', ['-C', bare, 'worktree', 'add', '-q', linked, 'main']);
  const [main, worktree] = await readWorktrees(linked);
  assert.deepEqual(main.unsaved, []);
  assert.equal(worktree.branch, 'main');
});

test('a main folder on a branch with no commit can be read, and its work is counted', async () => {
  const repo = join(path, 'orphan');
  const linked = join(path, 'orphan-linked');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  writeFileSync(join(repo, 'a'), 'one\n');
  git('add', 'a');
  git('commit', '-q', '-m', 'c');
  git('worktree', 'add', '-q', '-b', 'fix/a', linked);
  git('checkout', '-q', '--orphan', 'fresh');
  writeFileSync(join(repo, 'b'), 'new\n');
  const [main, worktree] = await readWorktrees(repo);
  assert.deepEqual([main.branch, main.unsaved], ['fresh', ['a', 'b']]);
  assert.deepEqual([worktree.branch, worktree.unsaved], ['fix/a', []]);
});

test('a relative path finds the same empty folders as the full one', () => {
  const repo = join(path, 'rel');
  const old = join(path, 'rel-gone');
  mkdirSync(repo);
  mkdirSync(old);
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  utimesSync(old, hourAgo, hourAgo);
  const full = readEmptyFolders(repo, []);
  assert.deepEqual(full, [old.replaceAll('\\', '/')]);
  assert.deepEqual(readEmptyFolders(relative(process.cwd(), repo) || '.', []), full);
  const here = process.cwd();
  process.chdir(repo);
  try {
    assert.deepEqual(readEmptyFolders('.', []), full);
  } finally {
    process.chdir(here);
  }
});
