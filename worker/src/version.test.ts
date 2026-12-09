// EZD-1104b: the version every heartbeat carries is the package's.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { WORKER_VERSION } from './index.ts';

describe('EZD-1104b worker version', () => {
  it('equals package.json', async () => {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(WORKER_VERSION).toBe(pkg.version);
  });
});
