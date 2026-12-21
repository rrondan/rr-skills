// Reads what the watcher decides from: GitHub, git, Orca and the folders of the worktrees.
// It changes nothing.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { openSuggestions } from './decide.mjs';

export const run = async (tool, args, cwd) =>
  (await promisify(execFile)(tool, args, { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true })).stdout.trim();
const lines = (text) => text.split('\n').filter(Boolean);

// Files that git ignores and a person writes, or a program fills with data. A copy equal to
// the main folder's is not work.
const OWN = ['CLAUDE.local.md', '.env*', '*.db', '*.sqlite*', '*.jks', '*.keystore', '*.pem', '*.p12', '*.pfx', 'key.properties', 'google-services.json', 'GoogleService-Info.plist'];
const GENERATED = ['node_modules', 'build', 'dist', '.dart_tool', '.next', '.venv', 'target'];
async function ownFiles(path, main) {
  const where = [...OWN.map((f) => `:(glob)**/${f}`), ...GENERATED.map((d) => `:(exclude,glob)**/${d}/**`)];
  const found = lines(await run('git', ['-c', 'core.quotePath=false', 'ls-files', '--others', '--ignored', '--exclude-standard', '--', ...where], path));
  return found.filter((f) => {
    try {
      return !readFileSync(join(path, f)).equals(readFileSync(join(main, f)));
    } catch {
      return true; // it is not in the main folder, or a program has it open
    }
  });
}

const plain = (path) => path.replaceAll('\\', '/').toLowerCase();

// The worktrees that Orca knows, made by it or not. With Orca closed there are no chats to end.
async function readOrca(path) {
  try {
    const answer = JSON.parse(await run('orca', ['worktree', 'list', '--repo', `path:${path}`, '--json']));
    return new Set(answer.result.worktrees.map((w) => plain(w.path)));
  } catch {
    return new Set();
  }
}

// The columns of the board of issues, as { name: id }. GitHub has it in public preview: when
// it cannot be read, the rest of the watcher goes on, and `error` says why.
async function readBoard(gh, slug) {
  const [owner, name] = slug.split('/');
  const query = 'query=query($owner:String!,$name:String!){repository(owner:$owner,name:$name){planningStatuses(first:50){nodes{id name}}}}';
  try {
    const answer = await gh('api', 'graphql', '-f', query, '-f', `owner=${owner}`, '-f', `name=${name}`);
    return { board: Object.fromEntries(answer.data.repository.planningStatuses.nodes.map((s) => [s.name, s.id])) };
  } catch (error) {
    return { board: null, error: (error.stderr?.trim() || error.message).split('\n')[0] };
  }
}

export async function readWorktrees(path) {
  const orca = await readOrca(path);
  const blocks = (await run('git', ['worktree', 'list', '--porcelain'], path)).split('\n\n');
  const main = blocks[0].split('\n')[0].slice('worktree '.length); // git lists it first
  return Promise.all(
    blocks.map(async (block, index) => {
      const value = (key) => block.split('\n').find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
      const worktree = { path: value('worktree'), branch: value('branch')?.replace('refs/heads/', ''), main: index === 0, unsaved: [] };
      worktree.orca = orca.has(plain(worktree.path)) || plain(worktree.path).includes('/orca/workspaces/');
      if (!existsSync(worktree.path)) return { ...worktree, unsaved: ['the folder is missing'] };
      // The main entry of a bare repository has no files, and git refuses to look for changes there.
      if (block.split('\n').includes('bare')) return worktree;
      // By content: a file whose only change is its line endings does not count. On a branch with no
      // commit yet, such as after `git checkout --orphan`, there is no HEAD, and every tracked file is new.
      const [changed, untracked] = await Promise.all([
        run('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], worktree.path).then(
          async () => lines(await run('git', ['diff', 'HEAD', '--numstat'], worktree.path)).map((l) => l.split('\t')[2]),
          async () => lines(await run('git', ['ls-files'], worktree.path)),
        ),
        run('git', ['ls-files', '--others', '--exclude-standard'], worktree.path),
      ]);
      const found = [...changed, ...lines(untracked)];
      // The main folder is never deleted: its ignored files are in no danger, and are not counted.
      if (worktree.main) return { ...worktree, unsaved: [...new Set(found)] };
      // Notes that the skills leave for a later branch are ignored by git, and live only here.
      const notes = join(worktree.path, '.rr');
      const kept = existsSync(notes) ? readdirSync(notes).filter((f) => !['.gitignore', 'handoff.md'].includes(f)) : [];
      worktree.unsaved = [...new Set([...found, ...kept.map((f) => `.rr/${f}`), ...(await ownFiles(worktree.path, main))])];
      return worktree;
    }),
  );
}

// Where worktrees live: next to the repository, as <repository>-<name>, and in Orca's folder.
// A new folder is left alone: a worktree may be on its way into it. A relative path, such as ".",
// has no name and no parent of its own: it is resolved first.
export function readEmptyFolders(given, worktrees) {
  const path = resolve(given);
  const name = basename(path);
  const inside = (folder, keep) => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : []).filter((e) => e.isDirectory() && keep(e.name)).map((e) => join(folder, e.name));
  const known = new Set(worktrees.map((w) => w.path.toLowerCase()));
  return [...inside(dirname(path), (n) => n.startsWith(`${name}-`)), ...inside(join(homedir(), 'orca', 'workspaces', name), () => true)]
    .filter((folder) => readdirSync(folder).length === 0 && Date.now() - statSync(folder).mtimeMs > 10 * 60 * 1000)
    .map((folder) => folder.replaceAll('\\', '/'))
    .filter((folder) => !known.has(folder.toLowerCase()));
}

// With `mayBeStale`, a fetch that fails, such as while the watcher fetches the same repository, leaves
// the branches as they were.
export async function readFacts(given, me, { mayBeStale = false } = {}) {
  const path = resolve(given); // the commands it decides run from other folders
  const gh = async (...args) => JSON.parse(await run('gh', args, path));
  let fresh = true;
  await run('git', ['fetch', '--quiet', '--prune'], path).catch((error) => {
    if (!mayBeStale) throw error;
    fresh = false;
  });
  const info = await gh('repo', 'view', '--json', 'nameWithOwner,defaultBranchRef');
  const repo = { path: path.replaceAll('\\', '/'), slug: info.nameWithOwner, defaultBranch: info.defaultBranchRef.name };
  const [issues, { board, error: boardError }, open, merged, worktrees, refs, contained] = await Promise.all([
    gh('api', '--paginate', '--slurp', `repos/${repo.slug}/issues?state=open&per_page=100`),
    readBoard(gh, repo.slug),
    gh('pr', 'list', '--state', 'open', '--limit', '50', '--json', 'number,title,author,headRefName,headRefOid,isDraft,isCrossRepository,mergeable,comments,statusCheckRollup,updatedAt'),
    gh('pr', 'list', '--state', 'merged', '--limit', '50', '--json', 'number,author,headRefName,headRefOid,isCrossRepository'),
    readWorktrees(path),
    run('git', ['for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads'], path),
    run('git', ['branch', '--format=%(refname:short)', '--merged', `origin/${repo.defaultBranch}`], path),
  ]);
  const inMain = new Set(lines(contained));
  return {
    me,
    repo,
    fresh,
    board,
    boardError,
    worktrees,
    emptyFolders: readEmptyFolders(path, worktrees),
    openIssues: issues
      .flat()
      .filter((i) => !i.pull_request) // GitHub lists them together
      .map((i) => ({ id: i.node_id, number: i.number, title: i.title, body: i.body ?? '', author: i.user?.login, labels: i.labels.map((l) => l.name), column: i.status?.name })),
    openPulls: open.map((p) => ({
      number: p.number,
      title: p.title,
      author: p.author.login,
      branch: p.headRefName,
      commit: p.headRefOid,
      draft: p.isDraft,
      fork: p.isCrossRepository,
      mergeable: p.mergeable,
      checks: p.statusCheckRollup ?? [],
      quietMinutes: (Date.now() - Date.parse(p.updatedAt)) / 60000,
      audits: p.comments.filter((c) => c.author?.login === me && /^## audit-pr: /m.test(c.body)).length,
      suggestions: openSuggestions(p.comments.filter((c) => c.author?.login === me).map((c) => c.body), p.headRefOid),
    })),
    mergedPulls: merged.map((p) => ({ number: p.number, author: p.author.login, branch: p.headRefName, commit: p.headRefOid, fork: p.isCrossRepository })),
    branches: lines(refs).map((l) => {
      const [name, commit] = l.split(' ');
      return { name, commit, merged: inMain.has(name) };
    }),
  };
}

export const login = () => run('gh', ['api', 'user', '--jq', '.login']);
