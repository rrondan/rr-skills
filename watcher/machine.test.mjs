import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'rr-watcher-'));
process.env.RR_WATCHER_HOME = home;
const { openState } = await import('./machine.mjs');
const lock = join(home, 'lock');
after(() => rmSync(home, { recursive: true, force: true }));

test('a second run waits for the first, and what is saved is read again', () => {
  const state = openState();
  assert.equal(openState(), null);
  state.started.a = 'x';
  state.save();
  state.close();
  const again = openState();
  assert.equal(again.started.a, 'x');
  again.close();
});

test('the lock of a run that was ended is not waited for, and the one of a slow run is', () => {
  const ended = spawnSync(process.execPath, ['-e', '']).pid;
  writeFileSync(lock, `${ended}`);
  openState().close();

  writeFileSync(lock, `${process.pid}`);
  const hoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(lock, hoursAgo, hoursAgo);
  assert.equal(openState(), null);
  rmSync(lock);
});

test('a memory that cannot be read stops the run', () => {
  writeFileSync(join(home, 'state.json'), '{');
  assert.throws(() => openState(), SyntaxError);
  assert.ok(existsSync(join(home, 'state.json')));
});
