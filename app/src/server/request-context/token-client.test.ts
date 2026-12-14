// EZD-2156 U9 (AC-EZD-2156-3): the client the after-the-response touch uses. Expected values: the same URL,
// publishable key and API gate header as the session client (Q-0087 (ii)), the given access token and nothing
// stored or refreshed. @supabase/supabase-js and the settings are stubs; no database.
import { describe, expect, it, vi } from 'vitest';

const createClient = vi.hoisted(() => vi.fn(() => ({ marker: 'client' })));

vi.mock('@supabase/supabase-js', () => ({ createClient }));
vi.mock('@supabase/ssr', () => ({ createServerClient: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock('../db/env', () => ({
  readPublicDbEnv: () => ({ url: 'http://db.test', publishableKey: 'pk' }),
  serverGateSecret: () => 'gate-secret',
}));

import { API_GATE_HEADER, createTokenClient } from '../auth/supabase-server';

describe('EZD-2156 createTokenClient', () => {
  it('U9 holds the token and the gate header, and keeps no session', async () => {
    expect(createTokenClient('token-1')).toEqual({ marker: 'client' });
    expect(createClient).toHaveBeenCalledTimes(1);
    const [url, key, options] = createClient.mock.calls[0] as unknown as [
      string,
      string,
      {
        global: { headers: Record<string, string> };
        auth: { persistSession: boolean; autoRefreshToken: boolean };
        accessToken: () => Promise<string>;
      },
    ];
    expect(url).toBe('http://db.test');
    expect(key).toBe('pk');
    expect(API_GATE_HEADER).toBe('x-ezd-api-gate');
    expect(options.global.headers).toEqual({ 'x-ezd-api-gate': 'gate-secret' });
    expect(options.auth).toEqual({ persistSession: false, autoRefreshToken: false });
    expect(await options.accessToken()).toBe('token-1');
  });
});
