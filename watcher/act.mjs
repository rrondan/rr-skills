// Runs what decide() says. It starts each audit and each fix once for each commit, and tells
// each thing once while it stays true. Everything it touches comes in `tools`.

const FAILED_READS = 6; // half an hour, at one run every five minutes

export async function act(repo, actions, { state, run, notify, orcaReady, say, show }) {
  const before = new Set(state.told[repo]);
  const now = new Set();
  const tell = (text) => {
    if (now.has(text)) return;
    now.add(text);
    if (before.has(text)) return;
    say(text);
    notify(repo, text);
  };
  let orca; // asked at most once, and only when something needs it
  const needsOrca = (action) => action.commands.some(([program]) => program === 'orca');

  // What is deleted goes first: the facts it rests on were read a moment ago.
  for (const action of [...actions].sort((a, b) => (b.kind === 'clean') - (a.kind === 'clean'))) {
    if (action.kind === 'notice') {
      tell(action.what);
      continue;
    }
    const key = action.key && `${repo} ${action.key}`;
    if (key && state.started[key]) continue;
    if (needsOrca(action) && !(orca ??= await orcaReady())) {
      tell(`Orca is closed, and this waits for it: ${action.what}`);
      continue;
    }
    // Written before it starts: after a lost answer, nobody knows whether the agent is running.
    if (key) {
      state.started[key] = new Date().toISOString();
      state.save();
    }
    let current;
    try {
      for (current of action.commands) await run(current);
      say(`done: ${action.what}`);
      if (action.kind !== 'clean') notify(repo, action.what);
    } catch (error) {
      const why = (error.stderr?.trim() || error.message).split('\n')[0];
      say(`failed: ${show(current)}: ${why}`);
      let next = 'It will not be tried again: look in Orca, and start it yourself.';
      if (action.kind === 'clean') next = 'It will be tried again: if a chat or a terminal is open in that folder, close it.';
      // A start moves the issue first. Until that works, the issue is still waiting; after it, the
      // issue holds the queue.
      if (action.kind === 'start') {
        next =
          current === action.commands[0]
            ? 'It will be tried again.'
            : 'The issue is already in In progress, and no other one starts while it is there. Look in Orca: if no chat is working on it, move it back to Todo to try again.';
      }
      tell(`Failed: ${action.what}. ${next}`);
    }
  }
  state.told[repo] = [...now];
  state.save();
}

export function trackFailure(path, why, { state, notify }) {
  state.failures[path] = why ? (state.failures[path] ?? 0) + 1 : 0;
  if (state.failures[path] === FAILED_READS) notify(path, `It has not been possible to read it for half an hour: ${why.split('\n')[0]}`);
  state.save();
}
