import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readWorktrees } from './facts.mjs';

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
