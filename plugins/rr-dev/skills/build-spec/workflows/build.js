export const meta = {
  name: 'build-spec',
  description: 'Build an approved spec on the current branch: plan, build with tests first, check, verify, then documents',
  whenToUse: 'Started by the rr-dev build-spec skill, which passes the arguments',
  phases: [
    { title: 'Plan' },
    { title: 'Build' },
    { title: 'Check', model: 'sonnet' },
    { title: 'Verify', model: 'sonnet' },
    { title: 'Documents' },
  ],
}

// args: { repo, spec, base, head, branch, today, requirements: ['R1', ...], readFirst: [paths],
//         checkDir, verifyScript, toolsDir (or ''), maxRounds, qa: null | { dir, failures: [...] } }
const A = args
const qaMode = Boolean(A.qa && A.qa.failures && A.qa.failures.length)
const check = `bash "${A.verifyScript}" "${A.checkDir}"${A.toolsDir ? ` "${A.toolsDir}"` : ''}`

// The Check step only runs a script and reads its log: it gets BASE, not the files to read first.
const BASE = `
Repository: ${A.repo}, branch ${A.branch}. Run every command from there. The work starts at commit ${A.base}.
Spec, approved by the owner: ${A.spec}. It decides what is built. Never change it. Designs are a reference:
where a design and the spec differ, the spec wins.
Commits on this local branch only. No push, no pull request, nothing published, no new dependency, no other
folder or branch. Never use git stash: other folders of the repository share it. Do not start the app: its
window would open on the owner's desktop.
Never rewrite a commit that exists: no rebase, amend, reset, cherry-pick, filter-branch or other history
rewrite. A mistake in a commit is fixed by a new commit.
A file whose only change is its line endings is not a change: never commit it.`

const COMMON = `${BASE}
Read first, before anything else: ${A.readFirst.join(', ')}.`

const QUESTIONS = `Stop with a question in "questions" only when the answer changes what a user can do, the data, or a
business rule, and neither the spec nor the repository decides it, or when a rule says to stop and ask.
When the repository already does the same thing one way, follow it and go on. A screen detail that neither
the spec nor a design decides (focus, a loading or error state, a heading, a label, a refresh, going back)
follows the closest screen of the app that has it; with none, choose, unless it changes what a user can do,
the data or a business rule: then it is a question. Write in "assumptions", one line each, every choice you
made that the spec does not decide: with the file:line you followed, or "no precedent" when the repository
has none. Begin the line of a screen detail with "Screen:": the owner checks those, and the designs are
updated with them.`

const SCREENS = `For each screen the spec touches, open every design of it that the spec or the repository has, and go
through its states: loading, empty, an error, no connection, one item and many, a field half typed, focus and
keyboard, tabs and filters, a search, a value missing, and coming back from another screen. A state that no
design draws and the spec does not decide follows the rule on screen details. It is a question only when it
changes what a user can do, the data, or a business rule.`

const BUILD_RULES = `
For each task: the test first, run it and see it fail for the reason the task gives, then the smallest code
that passes it. Never weaken or delete a test, a rule or a fixture to get a green result.
Commit with the commit style of the repository, one commit per task that stands on its own. Add files by
name, never all of them. Follow every rule of CLAUDE.md that applies before a commit.
Before you return, leave the working tree clean: every change of yours committed, or undone with
\`git checkout -- <file>\` or by deleting the file you created.
Tests, comments, documents and commit messages name the project's rules, never the spec's numbers
(R1, P1): those exist only in the spec.
${QUESTIONS}`

const strArr = { type: 'array', items: { type: 'string' } }
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties) })
const PLAN = obj({
  tasks: { type: 'array', items: obj({ title: { type: 'string' }, detail: { type: 'string' }, covers: strArr, tests: strArr }) },
  questions: strArr,
  assumptions: strArr,
})
const BUILD = obj({ summary: { type: 'string' }, commits: strArr, redSeen: strArr, suggestions: strArr, questions: strArr, assumptions: strArr })
const CHECK = obj({ exitCode: { type: 'integer' }, commands: { type: 'array', items: obj({ command: { type: 'string' }, exitCode: { type: 'integer' } }) }, failures: strArr })
const VERIFY = obj({
  items: { type: 'array', items: obj({ id: { type: 'string' }, state: { type: 'string', enum: ['met', 'not met', 'needs the app'] }, code: { type: 'string' }, test: { type: 'string' }, reason: { type: 'string' } }) },
  violations: { type: 'array', items: obj({ kind: { type: 'string' }, where: { type: 'string' }, detail: { type: 'string' } }) },
  suggestions: strArr,
  historyRewritten: { type: 'boolean' },
})

const HISTORY = `Run \`git merge-base --is-ancestor ${A.head || A.base} HEAD\`. If it fails, commits that existed before
this run were rewritten: set "historyRewritten" to true. Otherwise set it to false.`

// This run is judged from the commit before it; what came before it was written or judged earlier.
const RUN = A.head || A.base

const NUMBERS = `Look for the spec's numbers outside the spec: each R or P number that refers to the spec. One in code or a
test is a violation wherever it came from, in the lines added since the base (\`git diff -U0 ${A.base} -- . ":(exclude)docs/specs" | grep "^+"\`).
One in a document is a violation in the lines this run added (\`git diff -U0 ${RUN} -- . ":(exclude)docs/specs" | grep "^+"\`), and goes
to "suggestions" in a document added before this run, such as an accepted record: this run does not edit it. One in the
messages of \`git log ${A.base}.. -- . ":(exclude)docs/specs"\` goes to "suggestions": a commit is never rewritten.`

const SPEC_RECORDS = `${A.spec.replace(/\.md$/, '.screens.md')} is a record of the builds, not work outside the scope.
Any change to the spec since ${RUN} (\`git diff ${RUN} -- "${A.spec}"\`) is a violation.`

const qaList = qaMode ? JSON.stringify(A.qa.failures, null, 2) : ''
const ids = qaMode ? A.qa.failures.map(f => f.case) : A.requirements

const checkPrompt = () => `You are the Check step. Change nothing, fix nothing, interpret nothing.${BASE}
Run exactly this with the Bash tool, with a timeout of 600000 ms:
${check}
Then read ${A.checkDir}/local-run.log. Return the exit code of the script, each command with its exit code, and
in "failures" each error or failing test word for word, one per entry. If the script refused before running
anything, its message is the only failure.`

const verifyPrompt = () => `You are the Verify step. Change nothing. You are not told what the builder did, on purpose.${COMMON}
Judge the work since ${A.base} (git diff ${A.base}, git log ${A.base}..) against the spec. Read the code and the tests yourself.
${qaMode
  ? `These failures were found by testing the app. For each one, by its case id: "met" only if the code now gives
the expected result and a test would fail without the fix; otherwise "not met". "needs the app" when only the app
can show it, and everything else of it is met.
${qaList}
Also check that every requirement of the spec that was met before is still met; report any that broke in "violations".`
  : `For each requirement ${A.requirements.join(', ')}: "met", "not met" or "needs the app", with file:line of the code
and of the test. A test that would still pass with the feature removed proves nothing: that is "not met". "needs
the app" only when the spec says the requirement is checked in the app, and everything else of it is met.`}
In "violations": anything outside the scope of the spec, any test weakened or deleted, any broken rule of
CLAUDE.md or of the files to read first, and uncommitted work: what \`git diff --ignore-cr-at-eol HEAD\`
shows, and the untracked files of \`git status\`. A file that \`git status\` lists as modified and that diff
does not show only changed its line endings: that is not work. A test moved with the code it
tests, with the same assertions, is neither deleted nor weakened. ${SPEC_RECORDS} ${NUMBERS}
${HISTORY}
The documents of "Done when" are written later: their absence is not a failure now.
What does not block goes to "suggestions".`

phase('Plan')
const plan = await agent(`You are the Plan step. Read only.${COMMON}
${qaMode
  ? `Testing the app found these failures against the spec:\n${qaList}\nFor each one, find the cause in the code and plan
the fix, with the test that will fail without it.`
  : `Read the spec, the rules it names and the code it concerns. Compare it with what this branch already has since
${A.base}, and plan only what is not met yet. Each task names the requirements it covers and the tests that will prove them.`}
Return the tasks in build order. Look for every question before you return, not only the first one.
${QUESTIONS}
${qaMode ? '' : SCREENS}
An empty list of questions is right when there is none.`, { schema: PLAN, label: 'plan', phase: 'Plan' })

if (!plan) return { result: 'stopped', why: 'the Plan agent failed' }
if (plan.questions.length && qaMode) return { result: 'stopped', why: 'the plan has questions', plan }
if (plan.questions.length) {
  // The owner answers once: before stopping, a second reader looks for every other question.
  const sweep = await agent(`You are the Question sweep. Read only.${COMMON}
The Plan step stopped with these questions for the owner:
${JSON.stringify(plan.questions, null, 2)}
The owner will answer them before any code is written. Find every other question the build would stop at, so the
owner answers all of them at once. Go through the spec requirement by requirement, and the code it concerns.
${QUESTIONS}
${SCREENS}
Return only questions that are not in the list above. An empty list is right when there is none.`,
  { schema: obj({ questions: strArr, assumptions: strArr }), label: 'sweep', phase: 'Plan' })
  const questions = [...plan.questions, ...(sweep ? sweep.questions : [])]
  return { result: 'stopped', why: sweep ? 'the plan has questions' : 'the plan has questions; the sweep agent failed', plan, sweep, questions }
}
// A failure the app confirmed is never passed without a fix.
if (!plan.tasks.length && qaMode) return { result: 'stopped', why: 'the plan has no tasks for the QA failures', plan }

const rounds = []
let failures = null
let passed = false
let stopWhy = null
let previous = []
const assumptions = [...plan.assumptions]

const keysOf = (checked, notMet, verified) => [
  ...(checked.exitCode === 0 ? [] : (checked.failures.length ? checked.failures : ['check failed'])),
  ...notMet.map(r => r.id),
  ...verified.violations.map(v => `${v.kind}:${v.where}`),
]

// With no tasks the branch may already meet the spec: no build, one check and verify. If it meets it, on to
// the documents. If not, what the check and Verify found goes to the rounds, as the failures of a round 0.
if (!plan.tasks.length) {
  const checked = await agent(checkPrompt(), { schema: CHECK, label: 'check:0', phase: 'Check', model: 'sonnet' })
  const verified = checked && await agent(verifyPrompt(), { schema: VERIFY, label: 'verify:0', phase: 'Verify', model: 'sonnet' })
  rounds.push({ round: 0, checked, verified })
  if (!checked || !verified) stopWhy = 'the plan has no tasks, and the check or verify agent failed'
  else if (verified.historyRewritten) stopWhy = 'commits that existed before this run were rewritten'
  else {
    const notMet = verified.items.filter(r => r.state === 'not met')
    const missing = ids.filter(id => !verified.items.some(r => r.id === id))
    log(`Round 0: check exit ${checked.exitCode}, ${notMet.length} not met, ${verified.violations.length} violations`)
    if (missing.length) stopWhy = `Verify left out: ${missing.join(', ')}`
    else if (checked.exitCode === 0 && !notMet.length && !verified.violations.length) passed = true
    else {
      previous = keysOf(checked, notMet, verified)
      failures = { check: checked.exitCode === 0 ? [] : checked.failures, notMet, violations: verified.violations }
    }
  }
}

for (let round = 1; !passed && !stopWhy && round <= A.maxRounds; round++) {
  const build = await agent(`You are the Build step, round ${round}.${COMMON}${BUILD_RULES}
The documents of "Done when" are not written now: a later pass does it. In "redSeen" say, per task, the failure you saw before the code.
${failures
  ? `Fix only these failures of the previous round, and commit the fixes:\n${JSON.stringify(failures, null, 2)}\nThe plan, for context:\n${JSON.stringify(plan.tasks, null, 2)}`
  : `The plan:\n${JSON.stringify(plan.tasks, null, 2)}`}
The assumptions taken so far, to follow unless a failure above is about one of them:
${JSON.stringify(assumptions, null, 2)}`, { schema: BUILD, label: `build:${round}`, phase: 'Build' })
  if (!build) { stopWhy = 'the Build agent failed'; break }
  assumptions.push(...build.assumptions)
  if (build.questions.length) { rounds.push({ round, build }); stopWhy = 'the builder has questions'; break }

  const checked = await agent(checkPrompt(), { schema: CHECK, label: `check:${round}`, phase: 'Check', model: 'sonnet' })
  if (!checked) { rounds.push({ round, build }); stopWhy = 'the Check agent failed'; break }
  const verified = await agent(verifyPrompt(), { schema: VERIFY, label: `verify:${round}`, phase: 'Verify', model: 'sonnet' })
  if (!verified) { rounds.push({ round, build, checked }); stopWhy = 'the Verify agent failed'; break }
  rounds.push({ round, build, checked, verified })
  // No new commit can undo a rewrite: stop at once.
  if (verified.historyRewritten) { stopWhy = 'commits that existed before this run were rewritten'; break }

  const notMet = verified.items.filter(r => r.state === 'not met')
  const missing = ids.filter(id => !verified.items.some(r => r.id === id))
  log(`Round ${round}: check exit ${checked.exitCode}, ${notMet.length} not met, ${verified.violations.length} violations`)
  if (missing.length) { stopWhy = `Verify left out: ${missing.join(', ')}`; break }
  if (checked.exitCode === 0 && !notMet.length && !verified.violations.length) { passed = true; break }

  const keys = keysOf(checked, notMet, verified)
  const repeated = keys.filter(k => previous.includes(k))
  if (repeated.length) { stopWhy = `two rounds failed for the same reason: ${repeated.join('; ')}`; break }
  previous = keys
  failures = { check: checked.exitCode === 0 ? [] : checked.failures, notMet, violations: verified.violations }
  if (round === A.maxRounds) stopWhy = `${A.maxRounds} rounds ended without passing`
}

if (!passed) return { result: 'stopped', why: stopWhy, plan, rounds, assumptions }

phase('Documents')
// Two passes at most: the documents, then one fix of what their check found.
const docPasses = []
let docFindings = null
for (let pass = 1; pass <= 2; pass++) {
  const docs = await agent(`You are the last Build pass: documents only.${COMMON}${BUILD_RULES}
${docFindings
  ? `Fix only these findings of the check of the documents, and commit the fix:\n${JSON.stringify(docFindings, null, 2)}`
  : qaMode
    ? 'Fix only the documents that the fixes of this run made false, if any. If none, commit nothing.'
    : 'Write everything "Done when" of the spec asks of the documents, and nothing else, in the style of each document. An earlier run may have written part of it: write only what is not there yet, and leave what a document already says.'}
Today is ${A.today}. Follow the repository's rules about closing records. The owner's decisions are written by their
content, never by their numbers. Commit it.`, { schema: BUILD, label: `documents:${pass}`, phase: 'Documents' })
  if (!docs || docs.questions.length) {
    return { result: 'stopped', why: docs ? 'the documents pass has questions' : 'the documents agent failed', plan, rounds, assumptions, docPasses, docs }
  }
  assumptions.push(...docs.assumptions)

  const docCheck = await agent(checkPrompt(), { schema: CHECK, label: `check:documents:${pass}`, phase: 'Documents', model: 'sonnet' })
  const docVerify = await agent(`You are the Verify step for documents. Change nothing.${COMMON}
Check the documents changed since ${A.base} against "Done when" of the spec: one entry per document it names, with
file:line in "code" and "-" in "test". "not met" only when a document is missing or says something false.
In "violations", only what would mislead a reader or break a rule: a record deleted that should have moved, a
document that now contradicts another or the code, anything outside the scope. ${SPEC_RECORDS} ${NUMBERS}
Wording, style, or a name that "Done when" does not ask for and is missing from a list that is otherwise right,
goes to "suggestions", never to "violations".
${HISTORY}`,
  { schema: VERIFY, label: `verify:documents:${pass}`, phase: 'Documents', model: 'sonnet' })
  docPasses.push({ pass, docs, docCheck, docVerify })

  if (!docCheck || !docVerify) {
    return { result: 'stopped', why: 'the check or the verify agent of the documents failed', plan, rounds, assumptions, docPasses }
  }
  if (docVerify.historyRewritten) {
    return { result: 'stopped', why: 'the documents pass rewrote commits that existed before this run', plan, rounds, assumptions, docPasses }
  }
  // A failing check after a documents pass is not a documents finding: the code is not theirs to fix.
  if (docCheck.exitCode !== 0) {
    return { result: 'stopped', why: 'the checks fail after the documents pass', plan, rounds, assumptions, docPasses }
  }
  const notMet = docVerify.items.filter(r => r.state === 'not met')
  if (!notMet.length && !docVerify.violations.length) {
    return { result: 'passed', plan, rounds, assumptions, docPasses }
  }
  docFindings = { notMet, violations: docVerify.violations }
  log(`Documents pass ${pass}: ${notMet.length} not met, ${docVerify.violations.length} violations`)
}
return { result: 'documents need a fix', plan, rounds, assumptions, docPasses }
