// EZD-1705 magic links (vault/build/assumptions/EZD-1705.md Settled "Magic links"; Q-0049 "emailed sign-in link and
// code valid 15 minutes"; supabase/config.toml otp_expiry 900): a crew member's sign-in link and code work inside 900 s
// and stop working after it; a used link fails a second time; no sign-in screen offers Copy link for them (the invite
// is the one exception: the sender and the owner see its link and code, Q-0216, Q-0706). The link and code are read from
// the sign-in email the local Supabase Auth sends to its mail catcher (no live email, CLAUDE.md rule 5). They are checked the way the app checks them (server/auth/actions.ts): the link by
// verifyOtp({ token_hash, type: 'email' }), the code by verifyOtp({ email, token, type: 'email' }). The time is moved
// by setting the auth user's send times back, so the test needs no 15-minute wait.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sendAuthEmail } from '../../../test-harness/auth-send-clock';
import { markEmails, waitForAuthEmail } from '../../../test-harness/mail-catcher';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  type Member,
} from '../../../test-harness/rls/fixtures';

// Supabase Auth's answer to an expired or already used link or code.
const REFUSED = { status: 403, code: 'otp_expired' };
const OTP_EXPIRY_SECONDS = 900; // Q-0049: 15 minutes

const freshClient = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL as string,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

// The sign-in email Auth sends (signInWithOtp, as the app's "Email me a sign-in link"), read from the local mail
// catcher: its link's token_hash and its code.
async function sendLink(email: string): Promise<{ tokenHash: string; code: string }> {
  const mark = await markEmails(email);
  await sendAuthEmail(email);
  const mail = await waitForAuthEmail(email, { since: mark });
  const tokenHash = new URL(mail.link).searchParams.get('token_hash') ?? '';
  expect(tokenHash).not.toBe('');
  return { tokenHash, code: mail.code };
}

// The link or code was sent `secondsAgo` seconds ago.
async function sentAgo(member: Member, secondsAgo: number): Promise<void> {
  const at = new Date(Date.now() - secondsAgo * 1000).toISOString();
  await harnessSql()`
    update auth.users set recovery_sent_at = ${at}::timestamptz, confirmation_sent_at = ${at}::timestamptz
    where id = ${member.authUserId}::uuid`;
  await harnessSql()`
    update auth.one_time_tokens set created_at = ${at}::timestamp, updated_at = ${at}::timestamp
    where user_id = ${member.authUserId}::uuid`;
}

const brief = (e: { status?: number; code?: string } | null) => (e === null ? null : { status: e.status, code: e.code });
const byLink = async (tokenHash: string) =>
  brief((await freshClient().auth.verifyOtp({ token_hash: tokenHash, type: 'email' })).error as never);
const byCode = async (email: string, code: string) =>
  brief((await freshClient().auth.verifyOtp({ email, token: code, type: 'email' })).error as never);

describe('EZD-1705 magic links @security', () => {
  let crew: Member;

  beforeAll(async () => {
    const tenantId = await createTenant();
    crew = await createMember({ tenantId, scope: 'listed' });
  }, 60000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('the local Auth config makes the link and code expire after 900 s', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const config = readFileSync(path.join(here, '../../../../supabase/config.toml'), 'utf8');
    const auth = config.slice(config.indexOf('[auth.email]'));
    expect(auth).toMatch(new RegExp(`^otp_expiry = ${OTP_EXPIRY_SECONDS}$`, 'm'));
  });

  it('a sign-in link still works 60 s before it expires', async () => {
    const { tokenHash } = await sendLink(crew.email);
    await sentAgo(crew, OTP_EXPIRY_SECONDS - 60);
    expect(await byLink(tokenHash)).toBeNull();
  });

  it('a sign-in link fails 60 s after it expires', async () => {
    const { tokenHash } = await sendLink(crew.email);
    await sentAgo(crew, OTP_EXPIRY_SECONDS + 60);
    expect(await byLink(tokenHash)).toEqual(REFUSED);
  });

  it('a sign-in code still works 60 s before it expires and fails 60 s after', async () => {
    const early = await sendLink(crew.email);
    await sentAgo(crew, OTP_EXPIRY_SECONDS - 60);
    expect(await byCode(crew.email, early.code)).toBeNull();
    const late = await sendLink(crew.email);
    await sentAgo(crew, OTP_EXPIRY_SECONDS + 60);
    expect(await byCode(crew.email, late.code)).toEqual(REFUSED);
  });

  it('a used sign-in link fails the second time', async () => {
    const { tokenHash } = await sendLink(crew.email);
    expect(await byLink(tokenHash)).toBeNull();
    expect(await byLink(tokenHash)).toEqual(REFUSED);
  });

  it('a used sign-in code fails the second time', async () => {
    const { code } = await sendLink(crew.email);
    expect(await byCode(crew.email, code)).toBeNull();
    expect(await byCode(crew.email, code)).toEqual(REFUSED);
  });

  it('no sign-in screen offers Copy link or writes to the clipboard; only the invite screens do', () => {
    const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../app');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(full);
      }
    };
    walk(path.join(appDir, 'sign-in'));
    walk(path.join(appDir, 'auth'));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter((f) =>
      /clipboard|copy[_ ]?link|copyLink|Copy link/i.test(readFileSync(f, 'utf8')),
    );
    expect(offenders.map((f) => path.relative(appDir, f))).toEqual([]);
  });
});
