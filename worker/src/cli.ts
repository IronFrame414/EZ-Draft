// EZD-1104b (Settled "Commands"): the worker's command line. Run from the worker folder with Node 22, which runs
// the TypeScript source as it is (pnpm --filter @ezdraft/worker worker <command>):
//   connect <token> --url <app origin> [--name <name>]  trade the one-time token from Settings > Render models for
//                                                        this computer's key; the name defaults to the host name
//   run                                                  heartbeat, claim and render until stopped (Ctrl+C)
// EZD-3142: `connect ... --blender <path>` saves the Blender program's full path (kept on a later connect without it).
// With a path, `run` first asks that program for its version; when it is not the pinned one (blender-version.ts), or
// there is no program there, it logs why and stops before any heartbeat or claim. Without a path it runs the stub.
// The key is saved in the home folder with owner-only permissions and never printed.
// EZD-3148: `verify-blender <blender path> [--out <folder>]` renders the fixed scenes of worker/scenes with that program
// and prints one line per scene (verify-blender.ts); it reads no settings and never contacts the server.
import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createWorkerClient, WorkerHttpError, type Fetch } from './client.ts';
import { createBlenderRunner } from './blender-runner.ts';
import { checkBlender } from './blender-version.ts';
import { appOrigin, BLENDER_EXAMPLE_PATH, blenderPath, configPath, loadConfig, saveConfig } from './config.ts';
import { WORKER_VERSION } from './index.ts';
import { consoleLogger, say, sayError, type Logger } from './logger.ts';
import { createWorkerLoop } from './loop.ts';
import { flushWorkerSentry, initWorkerSentry, reportWorkerError } from './sentry.ts';
import type { Runner } from './runner.ts';
import { createStubRunner } from './stub-runner.ts';
import { verifyBlender } from './verify-blender.ts';

export const USAGE = [
  'Usage:',
  '  connect <token> --url <app address> [--name <name>] [--blender <path>]',
  '  run',
  '  verify-blender <Blender path> [--out <folder>]',
].join('\n');

export const MESSAGES = {
  badUrl: 'Enter the app address, for example https://ezdraft.ezcontractorbinder.com',
  badToken: 'That token is not valid or has expired. Make a new one on Settings > Render models.',
  tooMany: 'Too many tries. Wait a few minutes and try again.',
  unreachable: "Couldn't reach the server. Try again.",
  connected: (name: string) => `Connected as ${name}. Start the worker with: run`,
  notConnected:
    'This computer is not connected. Run connect with the token from Settings > Render models.',
  running: (name: string, runner: string) => `Worker ${name} is running (runner ${runner}). Press Ctrl+C to stop.`,
  stopped: 'Worker stopped.',
  badBlender: `Enter the full path of the Blender program, for example ${BLENDER_EXAMPLE_PATH}`,
  badBlenderSetting: `The Blender path in the worker's settings is not a full path. Connect again with --blender ${BLENDER_EXAMPLE_PATH} (or where Blender is). The worker did not start.`,
} as const;

const NAME_MAX = 80;

export type CliDeps = {
  home?: string;
  fetch?: Fetch;
  log?: Logger;
  /** Stops a running worker when aborted, as Ctrl+C does (tests). */
  signal?: AbortSignal;
  /** EZD-3148: where verify-blender makes its temporary job folders, and where its lines go (tests). */
  tmpRoot?: string;
  print?: (line: string) => void;
};

const VALUE_OPTIONS = new Set(['--url', '--name', '--blender']);

// EZD-2080: a token is 43 characters of A-Z a-z 0-9 _ - (app/src/server/renders/worker.ts), so one token in 64
// starts with '-', which parseArgs reads as an option and throws on. A word shaped like a token that is not the value
// of --url or --name is taken out as the token before the options are parsed.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function splitToken(args: string[]): { token: string | null; rest: string[] } {
  for (let i = 0; i < args.length; i++) {
    const word = args[i]!;
    if (VALUE_OPTIONS.has(word)) {
      i++;
      continue;
    }
    if (TOKEN_SHAPE.test(word)) return { token: word, rest: [...args.slice(0, i), ...args.slice(i + 1)] };
  }
  return { token: null, rest: args };
}

export async function connect(args: string[], deps: CliDeps = {}): Promise<number> {
  const split = splitToken(args);
  let parsed;
  try {
    parsed = parseArgs({
      args: split.rest,
      allowPositionals: true,
      options: { url: { type: 'string' }, name: { type: 'string' }, blender: { type: 'string' } },
    });
  } catch {
    sayError(USAGE);
    return 2;
  }
  const { values } = parsed;
  const positionals = split.token === null ? parsed.positionals : [split.token, ...parsed.positionals];
  const token = positionals[0];
  if (!token || positionals.length > 1) {
    sayError(USAGE);
    return 2;
  }
  const url = values.url ? appOrigin(values.url) : null;
  if (url === null) {
    sayError(MESSAGES.badUrl);
    return 2;
  }
  const blender = values.blender === undefined ? undefined : blenderPath(values.blender);
  if (blender === null) {
    sayError(MESSAGES.badBlender);
    return 2;
  }
  const name = (values.name ?? hostname()).trim().slice(0, NAME_MAX) || 'Render worker';
  const client = createWorkerClient({ url, fetch: deps.fetch });
  let key: string;
  try {
    key = (await client.exchange(token, name)).key;
  } catch (e) {
    if (e instanceof WorkerHttpError && (e.status === 401 || e.status === 400)) sayError(MESSAGES.badToken);
    else if (e instanceof WorkerHttpError && e.status === 429) sayError(MESSAGES.tooMany);
    else sayError(MESSAGES.unreachable);
    return 1;
  }
  // A Blender path saved by an earlier connect stays unless a new one is given.
  const kept = blender ?? (await loadConfig(configPath(deps.home)))?.blender;
  await saveConfig({ url, name, key, ...(kept !== undefined ? { blender: kept } : {}) }, configPath(deps.home));
  say(MESSAGES.connected(name));
  return 0;
}

export async function run(deps: CliDeps = {}): Promise<number> {
  const config = await loadConfig(configPath(deps.home));
  if (config === null) {
    sayError(MESSAGES.notConnected);
    return 1;
  }
  const log = deps.log ?? consoleLogger;
  let runner: Runner;
  if (config.blender === undefined) {
    runner = createStubRunner();
  } else {
    const program = blenderPath(config.blender);
    if (program === null) {
      log.error(MESSAGES.badBlenderSetting);
      return 1;
    }
    const check = await checkBlender(program);
    if (!check.ok) {
      log.error(check.message);
      return 1;
    }
    runner = createBlenderRunner({ program, log });
  }
  initWorkerSentry(config.url, WORKER_VERSION);
  const loop = createWorkerLoop({
    client: createWorkerClient({ url: config.url, key: config.key, fetch: deps.fetch }),
    runner,
    version: WORKER_VERSION,
    log,
    report: reportWorkerError,
  });
  const stop = () => loop.stop();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  deps.signal?.addEventListener('abort', stop, { once: true });
  log.info(MESSAGES.running(config.name, runner.name));
  const reason = await (deps.signal?.aborted ? Promise.resolve('stopped' as const) : loop.run());
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  await loop.idle();
  await flushWorkerSentry();
  log.info(MESSAGES.stopped);
  return reason === 'key_revoked' ? 1 : 0;
}

/** EZD-3148: render the fixed scenes with the Blender at the path given; exit 1 only when a scene failed. */
export async function verify(args: string[], deps: Pick<CliDeps, 'tmpRoot' | 'print'> = {}): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { out: { type: 'string' } } });
  } catch {
    sayError(USAGE);
    return 2;
  }
  const [given, ...extra] = parsed.positionals;
  if (given === undefined || extra.length > 0) {
    sayError(USAGE);
    return 2;
  }
  const program = blenderPath(given);
  const out = parsed.values.out === undefined ? undefined : resolve(parsed.values.out);
  if (program === null) {
    sayError(MESSAGES.badBlender);
    return 2;
  }
  const report = await verifyBlender({ program, outDir: out, tmpRoot: deps.tmpRoot, print: deps.print ?? say });
  return report.exitCode;
}

export async function main(argv: string[], deps: CliDeps = {}): Promise<number> {
  const [command, ...rest] = argv;
  if (command === '--version' || command === 'version') {
    say(WORKER_VERSION);
    return 0;
  }
  if (command === 'connect') return connect(rest, deps);
  if (command === 'run' && rest.length === 0) return run(deps);
  if (command === 'verify-blender') return verify(rest, deps);
  sayError(USAGE);
  return 2;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
