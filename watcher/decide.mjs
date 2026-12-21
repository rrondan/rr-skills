// Decides what comes next for one repository. It reads nothing and changes nothing: the
// same facts always give the same actions. Each action has `what`, for a person, and
// `commands`, each a program and its arguments; one with no commands is only a notice. One with
// a `key` must run once for that key: the facts do not show at once that it was started.

const AUDIT = 'audit-pr';
const MAX_AUDITS = 2;
// GitHub shows the checks of a push within seconds. A pull request whose files the workflows
// ignore, such as documents, never gets any.
const CI_MAY_COME = 3; // minutes
// The columns of the repository's board of issues.
const READY = 'Todo';
const STARTED = 'In progress';
const BUSY = [STARTED, 'In review'];
const MOVE = 'query=mutation($issue:ID!,$status:ID!){setIssueStatus(input:{issueId:$issue,statusId:$status}){clientMutationId}}';

export function ciState(checks) {
  const states = checks
    .filter((c) => (c.name ?? c.context) !== AUDIT)
    .map((c) => {
      if (c.status && c.status !== 'COMPLETED') return 'pending';
      const result = c.conclusion || c.state;
      if (['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(result)) return 'pass';
      // audit-pr waits for a cancelled check too.
      if (['PENDING', 'EXPECTED', 'CANCELLED', 'STALE'].includes(result)) return 'pending';
      return 'fail';
    });
  if (states.includes('fail')) return 'fail';
  if (states.includes('pending')) return 'pending';
  return states.length ? 'pass' : 'none';
}

// How many suggestions of the audit of this commit nobody has answered. The formats are those
// of audit-pr and fix-pr: a verdict, whose suggestions are a number and a bold title, and a later
// comment whose first line answers that commit, which it may write short.
const ANSWER = /^## Answer to the audit of `([0-9a-f]{7,40})`/;
export function openSuggestions(comments, commit) {
  const bodies = comments.map((c) => c.replaceAll('\r', '').trimStart());
  const verdict = bodies.findLastIndex((b) => /^## audit-pr: /m.test(b) && b.includes(`- Commit: \`${commit}\``));
  if (verdict < 0) return 0;
  const answers = bodies.slice(verdict + 1).map((b) => ANSWER.exec(b)?.[1]);
  if (answers.some((sha) => sha && commit.startsWith(sha))) return 0;
  const section = bodies[verdict].split(/^## /m).find((s) => s.startsWith('Suggestions\n')) ?? '';
  return section.match(/^\d+\. \*\*/gm)?.length ?? 0;
}

const agent = (path, prompt) => ['orca', 'agent', 'launch', '--agent', 'claude', '--worktree', `path:${path}`, '--prompt', prompt];

function forIssue(issue, { repo, board }) {
  const labels = issue.labels;
  const notice = (what) => ({ kind: 'notice', what: `#${issue.number}: ${what}`, commands: [] });
  if (labels.includes('needs-owner')) return notice(`it is in ${READY} and also waits for you: remove the label "needs-owner", or move it back`);
  const spec = labels.includes('spec');
  if (spec === labels.includes('quick-change')) return notice(`it is in ${READY} and needs exactly one of the labels "spec" and "quick-change"`);

  let prompt = `/rr-dev:quick-change ${issue.number}`;
  if (spec) {
    const name = /\/rr-dev:write-spec ([a-z0-9]+(?:-[a-z0-9]+)*)/.exec(issue.body)?.[1];
    if (!name) return notice('its text does not name the spec: add "/rr-dev:write-spec <feature>"');
    prompt = `/rr-dev:write-spec ${name}`;
  }
  return {
    kind: 'start',
    what: `#${issue.number} is in ${READY}: start ${prompt}`,
    commands: [
      ['gh', 'api', 'graphql', '-f', MOVE, '-f', `issue=${issue.id}`, '-f', `status=${board[STARTED]}`],
      [
        ...['orca', 'worktree', 'create', '--repo', `path:${repo.path}`, '--name', `issue-${issue.number}`, '--issue', `${issue.number}`],
        ...['--no-parent', '--base-branch', `origin/${repo.defaultBranch}`, '--setup', 'run', '--agent', 'claude', '--prompt', prompt],
      ],
    ],
  };
}

function forPull(pr, facts) {
  const { repo, worktrees } = facts;
  const notice = (what) => ({ kind: 'notice', what: `PR #${pr.number}: ${what}`, commands: [] });
  const path = worktrees.find((w) => w.branch === pr.branch)?.path;
  const audit = pr.checks.find((c) => c.context === AUDIT)?.state;

  if (pr.mergeable === 'CONFLICTING') return notice(`it has conflicts with ${repo.defaultBranch}`);
  if (audit === 'SUCCESS') {
    const open = pr.suggestions ? `. First answer its chat about the suggestions (${pr.suggestions}): merging closes that chat` : '';
    return notice(`the audit of its last commit does not block: you can merge it${open}`);
  }
  if (audit === 'FAILURE' || audit === 'ERROR') {
    if (!path) return notice(`the audit blocks, and no worktree has its branch: run /rr-dev:fix-pr ${pr.number} on it`);
    return { kind: 'fix', key: `fix #${pr.number} ${pr.commit}`, what: `PR #${pr.number}: the audit blocks, start fix-pr, which asks before changing anything`, commands: [agent(path, `/rr-dev:fix-pr ${pr.number}`)] };
  }
  const ci = ciState(pr.checks);
  if (ci === 'fail') return notice('its CI fails');
  if (ci === 'pending') return null;
  // Just after a push there are no checks yet, and that looks like a repository with no CI.
  if (ci === 'none' && pr.quietMinutes < CI_MAY_COME) return null;
  if (pr.audits >= MAX_AUDITS) return notice(`it was already audited ${pr.audits} times: run /rr-dev:audit-pr ${pr.number} yourself if you want another`);
  const why = ci === 'none' ? 'it has no CI' : 'its CI finished';
  return { kind: 'audit', key: `audit #${pr.number} ${pr.commit}`, what: `PR #${pr.number}: ${why}, start the audit`, commands: [agent(path ?? repo.path, `/rr-dev:audit-pr ${pr.number}`)] };
}

function forMerged(pr, facts) {
  const { repo, branches, worktrees, openPulls } = facts;
  const local = branches.find((b) => b.name === pr.branch);
  if (!local || pr.branch === repo.defaultBranch || openPulls.some((p) => p.branch === pr.branch)) return null;
  const notice = (what) => ({ kind: 'notice', what: `PR #${pr.number} is merged, but ${what}`, commands: [] });
  if (local.commit !== pr.commit) return notice(`the local branch ${pr.branch} is not at its last commit: look at it before deleting it`);

  const commands = [];
  const worktree = worktrees.find((w) => w.branch === pr.branch);
  if (worktree) {
    if (worktree.main) return notice(`the main folder is still on ${pr.branch}: switch it to ${repo.defaultBranch}`);
    if (worktree.unsaved.length) return notice(`its worktree has unsaved work (${worktree.unsaved.join(', ')}): ${worktree.path}`);
    // Nothing unsaved was found, so --force only drops line endings and ignored files.
    commands.push(
      // Orca also ends the chats open in it. Without that, they keep the folder.
      worktree.orca
        ? ['orca', 'worktree', 'rm', '--worktree', `path:${worktree.path}`, '--force']
        : ['git', '-C', repo.path, 'worktree', 'remove', '--force', worktree.path],
    );
  }
  commands.push(['git', '-C', repo.path, 'branch', '-D', pr.branch]);
  return { kind: 'clean', what: `PR #${pr.number} is merged: delete ${worktree ? 'its worktree and ' : ''}the local branch ${pr.branch}`, commands };
}

// Orca makes a branch with the worktree of an issue, and the skill makes its own.
function forLeftover(branch, facts) {
  const number = Number(/(?:^|\/)issue-(\d+)$/.exec(branch.name)?.[1]);
  if (!number || !branch.merged) return null;
  if (facts.openIssues.some((i) => i.number === number)) return null;
  if (facts.worktrees.some((w) => w.branch === branch.name)) return null;
  return {
    kind: 'clean',
    what: `#${number} is closed: delete the empty branch ${branch.name} that Orca made`,
    commands: [['git', '-C', facts.repo.path, 'branch', '-d', branch.name]],
  };
}

// Windows does not delete a folder that a program has open: git forgets the worktree, and
// its empty folder stays.
const forEmptyFolder = (path) => ({
  kind: 'clean',
  what: `delete the empty folder ${path}, left by a deleted worktree`,
  commands: [['rmdir', path]],
});

export function decide(facts) {
  const { me, openIssues, openPulls, mergedPulls, branches, emptyFolders } = facts;
  const mine = (item) => item.author === me;
  const actions = [];

  for (const pr of openPulls.filter((p) => mine(p) && !p.fork && !p.draft)) actions.push(forPull(pr, facts));
  for (const pr of mergedPulls.filter((p) => mine(p) && !p.fork)) actions.push(forMerged(pr, facts));
  for (const branch of branches) actions.push(forLeftover(branch, facts));
  for (const path of emptyFolders) actions.push(forEmptyFolder(path));

  let noBoard;
  if (!facts.board) noBoard = 'the board of issues cannot be read, and the log says why';
  else if (!facts.board[READY] || !facts.board[STARTED]) noBoard = `the board of issues has no columns "${READY}" and "${STARTED}"`;
  else if (openIssues.length && openIssues.every((i) => !i.column)) noBoard = 'the board of issues can be read, but no open issue has a column';
  if (noBoard) return [...actions, { kind: 'notice', what: `${noBoard}: no issue will start`, commands: [] }].filter(Boolean);
  const ready = openIssues.filter((i) => i.column === READY).sort((a, b) => a.number - b.number);
  for (const issue of ready.filter((i) => !mine(i))) {
    actions.push({ kind: 'notice', what: `#${issue.number} is in ${READY}, but ${issue.author} wrote it: start it yourself if you agree with it`, commands: [] });
  }
  const busy = openIssues.find((i) => BUSY.includes(i.column));
  const mineReady = ready.filter(mine);
  if (busy) {
    if (mineReady.length) actions.push({ kind: 'notice', what: `${mineReady.map((i) => `#${i.number}`).join(', ')} in ${READY}, waiting for #${busy.number} to finish`, commands: [] });
  } else {
    for (const issue of mineReady) {
      const action = forIssue(issue, facts);
      actions.push(action);
      if (action.kind === 'start') break; // one at a time
    }
  }
  return actions.filter(Boolean);
}
