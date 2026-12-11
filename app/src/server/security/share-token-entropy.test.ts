// EZD-1705 AC-EZD-1705-3 ("a share token is at least 128 bits"; vault/build/assumptions/EZD-1705.md Settled "AC-3:
// which tokens"): every share or access token generator draws at least 16 random bytes (128 bits) from node:crypto
// randomBytes, its link value decodes to at least 16 bytes, values do not repeat, and only the token's SHA-256 (64
// lower-case hex characters) is what the database is given. Generators: the client link (sends/token.ts, also the
// render-only link of EZD-1213 render-link.ts), the invite link (users/invite-token.ts, Q-0695), the worker one-time
// token and worker key (renders/worker.ts, EZD-1104a) and the sign-up link (onboarding/signup-token.ts, EZD-1713).
// The 6-digit sign-in and invite codes are throttled second factors, not share tokens (Settled row).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ sizes: [] as number[] }));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  const randomBytes = ((size: number, ...rest: unknown[]) => {
    calls.sizes.push(size);
    return (actual.randomBytes as (...a: unknown[]) => unknown)(size, ...rest);
  }) as typeof actual.randomBytes;
  return { ...actual, default: { ...actual, randomBytes }, randomBytes };
});

import { hashClientToken, newClientToken } from '../sends/token';
import { inviteToken, inviteTokenHash, newInviteSecret } from '../users/invite-token';
import { newWorkerSecret } from '../renders/worker';
import { newSignupToken, signupTokenHash } from '../onboarding/signup-token';

const MIN_BYTES = 16; // 128 bits
const SHA256_HEX = /^[0-9a-f]{64}$/;
const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const base64urlBytes = (s: string): number => {
  expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
  return Buffer.from(s, 'base64url').length;
};

type Generator = { name: string; make: () => string; bytes: (v: string) => number };

const GENERATORS: Generator[] = [
  { name: 'client link token (newClientToken)', make: () => newClientToken().token, bytes: base64urlBytes },
  {
    name: 'invite secret (newInviteSecret)',
    make: () => newInviteSecret(),
    bytes: (v) => {
      expect(v).toMatch(/^[0-9a-f]+$/);
      return v.length / 2;
    },
  },
  { name: 'worker one-time token and key (newWorkerSecret)', make: () => newWorkerSecret(), bytes: base64urlBytes },
  { name: 'sign-up link token (newSignupToken)', make: () => newSignupToken(), bytes: base64urlBytes },
];

describe('EZD-1705 share tokens are at least 128 bits @security', () => {
  const savedSecret = process.env.SUPABASE_API_GATE_SECRET;

  beforeEach(() => {
    calls.sizes = [];
    process.env.SUPABASE_API_GATE_SECRET = 'ezd1705-test-gate-secret-not-real-0123456789';
  });

  afterEach(() => {
    if (savedSecret === undefined) delete process.env.SUPABASE_API_GATE_SECRET;
    else process.env.SUPABASE_API_GATE_SECRET = savedSecret;
  });

  for (const g of GENERATORS) {
    it(`${g.name}: draws at least 16 random bytes and its value decodes to at least 16 bytes`, () => {
      const v = g.make();
      expect(calls.sizes.length).toBeGreaterThan(0);
      expect(Math.min(...calls.sizes)).toBeGreaterThanOrEqual(MIN_BYTES);
      expect(g.bytes(v)).toBeGreaterThanOrEqual(MIN_BYTES);
    });

    it(`${g.name}: 1000 values are all different`, () => {
      const seen = new Set<string>();
      for (let i = 0; i < 1000; i++) seen.add(g.make());
      expect(seen.size).toBe(1000);
    });
  }

  it('client link: the database is given only the SHA-256 of the token', () => {
    const { token, hash } = newClientToken();
    expect(hash).toMatch(SHA256_HEX);
    expect(hash).toBe(sha256(token));
    expect(hashClientToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });

  it('invite link: the link token is a 256-bit HMAC of the secret and only its SHA-256 is the lookup key', () => {
    const secret = newInviteSecret();
    const token = inviteToken(secret);
    expect(base64urlBytes(token)).toBe(32);
    expect(inviteToken(newInviteSecret())).not.toBe(token);
    expect(inviteTokenHash(token)).toMatch(SHA256_HEX);
    expect(inviteTokenHash(token)).toBe(sha256(token));
  });

  it('sign-up link: only the SHA-256 of the token is the lookup key', () => {
    const token = newSignupToken();
    expect(signupTokenHash(token)).toMatch(SHA256_HEX);
    expect(signupTokenHash(token)).toBe(sha256(token));
  });

  it('the render-only link and the supplier mismatch link reuse the client link generator', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    for (const rel of ['../renders/render-link.ts', '../supplier-tags/mismatch.ts', '../sends/sends.ts']) {
      const src = readFileSync(path.join(here, rel), 'utf8');
      expect(src, rel).toMatch(/newClientToken\(\)/);
      expect(src, rel).not.toMatch(/randomBytes\(/);
    }
  });
});
