// EZD-2048 (AC-EZD-2048-1, AC-EZD-2048-3): every mail-catcher helper finds "the email sent after this point"
// from a mark of message ids taken before the send (markEmails), never by comparing this machine's clock
// with the catcher's `Created`. The catcher is a stub whose clock is an hour behind: fetch is replaced,
// nothing is sent and the local stack is not used. The stub answers a search only with the messages to the
// searched address, as Mailpit's `to:"..."` query does.
// AC-EZD-2048-4: these stub tests and every moved caller (AC-EZD-2048-2) run in the gate, scripts/check.mjs
// (unit, database and e2e steps); the ticket is done only when it passes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countAuthEmails,
  emailSubjects,
  markEmails,
  waitForAuthEmail,
  waitForRawEmail,
} from './mail-catcher';

type Stored = { ID: string; To: string; Created: string; Subject: string; Text: string };

const TO = 'ezd-2048-member@example.test';
const OTHER = 'ezd-2048-other@example.test';
const HOUR = 3_600_000;

let inbox: Stored[];

// An email the sign-in parser accepts: one /auth/confirm link and one 6-digit code.
const authText = (code: string) =>
  `Sign in: http://127.0.0.1:3000/auth/confirm?token_hash=th${code}&type=email or enter ${code}.`;

// The catcher's clock is an hour behind this machine's.
const catcherNow = () => new Date(Date.now() - HOUR);

const put = (id: string, to: string, text: string, created = catcherNow()): void => {
  inbox.push({ ID: id, To: to, Created: created.toISOString(), Subject: `subject ${id}`, Text: text });
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  inbox = [];
  vi.stubEnv('SUPABASE_MAIL_URL', 'http://mail-catcher.stub');
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.pathname === '/api/v1/search') {
      const to = /^to:"(.*)"$/.exec(url.searchParams.get('query') ?? '')?.[1] ?? '';
      return json({
        messages: inbox
          .filter((m) => m.To === to)
          .map((m) => ({ ID: m.ID, To: [{ Address: m.To }], Created: m.Created, Subject: m.Subject })),
      });
    }
    const id = url.pathname.replace('/api/v1/message/', '');
    const found = inbox.find((m) => m.ID === id);
    if (!found) return json({}, 404);
    return json({ Subject: found.Subject, Text: found.Text, HTML: `<p>${found.Text}</p>` });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('EZD-2048 (AC-EZD-2048-3) a catcher clock one hour behind: each helper still finds the new email', () => {
  it('AC-EZD-2048-3 K1 waitForAuthEmail, waitForRawEmail, countAuthEmails and emailSubjects find only the email sent after the mark', async () => {
    // An older email to the same address, stamped by this machine's clock: it looks newer than the new one.
    put('old', TO, authText('111111'), new Date());
    const mark = await markEmails(TO);
    put('new', TO, authText('222222'));

    const auth = await waitForAuthEmail(TO, { since: mark, timeoutMs: 300 });
    expect(auth.subject).toBe('subject new');
    expect(auth.code).toBe('222222');
    expect(auth.link).toBe('http://127.0.0.1:3000/auth/confirm?token_hash=th222222&type=email');

    const raw = await waitForRawEmail(TO, { since: mark, timeoutMs: 300 });
    expect(raw.subject).toBe('subject new');
    expect(raw.text).toBe(authText('222222'));

    expect(await countAuthEmails(TO, { since: mark })).toBe(1);
    expect(await emailSubjects(TO, { since: mark })).toEqual(['subject new']);

    // Without a mark every email to the address counts, as before.
    expect(await countAuthEmails(TO)).toBe(2);
  });

  it('AC-EZD-2048-3 K2 a count of new emails to an address that got none is still 0', async () => {
    put('other-old', OTHER, authText('333333'));
    const markOther = await markEmails(OTHER);
    put('to-member', TO, authText('444444'));

    expect(await countAuthEmails(OTHER, { since: markOther })).toBe(0);
    expect(await emailSubjects(OTHER, { since: markOther })).toEqual([]);
  });

  it('AC-EZD-2048-3 K3 an email arriving during the wait is found; with none, the wait fails as before', async () => {
    const mark = await markEmails(TO);
    const timer = setTimeout(() => put('late', TO, authText('555555')), 300);
    const mail = await waitForAuthEmail(TO, { since: mark, timeoutMs: 5000 });
    clearTimeout(timer);
    expect(mail.code).toBe('555555');

    const later = await markEmails(TO);
    await expect(waitForAuthEmail(TO, { since: later, timeoutMs: 300 })).rejects.toThrow(
      'mail-catcher: no email within 300 ms',
    );
    await expect(waitForRawEmail(TO, { since: later, timeoutMs: 300 })).rejects.toThrow(
      'mail-catcher: no email within 300 ms',
    );
  });

  it('AC-EZD-2048-3 K4 when two new emails arrive, waitForAuthEmail and waitForRawEmail return the newest, as before', async () => {
    const mark = await markEmails(TO);
    put('first', TO, authText('666666'), new Date(Date.now() - HOUR));
    put('second', TO, authText('777777'), new Date(Date.now() - HOUR + 1000));
    expect((await waitForAuthEmail(TO, { since: mark, timeoutMs: 300 })).code).toBe('777777');
    expect((await waitForRawEmail(TO, { since: mark, timeoutMs: 300 })).subject).toBe('subject second');
    expect(await countAuthEmails(TO, { since: mark })).toBe(2);
  });
});

describe('EZD-2048 (AC-EZD-2048-1) the time-based after option is gone', () => {
  it('AC-EZD-2048-1 K5 no helper takes `after`: the types refuse it and a call that slips it past them fails', async () => {
    put('m', TO, authText('888888'));
    const after = new Date(0);
    // @ts-expect-error AC-EZD-2048-1: `after` is no longer an option.
    await expect(waitForAuthEmail(TO, { after, timeoutMs: 300 })).rejects.toThrow(
      'the time-based `after` option was removed',
    );
    // @ts-expect-error AC-EZD-2048-1: `after` is no longer an option.
    await expect(waitForRawEmail(TO, { after, timeoutMs: 300 })).rejects.toThrow(
      'the time-based `after` option was removed',
    );
    // @ts-expect-error AC-EZD-2048-1: `after` is no longer an option.
    await expect(countAuthEmails(TO, { after })).rejects.toThrow('the time-based `after` option was removed');
    // @ts-expect-error AC-EZD-2048-1: `after` is no longer an option.
    await expect(emailSubjects(TO, { after })).rejects.toThrow('the time-based `after` option was removed');
  });

  it('AC-EZD-2048-1 K6 a mark taken for another address is refused, not read as "every email is new"', async () => {
    put('m', TO, authText('999999'));
    const markOther = await markEmails(OTHER);
    await expect(countAuthEmails(TO, { since: markOther })).rejects.toThrow(
      `mail-catcher: mark taken for ${OTHER}, used for ${TO}`,
    );
  });
});
