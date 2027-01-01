// EZD-3149 (AC-EZD-3149-3 "The switch is off when its environment variable is absent or holds any value but the one
// that turns it on, it is read only on the server, and no provider key is read while it is off"; audit decision "3. AI
// render code": "Leave it switched off"; vault/build/assumptions/EZD-3149.md). The key read is proven in
// jobs/handlers/ezd-3149-provider-off.test.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../lib/permissions/catalog';
import {
  AI_RENDERS_OFF,
  AI_SWITCH_ENV,
  aiRendersOffResponse,
  aiRendersOn,
  isBundleInputs,
  settingsCan,
} from './ai-switch';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('EZD-3149 the AI client render switch', () => {
  it('is named AI_CLIENT_RENDERS', () => {
    expect(AI_SWITCH_ENV).toBe('AI_CLIENT_RENDERS');
  });

  it('AC-EZD-3149-3 is off when the variable is absent', () => {
    expect(aiRendersOn({})).toBe(false);
    expect(aiRendersOn({ AI_CLIENT_RENDERS: undefined })).toBe(false);
  });

  it('AC-EZD-3149-3 is off for any value but on', () => {
    for (const v of ['', ' ', 'off', 'true', '1', 'yes', 'ON', 'On', ' on', 'on ', 'enabled']) {
      expect(aiRendersOn({ AI_CLIENT_RENDERS: v }), JSON.stringify(v)).toBe(false);
    }
  });

  it('AC-EZD-3149-3 is on only for on', () => {
    expect(aiRendersOn({ AI_CLIENT_RENDERS: 'on' })).toBe(true);
  });

  it('is read from the server environment on every call, not once at load', () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    expect(aiRendersOn()).toBe(false);
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    expect(aiRendersOn()).toBe(true);
    vi.stubEnv('AI_CLIENT_RENDERS', 'true');
    expect(aiRendersOn()).toBe(false);
  });

  it('AC-EZD-3149-3 is read only on the server: the module is server-only and no browser module imports it', () => {
    const own = readFileSync(path.join(here, 'ai-switch.ts'), 'utf8');
    expect(own).toMatch(/^import 'server-only';$/m);
    const files = sourceFiles(src);
    const readers = files.filter((f) => readFileSync(f, 'utf8').includes('AI_CLIENT_RENDERS'));
    expect(readers.map((f) => path.relative(src, f))).toEqual([path.join('server', 'renders', 'ai-switch.ts')]);
    const browser = files.filter((f) => {
      const text = readFileSync(f, 'utf8');
      return /^['"]use client['"]/m.test(text) && /from '[^']*\/ai-switch'/.test(text);
    });
    expect(browser).toEqual([]);
    // It is never a NEXT_PUBLIC_ value (those are built into browser code).
    expect(AI_SWITCH_ENV.startsWith('NEXT_PUBLIC_')).toBe(false);
  });

  it('the refusal answers 409 with the code ai_renders_off, never stored', async () => {
    const res = aiRendersOffResponse();
    expect(res.status).toBe(409);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      error: { code: AI_RENDERS_OFF, message_key: 'error.invalid_input' },
    });
    expect(AI_RENDERS_OFF).toBe('ai_renders_off');
  });

  it('a bundle render is one whose inputs have renderKind bundle', () => {
    expect(isBundleInputs({ renderKind: 'bundle', bundle: {} })).toBe(true);
    expect(isBundleInputs({})).toBe(false);
    expect(isBundleInputs({ renderKind: 'ai' })).toBe(false);
    expect(isBundleInputs(null)).toBe(false);
    expect(isBundleInputs('bundle')).toBe(false);
  });

  it('AC-EZD-3149-2 the Settings nav loses Render models while off, and only it', () => {
    const all = () => true;
    const keys: PermissionKey[] = ['settings_render_models', 'settings_company', 'settings_defaults'];
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    const off = settingsCan(all);
    expect(keys.map((k) => off(k))).toEqual([false, true, true]);
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    const on = settingsCan(all);
    expect(keys.map((k) => on(k))).toEqual([true, true, true]);
    // It never opens what the member lacks.
    expect(settingsCan(() => false)('settings_render_models')).toBe(false);
  });
});
