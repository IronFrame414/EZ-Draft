// EZD-1104b (Settled "Commands": the key is saved in a file in the user's home folder with owner-only permissions
// (0600)). Each test uses its own temporary folder as the home folder.
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appOrigin, configPath, loadConfig, saveConfig } from './config.ts';

const KEY = 'A'.repeat(21) + '_-' + 'b'.repeat(20);

describe('EZD-1104b worker config', () => {
  let home = '';
  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'ezd-worker-'));
  });
  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it('saves the key in the home folder with owner-only permissions (0600) and reads it back', async () => {
    const file = configPath(home);
    expect(path.dirname(file)).toBe(home);
    const config = { url: 'https://ezdraft.ezcontractorbinder.com', name: 'Office workstation', key: KEY };
    await saveConfig(config, file);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await loadConfig(file)).toEqual(config);
  });

  it('narrows a file left by an earlier connect to 0600', async () => {
    const file = configPath(home);
    await writeFile(file, '{}', { mode: 0o644 });
    await saveConfig({ url: 'http://localhost:3000', name: 'Desk', key: KEY }, file);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8')).name).toBe('Desk');
  });

  it('reads no config when there is none or it is not one the worker wrote', async () => {
    const file = configPath(home);
    expect(await loadConfig(file)).toBeNull();
    await writeFile(file, JSON.stringify({ url: 'https://x.test', name: 'n', key: 'short' }));
    expect(await loadConfig(file)).toBeNull();
  });

  it('takes an https app address, or http only on this computer', () => {
    expect(appOrigin('https://ezdraft.ezcontractorbinder.com/settings')).toBe('https://ezdraft.ezcontractorbinder.com');
    expect(appOrigin('http://127.0.0.1:3101')).toBe('http://127.0.0.1:3101');
    expect(appOrigin('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(appOrigin('http://ezdraft.ezcontractorbinder.com')).toBeNull();
    expect(appOrigin('ftp://localhost')).toBeNull();
    expect(appOrigin('not a url')).toBeNull();
  });
});
