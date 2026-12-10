// EZD-2080 (found by the gate: e2e/local-worker.spec.ts AC-EZD-1104b-1 failed when the one-time token began with '-').
// EZD-1104b (Settled "Commands": `connect <token> --url <app address> [--name <name>]`): a token is 43 characters of
// A-Z a-z 0-9 _ - (app/src/server/renders/worker.ts SECRET), so it may start with '-'. connect takes such a token as
// the token, not as an option.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connect, splitToken } from './cli.ts';
import type { Fetch } from './client.ts';

const DASH_TOKEN = '-' + 'A'.repeat(20) + '_-' + 'b'.repeat(20);
const PLAIN_TOKEN = 'A'.repeat(21) + '_-' + 'b'.repeat(20);
const KEY = 'k'.repeat(43);

describe('EZD-2080 worker connect with a token that starts with a dash', () => {
  let home = '';
  let bodies: unknown[] = [];
  const fetchStub = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ key: KEY, workerId: 'w1', company: 'Co' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as Fetch;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'ezd-worker-cli-'));
    bodies = [];
  });
  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it('the tokens are 43 characters and one starts with a dash', () => {
    expect(DASH_TOKEN).toMatch(/^-[A-Za-z0-9_-]{42}$/);
    expect(PLAIN_TOKEN).toMatch(/^[A-Za-z0-9_][A-Za-z0-9_-]{42}$/);
  });

  for (const [label, args] of [
    ['first', [DASH_TOKEN, '--url', 'http://127.0.0.1:3000', '--name', 'Office workstation']],
    ['last', ['--url', 'http://127.0.0.1:3000', '--name', 'Office workstation', DASH_TOKEN]],
  ] as const) {
    it(`connect exits 0 and sends the dash token when it comes ${label}`, async () => {
      expect(await connect([...args], { home, fetch: fetchStub })).toBe(0);
      expect(bodies).toEqual([{ token: DASH_TOKEN, name: 'Office workstation' }]);
      const saved = JSON.parse(await readFile(path.join(home, '.ezdraft-worker.json'), 'utf8')) as { key: string };
      expect(saved.key).toBe(KEY);
    });
  }

  it('a token that does not start with a dash connects as before', async () => {
    expect(await connect([PLAIN_TOKEN, '--url', 'http://127.0.0.1:3000'], { home, fetch: fetchStub })).toBe(0);
    expect((bodies[0] as { token: string }).token).toBe(PLAIN_TOKEN);
  });

  it('a name shaped like a token stays the name', () => {
    expect(splitToken(['--name', DASH_TOKEN, PLAIN_TOKEN, '--url', 'u'])).toEqual({
      token: PLAIN_TOKEN,
      rest: ['--name', DASH_TOKEN, '--url', 'u'],
    });
  });

  it('no token, two tokens or an unknown option answers usage with exit 2 and calls nothing', async () => {
    expect(await connect(['--url', 'http://127.0.0.1:3000'], { home, fetch: fetchStub })).toBe(2);
    expect(await connect([PLAIN_TOKEN, 'extra', '--url', 'http://127.0.0.1:3000'], { home, fetch: fetchStub })).toBe(2);
    expect(await connect([PLAIN_TOKEN, '--nope', '--url', 'http://127.0.0.1:3000'], { home, fetch: fetchStub })).toBe(2);
    expect(bodies).toEqual([]);
  });
});
