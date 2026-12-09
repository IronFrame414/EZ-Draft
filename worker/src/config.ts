// EZD-1104b (Settled "Commands"; 13b R18): where the worker keeps its key. One file in the user's home folder,
// readable and writable by the owner only (0600), holding the app origin, the worker's name and its key. The key is
// written here once, at connect, and never printed.
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export const CONFIG_FILE = '.ezdraft-worker.json';
export const CONFIG_MODE = 0o600;

export type WorkerConfig = { url: string; name: string; key: string };

export function configPath(home: string = homedir()): string {
  return path.join(home, CONFIG_FILE);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The app origin from `--url`: https, or http only on this computer (a key must never cross a network in the
 * clear). Null when it is not such a URL.
 */
export function appOrigin(value: string): string | null {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol === 'https:') return u.origin;
  if (u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname)) return u.origin;
  return null;
}

const KEY = /^[A-Za-z0-9_-]{43}$/;

export async function saveConfig(config: WorkerConfig, file: string = configPath()): Promise<void> {
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, { mode: CONFIG_MODE });
  // The mode above applies only when the file is created; a file left by an earlier connect is narrowed too.
  await chmod(file, CONFIG_MODE);
}

/** The saved config, or null when there is none or it is not one this program wrote. */
export async function loadConfig(file: string = configPath()): Promise<WorkerConfig | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const { url, name, key } = raw as Record<string, unknown>;
  if (typeof url !== 'string' || appOrigin(url) !== url) return null;
  if (typeof name !== 'string' || name.trim() === '') return null;
  if (typeof key !== 'string' || !KEY.test(key)) return null;
  return { url, name, key };
}
