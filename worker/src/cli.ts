// EZD-1104b (Settled "Commands"): the worker's command line. Run from the worker folder with Node 22, which runs
// the TypeScript source as it is (pnpm --filter @ezdraft/worker worker <command>):
//   connect <token> --url <app origin> [--name <name>]  trade the one-time token from Settings > Render models for
//                                                        this computer's key; the name defaults to the host name
//   run                                                  heartbeat, claim and render until stopped (Ctrl+C)
// The key is saved in the home folder with owner-only permissions and never printed.
import { hostname } from 'node:os';
import { parseArgs } from 'node:util';
import { createWorkerClient, WorkerHttpError, type Fetch } from './client.ts';
import { appOrigin, configPath, loadConfig, saveConfig } from './config.ts';
import { WORKER_VERSION } from './index.ts';
import { consoleLogger, say, sayError, type Logger } from './logger.ts';
import { createWorkerLoop } from './loop.ts';
import { flushWorkerSentry, initWorkerSentry, reportWorkerError } from './sentry.ts';
import { createStubRunner } from './stub-runner.ts';

export const USAGE = [
  'Usage:',
  '  connect <token> --url <app address> [--name <name>]',
  '  run',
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
} as const;

const NAME_MAX = 80;

export type CliDeps = { home?: string; fetch?: Fetch; log?: Logger };

// EZD-2080: a token is 43 characters of A-Z a-z 0-9 _ - (app/src/server/renders/worker.ts), so one token in 64
// starts with '-', which parseArgs reads as an option and throws on. A word shaped like a token that is not the value
// of --url or --name is taken out as the token before the options are parsed.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function splitToken(args: string[]): { token: string | null; rest: string[] } {
  for (let i = 0; i < args.length; i++) {
    const word = args[i]!;
    if (word === '--url' || word === '--name') {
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
      options: { url: { type: 'string' }, name: { type: 'string' } },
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
  await saveConfig({ url, name, key }, configPath(deps.home));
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
  initWorkerSentry(config.url, WORKER_VERSION);
  const runner = createStubRunner();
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
  log.info(MESSAGES.running(config.name, runner.name));
  const reason = await loop.run();
  await loop.idle();
  await flushWorkerSentry();
  log.info(MESSAGES.stopped);
  return reason === 'key_revoked' ? 1 : 0;
}

export async function main(argv: string[], deps: CliDeps = {}): Promise<number> {
  const [command, ...rest] = argv;
  if (command === '--version' || command === 'version') {
    say(WORKER_VERSION);
    return 0;
  }
  if (command === 'connect') return connect(rest, deps);
  if (command === 'run' && rest.length === 0) return run(deps);
  sayError(USAGE);
  return 2;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
