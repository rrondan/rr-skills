// What the real mode needs from this computer: its memory, its log, the programs and the
// notifications of Windows.
import { execFile, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const home = process.env.RR_WATCHER_HOME ?? join(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'state'), 'rr-watcher');
const stopped = join(home, 'stopped');
const DAY = 24 * 60 * 60 * 1000;

// Windows ends a run that takes too long without letting it delete its lock. After a day the
// number may belong to another program.
function abandoned(lock) {
  if (Date.now() - statSync(lock).mtimeMs > DAY) return true;
  const pid = Number(readFileSync(lock, 'utf8'));
  if (!pid) return false; // it is being written
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
}

// One run at a time. Returns null when another one is working.
export function openState() {
  mkdirSync(home, { recursive: true });
  const lock = join(home, 'lock');
  if (existsSync(lock) && abandoned(lock)) rmSync(lock);
  try {
    writeFileSync(lock, `${process.pid}`, { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return null;
    throw error;
  }
  process.on('exit', () => rmSync(lock, { force: true }));

  // A memory that cannot be read stops the run: without it, every audit would start again.
  const file = join(home, 'state.json');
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
      rmSync(lock, { force: true });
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
  const file = join(home, 'watcher.log');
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
