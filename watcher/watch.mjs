#!/usr/bin/env node
// Says what comes next in each repository: what to start, audit, fix or clean.
// Without --run it is a simulation: it prints the commands and runs none of them.
//
//   node watcher/watch.mjs [--run] <path of a repository>...
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { act, trackFailure } from './act.mjs';
import { decide, openSuggestions } from './decide.mjs';
import { log, notify, openState, runCommand, tellStopped } from './machine.mjs';

const run = async (tool, args, cwd) =>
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

async function readWorktrees(path) {
  const orca = await readOrca(path);
  const blocks = (await run('git', ['worktree', 'list', '--porcelain'], path)).split('\n\n');
  const main = blocks[0].split('\n')[0].slice('worktree '.length); // git lists it first
  return Promise.all(
    blocks.map(async (block, index) => {
      const value = (key) => block.split('\n').find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
      const worktree = { path: value('worktree'), branch: value('branch')?.replace('refs/heads/', ''), main: index === 0, unsaved: [] };
      worktree.orca = orca.has(plain(worktree.path)) || plain(worktree.path).includes('/orca/workspaces/');
      if (worktree.main) return worktree;
      if (!existsSync(worktree.path)) return { ...worktree, unsaved: ['the folder is missing'] };
      // By content: a file whose only change is its line endings does not count.
      const [changed, untracked] = await Promise.all([
        run('git', ['diff', 'HEAD', '--numstat'], worktree.path),
        run('git', ['ls-files', '--others', '--exclude-standard'], worktree.path),
      ]);
      // Notes that the skills leave for a later branch are ignored by git, and live only here.
      const notes = join(worktree.path, '.rr');
      const kept = existsSync(notes) ? readdirSync(notes).filter((f) => !['.gitignore', 'handoff.md'].includes(f)) : [];
      worktree.unsaved = [...new Set([...lines(changed).map((l) => l.split('\t')[2]), ...lines(untracked), ...kept.map((f) => `.rr/${f}`), ...(await ownFiles(worktree.path, main))])];
      return worktree;
    }),
  );
}

// Where worktrees live: next to the repository, as <repository>-<name>, and in Orca's folder.
// A new folder is left alone: a worktree may be on its way into it.
function readEmptyFolders(path, worktrees) {
  const name = basename(path);
  const inside = (folder, keep) => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : []).filter((e) => e.isDirectory() && keep(e.name)).map((e) => join(folder, e.name));
  const known = new Set(worktrees.map((w) => w.path.toLowerCase()));
  return [...inside(dirname(path), (n) => n.startsWith(`${name}-`)), ...inside(join(homedir(), 'orca', 'workspaces', name), () => true)]
    .filter((folder) => readdirSync(folder).length === 0 && Date.now() - statSync(folder).mtimeMs > 10 * 60 * 1000)
    .map((folder) => folder.replaceAll('\\', '/'))
    .filter((folder) => !known.has(folder.toLowerCase()));
}

async function readFacts(path, me) {
  const gh = async (...args) => JSON.parse(await run('gh', args, path));
  await run('git', ['fetch', '--quiet', '--prune'], path);
  const info = await gh('repo', 'view', '--json', 'nameWithOwner,defaultBranchRef');
  const repo = { path: path.replaceAll('\\', '/'), slug: info.nameWithOwner, defaultBranch: info.defaultBranchRef.name };
  const [issues, { board, error: boardError }, open, merged, worktrees, refs, contained] = await Promise.all([
    gh('api', '--paginate', '--slurp', `repos/${repo.slug}/issues?state=open&per_page=100`),
    readBoard(gh, repo.slug),
    gh('pr', 'list', '--state', 'open', '--limit', '50', '--json', 'number,author,headRefName,headRefOid,isDraft,isCrossRepository,mergeable,comments,statusCheckRollup,updatedAt'),
    gh('pr', 'list', '--state', 'merged', '--limit', '50', '--json', 'number,author,headRefName,headRefOid,isCrossRepository'),
    readWorktrees(path),
    run('git', ['for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads'], path),
    run('git', ['branch', '--format=%(refname:short)', '--merged', `origin/${repo.defaultBranch}`], path),
  ]);
  const inMain = new Set(lines(contained));
  return {
    me,
    repo,
    board,
    boardError,
    worktrees,
    emptyFolders: readEmptyFolders(path, worktrees),
    openIssues: issues
      .flat()
      .filter((i) => !i.pull_request) // GitHub lists them together
      .map((i) => ({ id: i.node_id, number: i.number, body: i.body ?? '', author: i.user?.login, labels: i.labels.map((l) => l.name), column: i.status?.name })),
    openPulls: open.map((p) => ({
      number: p.number,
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

const real = process.argv[2] === '--run';
const paths = process.argv.slice(real ? 3 : 2);
if (!paths.length || paths.some((p) => p.startsWith('-'))) {
  console.error('usage: node watcher/watch.mjs [--run] <path of a repository>...');
  process.exit(1);
}
// In the real mode nobody is looking at the screen.
if (real) {
  process.on('uncaughtException', (error) => {
    console.error(error);
    tellStopped(error);
    process.exit(1);
  });
}
const state = real ? await openState() : null;
if (real && !state) {
  console.log('Another run has not finished.');
  process.exit(0);
}
// Single quotes: the name of a branch may hold $( ) or a backtick, and somebody may paste this.
const quote = (word) => (/^[\w./:@=-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);
const show = (command) => command.map(quote).join(' ');
const orcaReady = async () => {
  try {
    return JSON.parse(await run('orca', ['status', '--json'])).result.runtime.reachable === true;
  } catch {
    return false;
  }
};

const login = run('gh', ['api', 'user', '--jq', '.login']);
const results = await Promise.allSettled(paths.map(async (path) => readFacts(path, await login)));
for (const [index, result] of results.entries()) {
  const name = result.value?.repo.slug ?? paths[index];
  console.log(`\n${name}`);
  if (result.status === 'rejected') {
    // One repository that cannot be read does not hide the others.
    const why = result.reason.stderr?.trim() || result.reason.message;
    console.log(`  ! could not be read: ${why}`);
    if (real) {
      log(`${name}: could not be read: ${why}`);
      trackFailure(paths[index], why, { state, notify });
    }
    process.exitCode = 1;
    continue;
  }
  const { boardError } = result.value;
  if (boardError) {
    console.log(`  ! the board of issues: ${boardError}`);
    if (real) log(`${name}: the board of issues: ${boardError}`);
  }
  const actions = decide(result.value);
  if (!actions.length) console.log('  nothing to do');
  if (real) {
    trackFailure(paths[index], null, { state, notify });
    const say = (text) => {
      console.log(`  ${text}`);
      log(`${name}: ${text}`);
    };
    await act(name, actions, { state, run: runCommand, notify, orcaReady, say, show });
    continue;
  }
  for (const action of actions) {
    console.log(`  ${action.commands.length ? 'WOULD' : 'TELL '}  ${action.what}`);
    for (const command of action.commands) console.log(`           $ ${show(command)}`);
  }
}
if (real) state.close();
else console.log('\nSimulation: nothing was run.');
