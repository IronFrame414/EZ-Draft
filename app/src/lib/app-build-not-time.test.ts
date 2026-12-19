// EZD-2167 (external security audit 2026-12-17 X7; AC-EZD-2167-1): no browser file names the deploy time or the
// full git commit. Expected values: the audit (the live chunk held the build time in Unix seconds, 1797468825, and
// the 40-hex commit); the build number scheme recorded in vault/build/assumptions/EZD-2167.md (2,000,000,000 plus
// whole minutes since 2026-12-19 00:00 UTC, so it stays above every older Unix-seconds build); D-Build (Q-0626:
// one number per build, ^[1-9][0-9]{0,14}$, a later build is a higher number).
// AC-EZD-2167-3 (the gate passes): the gate's unit step runs this file.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SRC = path.resolve(__dirname, '..');

async function buildAt(iso: string): Promise<string> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
  vi.resetModules();
  const config = (await import('../../next.config')).default;
  return config.env?.EZD_APP_BUILD as string;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('EZD-2167 the build number is not the build time', () => {
  it('counts minutes from 2026-12-19 above 2,000,000,000', async () => {
    expect(await buildAt('2026-12-19T00:00:00Z')).toBe('2000000000');
    expect(await buildAt('2026-12-19T01:00:30Z')).toBe('2000000060');
    expect(await buildAt('2027-12-19T00:00:00Z')).toBe(String(2_000_000_000 + 365 * 24 * 60));
  });

  it('is not the Unix time of the build, and is above the last Unix-seconds build', async () => {
    const at = '2026-12-17T00:53:45Z';
    const build = await buildAt(at);
    expect(build).toMatch(/^[1-9][0-9]{0,14}$/);
    expect(build).not.toBe(String(Date.parse(at) / 1000));
    expect(build).not.toBe('1797468825');
    expect(Number(build)).toBeGreaterThan(1797468825);
    // The header rule carries the same number.
    const config = (await import('../../next.config')).default;
    const rules = await config.headers!();
    expect(rules.some((r) => r.headers.some((h) => h.value === build))).toBe(true);
  });

  it('a later build has a higher number', async () => {
    const a = Number(await buildAt('2027-03-01T10:00:00Z'));
    const b = Number(await buildAt('2027-03-01T10:01:00Z'));
    expect(b).toBeGreaterThan(a);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|mjs|js)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe('EZD-2167 the commit is read on the server only', () => {
  const files = sourceFiles(SRC);
  const rel = (f: string) => path.relative(SRC, f).split(path.sep).join('/');

  it('only the server-only version module reads EZD_APP_COMMIT', () => {
    const readers = files.filter((f) => readFileSync(f, 'utf8').includes('EZD_APP_COMMIT')).map(rel);
    expect(readers).toEqual(['server/app-version/app-version.ts']);
    const text = readFileSync(path.join(SRC, 'server/app-version/app-version.ts'), 'utf8');
    expect(text.split('\n')[0]).toBe("import 'server-only';");
  });

  it('no client module imports it', () => {
    const clients = files.filter((f) => /^\s*['"]use client['"]/.test(readFileSync(f, 'utf8')));
    expect(clients.length).toBeGreaterThan(0);
    for (const f of clients) {
      expect(readFileSync(f, 'utf8'), rel(f)).not.toMatch(/from\s+['"][^'"]*server\/app-version\//);
    }
  });
});
