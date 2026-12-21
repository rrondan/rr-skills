import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'rr-watcher-'));
process.env.RR_WATCHER_HOME = home;
const { openState, readStopped } = await import('./machine.mjs');
after(() => rmSync(home, { recursive: true, force: true }));

test('a second run waits for the first, and what is saved is read again', async () => {
  const state = await openState();
  assert.equal(await openState(), null);
  state.started.a = 'x';
  state.save();
  await state.close();
  const again = await openState();
  assert.equal(again.started.a, 'x');
  await again.close();
});

test('a run that is killed leaves the turn free', async () => {
  const code = `import(${JSON.stringify(new URL('./machine.mjs', import.meta.url).href)}).then((m) => m.openState()).then(() => { console.log('in'); setInterval(() => {}, 1000); });`;
  const other = spawn(process.execPath, ['-e', code], { env: process.env });
  await once(other.stdout, 'data');
  assert.equal(await openState(), null);
  other.kill('SIGKILL');
  await once(other, 'exit');
  const state = await openState();
  assert.ok(state);
  await state.close();
});

test('a watcher that stopped says why until a run finishes', async () => {
  assert.equal(readStopped(), null);
  writeFileSync(join(home, 'stopped'), 'boom');
  assert.equal(readStopped().why, 'boom');
  await (await openState()).close();
  assert.equal(readStopped(), null);
});

test('a memory that cannot be read stops the run', async () => {
  writeFileSync(join(home, 'state.json'), '{');
  await assert.rejects(openState(), SyntaxError);
});
