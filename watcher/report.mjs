// What status.mjs says about one repository, apart from GitHub.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
  return [written, ...text
    .split(/\r?\n/)
    .map((l) => /^\s*-?\s*\*{0,2}(Next|Waiting)\*{0,2}:\s*(.+)/.exec(l))
    .filter(Boolean)
    .map(([, key, text]) => `${key}: ${short(text, 110)}`)];
}
