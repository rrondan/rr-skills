// What the real mode needs from this computer: its memory, its log, the programs and the
// notifications of Windows.
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { rmdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const home = process.env.RR_WATCHER_HOME ?? join(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'state'), 'rr-watcher');
const stopped = join(home, 'stopped');
const stateFile = join(home, 'state.json');
export const logFile = join(home, 'watcher.log');

// Why the watcher stopped and since when, or null when its last run finished.
export function readStopped() {
  return existsSync(stopped) ? { since: statSync(stopped).mtime.toISOString(), why: readFileSync(stopped, 'utf8') } : null;
}

// What was started, without taking the turn: for status.mjs, which changes nothing.
export function readStarted() {
  return existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')).started ?? {}) : {};
}
// One run at a time. The system frees this name when the run ends, also when it is killed, so
// there is never an abandoned lock. Returns false when another run has it.
function takeTurn() {
  const id = createHash('sha256').update(home).digest('hex').slice(0, 16);
  const name = { win32: `\\\\.\\pipe\\rr-watcher-${id}`, linux: `\0rr-watcher-${id}` }[process.platform];
  if (!name) throw new Error('the real mode runs on Windows and Linux');
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.on('error', (error) => (error.code === 'EADDRINUSE' ? resolve(null) : reject(error)));
    server.listen(name, () => resolve(server.unref()));
  });
}

export async function openState() {
  mkdirSync(home, { recursive: true });
  const turn = await takeTurn();
  if (!turn) return null;

  // A memory that cannot be read stops the run: without it, every audit would start again.
  const file = stateFile;
  const memory = { started: {}, told: {}, failures: {}, ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) };
  return {
    ...memory,
    save() {
      const { started, told, failures } = this;
      writeFileSync(`${file}.new`, JSON.stringify({ started, told, failures }, null, 2));
      renameSync(`${file}.new`, file);
    },
    close() {
      rmSync(stopped, { force: true });
      return new Promise((resolve) => turn.close(resolve));
    },
  };
}

// The same reason is told once, until a run finishes.
export function tellStopped(error) {
  log(`stopped: ${error.stack}`);
  if (existsSync(stopped) && readFileSync(stopped, 'utf8') === error.message) return;
  writeFileSync(stopped, error.message);
  notify('rr-watcher', `It stopped and did nothing: ${error.message}`);
}

export function log(text) {
  mkdirSync(home, { recursive: true });
  const file = logFile;
  if (existsSync(file) && statSync(file).size > 1024 * 1024) renameSync(file, `${file}.old`);
  appendFileSync(file, `${new Date().toISOString()} ${text}\n`);
}

// No shell: the name of a branch is only an argument.
export async function runCommand([program, ...args]) {
  if (program === 'rmdir') return rmdir(args[0]); // fails when the folder is not empty
  return promisify(execFile)(program, args, { timeout: 5 * 60 * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
}

export function notify(title, text) {
  if (process.platform !== 'win32') return;
  const script = join(dirname(fileURLToPath(import.meta.url)), 'notify.ps1');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
    env: { ...process.env, RR_TITLE: title, RR_TEXT: text },
    encoding: 'utf8',
    timeout: 30 * 1000,
    windowsHide: true,
  });
  if (result.status !== 0) log(`the notification could not be shown: ${text}: ${result.stderr?.trim() || result.error?.message}`);
}
