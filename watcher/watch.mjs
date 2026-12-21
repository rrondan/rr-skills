#!/usr/bin/env node
// Says what comes next in each repository: what to start, audit, fix or clean.
// Without --run it is a simulation: it prints the commands and runs none of them.
//
//   node watcher/watch.mjs [--run] <path of a repository>...
import { resolve } from 'node:path';
import { act, trackFailure } from './act.mjs';
import { decide } from './decide.mjs';
import { login, readFacts, run } from './facts.mjs';
import { log, notify, openState, runCommand, tellStopped } from './machine.mjs';

const real = process.argv[2] === '--run';
const given = process.argv.slice(real ? 3 : 2);
if (!given.length || given.some((p) => p.startsWith('-'))) {
  console.error('usage: node watcher/watch.mjs [--run] <path of a repository>...');
  process.exit(1);
}
// A failed read is logged under its path: the full one, whatever was typed.
const paths = given.map((p) => resolve(p));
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

const me = login();
const results = await Promise.allSettled(paths.map(async (path) => readFacts(path, await me)));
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
