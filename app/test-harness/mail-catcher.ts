// EZD-007d section 3 and Step 9 (vault/plans/EZD-007d.md; parent P-Step 7): reads the sign-in emails
// Supabase Auth sends on the local stack from its mail catcher (Mailpit). It never sends mail
// (CLAUDE.md rule 6). Base URL: SUPABASE_MAIL_URL if set, else MAILPIT_URL from `supabase status -o json`
// (pinned CLI 2.121.0, app/src/server/db/local-services.test.ts), read once. Mailpit HTTP API (v1.31.3 on
// the pinned stack, read 2026-10-20): GET /api/v1/search?query=, GET /api/v1/message/<id>,
// DELETE /api/v1/search?query=. A message's `Created` (milliseconds) is the time it was received, by the
// catcher's clock; it only orders messages, never decides which are new (EZD-2048).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { existsSync } from 'node:fs';

export type AuthEmail = { subject: string; text: string; html: string; link: string; code: string };

type Summary = {
  ID: string;
  To: { Address: string }[] | null;
  Created: string;
  Subject?: string;
};
type Detail = { Subject: string; Text: string; HTML: string };

let base: string | undefined;

// Repo root: the nearest folder upward from the working directory holding pnpm-workspace.yaml. Not
// import.meta.url: Playwright loads this file as CommonJS (app/package.json has no "type": "module").
function findRepoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

function mailUrl(): string {
  if (base) return base;
  const fromEnv = process.env.SUPABASE_MAIL_URL?.trim();
  if (fromEnv) {
    base = fromEnv.replace(/\/+$/, '');
    return base;
  }
  const repo = findRepoRoot();
  const r = spawnSync(
    path.join(repo, 'node_modules', '.bin', 'supabase'),
    ['status', '-o', 'json'],
    { cwd: repo, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error(`mail-catcher: supabase status failed: ${r.stderr ?? ''}`);
  const url = (JSON.parse(r.stdout.trim()) as Record<string, unknown>).MAILPIT_URL;
  if (typeof url !== 'string' || !url.trim()) throw new Error('mail-catcher: no MAILPIT_URL');
  base = url.trim().replace(/\/+$/, '');
  return base;
}

const query = (to: string) => encodeURIComponent(`to:"${to}"`);

async function messagesTo(to: string): Promise<Summary[]> {
  const res = await fetch(`${mailUrl()}/api/v1/search?query=${query(to)}&limit=200`);
  if (!res.ok) throw new Error(`mail-catcher: search answered ${res.status}`);
  const body = (await res.json()) as { messages?: Summary[] };
  const wanted = to.toLowerCase();
  return (body.messages ?? [])
    .filter((m) => (m.To ?? []).some((a) => a.Address.toLowerCase() === wanted))
    .sort((a, b) => new Date(b.Created).getTime() - new Date(a.Created).getTime());
}

// EZD-2048 (AC-EZD-2048-1): "the emails sent after this point" by message id, never by time. A test takes a
// mark of an address before the send (markEmails), then passes it as `since`: only messages whose id was
// not there at the mark count. Comparing this machine's clock with Mailpit's `Created` (the removed `after`
// option) failed whenever Docker's clock was behind: a fresh email looked old and was never found. Ids need
// no clock. Without `since`, every message to the address counts, as before.
export type MailMark = { readonly to: string; readonly ids: ReadonlySet<string> };
type Since = { since?: MailMark };

export async function markEmails(to: string): Promise<MailMark> {
  return { to: to.toLowerCase(), ids: new Set((await messagesTo(to)).map((m) => m.ID)) };
}

// Newest first, only those not in the mark. A mark taken for another address would make every message
// look new, and an `after` passed past the types would be ignored; both fail loudly instead.
async function newMessagesTo(to: string, opts: object): Promise<Summary[]> {
  if ('after' in opts) {
    throw new Error('mail-catcher: the time-based `after` option was removed (EZD-2048); use markEmails');
  }
  const since = (opts as Since).since;
  if (since && since.to !== to.toLowerCase()) {
    throw new Error(`mail-catcher: mark taken for ${since.to}, used for ${to}`);
  }
  const found = await messagesTo(to);
  return since ? found.filter((m) => !since.ids.has(m.ID)) : found;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&#x26;/gi, '&')
    .replace(/&#38;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

const CONFIRM_URL = /https?:\/\/[^\s"'<>()]*\/auth\/confirm\?[^\s"'<>()]*/g;
const ANY_URL = /https?:\/\/[^\s"'<>()]+/g;

function parse(detail: Detail): AuthEmail {
  const text = detail.Text ?? '';
  const html = detail.HTML ?? '';
  const urls = new Set([
    ...(text.match(CONFIRM_URL) ?? []),
    ...(decodeEntities(html).match(CONFIRM_URL) ?? []),
  ]);
  if (urls.size !== 1) {
    throw new Error(`mail-catcher: expected one distinct /auth/confirm URL, found ${urls.size}`);
  }
  const [link] = [...urls];
  const strip = (s: string) =>
    s
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(ANY_URL, ' ');
  const codes = new Set([
    ...(strip(text).match(/(?<!\d)(?:\d{8}|\d{6})(?!\d)/g) ?? []),
    ...(strip(decodeEntities(html)).match(/(?<!\d)(?:\d{8}|\d{6})(?!\d)/g) ?? []),
  ]);
  if (codes.size !== 1) {
    throw new Error(`mail-catcher: expected one distinct 6- or 8-digit code, found ${codes.size}`);
  }
  const [code] = [...codes];
  return { subject: detail.Subject ?? '', text, html, link, code };
}

export async function waitForAuthEmail(
  to: string,
  opts: Since & { timeoutMs?: number } = {},
): Promise<AuthEmail> {
  const timeoutMs = opts.timeoutMs ?? 10000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [newest] = await newMessagesTo(to, opts);
    if (newest) {
      const res = await fetch(`${mailUrl()}/api/v1/message/${newest.ID}`);
      if (!res.ok) throw new Error(`mail-catcher: message answered ${res.status}`);
      return parse((await res.json()) as Detail);
    }
    if (Date.now() >= deadline) {
      throw new Error(`mail-catcher: no email within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

// EZD-1949: a fence for "no more email arrives", in place of a fixed quiet wait. `send` makes Supabase Auth
// send one email to `to`. Auth sends a message before it answers its caller (measured on the local stack
// 2026-11-23: the count was already up when the call returned) and Mailpit stores a message before it
// acknowledges it, so once the fence email is here, every email from a call that returned before `send`
// began is here too.
export async function mailFence(
  to: string,
  send: () => Promise<void>,
  timeoutMs = 10000,
): Promise<void> {
  const seen = new Set((await messagesTo(to)).map((m) => m.ID));
  await send();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if ((await messagesTo(to)).some((m) => !seen.has(m.ID))) return;
    if (Date.now() >= deadline) {
      throw new Error(`mail-catcher: fence email not seen within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export async function countAuthEmails(to: string, opts: Since = {}): Promise<number> {
  return (await newMessagesTo(to, opts)).length;
}

export async function clearAuthEmails(to: string): Promise<void> {
  const res = await fetch(`${mailUrl()}/api/v1/search?query=${query(to)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`mail-catcher: delete answered ${res.status}`);
}

// EZD-033 Step 8 (vault/plans/EZD-033.md T6, T7): emails that carry no link and no 6-digit code (the
// recovery email, Q-0094) cannot go through parse(), which needs both. waitForRawEmail returns the newest
// message to an address as sent (subject, text, html) without that check; emailSubjects lists the
// subjects of every message to an address (newest first), so a test can prove a message did not arrive.
export type RawEmail = { subject: string; text: string; html: string };

export async function waitForRawEmail(
  to: string,
  opts: Since & { timeoutMs?: number } = {},
): Promise<RawEmail> {
  const timeoutMs = opts.timeoutMs ?? 10000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [newest] = await newMessagesTo(to, opts);
    if (newest) {
      const res = await fetch(`${mailUrl()}/api/v1/message/${newest.ID}`);
      if (!res.ok) throw new Error(`mail-catcher: message answered ${res.status}`);
      const detail = (await res.json()) as Detail;
      return { subject: detail.Subject ?? '', text: detail.Text ?? '', html: detail.HTML ?? '' };
    }
    if (Date.now() >= deadline) {
      throw new Error(`mail-catcher: no email within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

export async function emailSubjects(to: string, opts: Since = {}): Promise<string[]> {
  const found = await newMessagesTo(to, opts);
  const subjects: string[] = [];
  for (const m of found) {
    if (typeof m.Subject === 'string') {
      subjects.push(m.Subject);
      continue;
    }
    const res = await fetch(`${mailUrl()}/api/v1/message/${m.ID}`);
    if (!res.ok) throw new Error(`mail-catcher: message answered ${res.status}`);
    subjects.push(((await res.json()) as Detail).Subject ?? '');
  }
  return subjects;
}

// EZD-2014 (flaky-test audit 2026-11-27 row 7): the first email to an address that arrives after `send`
// began, found by message id as mailFence does, not by time. waitForRawEmail's old `after` (removed by
// EZD-2048) compared this machine's clock with the mail catcher's clock inside Docker (`Created`); when
// Docker's clock was behind, a fresh email looked old and was never found. Ids need no clock: every message already there is noted,
// `send` runs, and the first message whose id was not there is returned. The limit (10 s by default)
// counts from the moment `send` has returned.
export async function waitForNewRawEmail(
  to: string,
  send: () => Promise<void>,
  timeoutMs = 10000,
): Promise<RawEmail> {
  const seen = new Set((await messagesTo(to)).map((m) => m.ID));
  await send();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // messagesTo lists newest first; the first new message is the last unseen one.
    const first = (await messagesTo(to)).filter((m) => !seen.has(m.ID)).pop();
    if (first) {
      const res = await fetch(`${mailUrl()}/api/v1/message/${first.ID}`);
      if (!res.ok) throw new Error(`mail-catcher: message answered ${res.status}`);
      const detail = (await res.json()) as Detail;
      return { subject: detail.Subject ?? '', text: detail.Text ?? '', html: detail.HTML ?? '' };
    }
    if (Date.now() >= deadline) {
      throw new Error(`mail-catcher: no email within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
