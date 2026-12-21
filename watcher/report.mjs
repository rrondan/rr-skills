// What status.mjs says about one repository, apart from GitHub.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve, win32 } from 'node:path';
import { run } from './facts.mjs';

export const short = (text, size = 70) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
export const time = (iso) => new Date(iso).toLocaleString('sv').slice(5, 16);

export function nextLines(slug, actions, started) {
  return actions.map((a) => {
    // The watcher starts each key once, also when the launch failed: see act.mjs.
    const at = a.key && started[`${slug} ${a.key}`];
    const verb = at ? `already started at ${time(at)}` : a.commands.length ? 'does' : 'tells';
    return `${verb}: ${short(a.what, 110)}`;
  });
}

// The lines of a hand-off note that say what comes next and what waits for the owner, with its
// date: an old note may no longer be true. A note is left out as the hook of the plugin leaves it
// out (show-hand-off.sh): tracked in git, or with no branch that still exists on its first line.
export async function handoff(path) {
  const file = join(path, '.rr', 'handoff.md');
  if (!existsSync(file)) return [];
  const git = (...args) => run('git', args, path).then(() => true, () => false);
  if (await git('ls-files', '--error-unmatch', '.rr/handoff.md')) return [];
  const text = readFileSync(file, 'utf8');
  const branch = /^Branch: *(\S*)/.exec(text)?.[1].replaceAll('`', '');
  if (!branch || !(await git('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`))) return [];
  const written = `note of ${time(statSync(file).mtime.toISOString())}`;
  return [written, ...wanted(text).map(([key, value]) => `${key}: ${short(value, 110)}`)];
}

const NOTE_KEY = /^\*{0,2}(Branch|Work|Done|Next|Waiting|Facts)\*{0,2}:/;

// The values of Next and Waiting, as [key, text]: on the line of the key, as items of a list under
// it, or wrapped. A line is under a key when it is indented more, or is an item of a list at the
// margin of a key that is not an item itself.
function wanted(note) {
  const found = [];
  let under = null; // the key whose lines are being read
  for (const line of note.split(/\r?\n/)) {
    const [, indent, bullet, rest] = /^(\s*)([-*] +|\d+[.)] +)?(.*)$/.exec(line);
    if (!line.trim()) continue; // a list goes on after a blank line
    const item = bullet && !under?.bullet && indent.length === under?.indent && !NOTE_KEY.test(rest);
    const inside = under && rest && (indent.length > under.indent || item);
    if (inside) {
      if (!under.wanted) continue;
      if (bullet || !under.last) found.push((under.last = [under.key, rest.trim()]));
      else under.last[1] += ` ${rest.trim()}`;
      continue;
    }
    const [, key, value] = /^\*{0,2}([A-Z]\w*)\*{0,2}:\*{0,2}\s*(.*)$/.exec(rest) ?? [];
    under = key ? { key, indent: indent.length, bullet: Boolean(bullet), wanted: key === 'Next' || key === 'Waiting', last: null } : null;
    if (under?.wanted && value) found.push((under.last = [key, value]));
  }
  return found;
}

const LOGGED = 4;

// The last things the log says about a repository. A read that failed is logged under the path,
// in full, as the scheduled watcher has it. What repeats on each run takes one line, with the last time.
// A path that is already full, on Windows or elsewhere, stays as it is.
export function logged(log, slug, path) {
  const plain = (text) => text.replaceAll('\\', '/').toLowerCase();
  const full = isAbsolute(path) || win32.isAbsolute(path) ? path : resolve(path);
  const names = [`${slug}: `, `${plain(full).replace(/\/+$/, '')}: `];
  const said = new Map(); // text → when and how often, in the order of the last time
  for (const line of log.split('\n')) {
    const entry = line.slice(25).trimEnd();
    const name = names.find((n) => plain(entry).startsWith(plain(n)));
    if (!name) continue;
    const text = entry.slice(name.length);
    const times = (said.get(text)?.times ?? 0) + 1;
    said.delete(text);
    said.set(text, { at: line.slice(0, 24), times });
  }
  return [...said]
    .slice(-LOGGED)
    .map(([text, { at, times }]) => `${time(at)} ${short(text, 110)}${times > 1 ? ` (${times} times)` : ''}`);
}
