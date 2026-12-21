// What status.mjs says about one repository, apart from GitHub.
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
