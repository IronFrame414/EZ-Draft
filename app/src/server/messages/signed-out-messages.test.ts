// EZD-2108 (AC-EZD-2108-1, -2, -3; external security audit 2026-12-11 X15; Q-0814; CLAUDE.md rule 11 "a page sends
// only its own messages"): the not-found fallback (sent with every page), the sign-in page and the client link page
// send only the messages they show, not every common.* and error.* message.
// This is the fallback's page-messages coverage test: it lists the fallback's keys, reads each page's source the way
// page-messages-coverage.test.ts does (message-usage.test-helpers.ts) and fails, naming the key and its file, when
// a page can show a message its list leaves out, or when a list holds an error.* line its page never shows.
// AC-EZD-2108-4 (the gate passes): the gate's unit step runs this file with editor-first-load.test.ts and the
// not-found page's own tests (app/not-found.test.tsx, unchanged), and its e2e step runs
// e2e/ezd-2108-signed-out-messages.spec.ts and measures js-size:client-link against the unchanged budget.
// Expected text: "Page not found." Q-0273 (b); "Página no encontrada." EZD-136 section 6 W3; "Back to Projects"
// Q-0808; "Volver a Proyectos" assumptions EZD-1990; the disclaimer lines Q-0208 and EZD-136 section 6 W1.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { BUDGETS } from '../../../../scripts/perf/budgets.mjs';
import { catalogFor } from './catalog';
import { en } from './catalogs/en';
import { es } from './catalogs/es';
import { SRC, rel, resolveImport, scanFile, usesOf } from './message-usage.test-helpers';
import type { Uses } from './message-usage.test-helpers';
import { SIGNED_OUT_MESSAGES, inSignedOutList, signedOutMessages } from './signed-out-messages';
import type { SignedOutPage } from './signed-out-messages';

const KEYS = Object.keys(en);
const ERROR_KEYS = KEYS.filter((k) => k.startsWith('error.'));
const TEST_FILE = /\.(test|spec)\.|\.test-helpers\./;

const D_EN =
  "For design and planning only. All calculations and codes must be verified by the user and a licensed professional in the project's jurisdiction.";
const D_ES =
  'Solo para diseño y planificación. Todos los cálculos y códigos deben ser verificados por el usuario y por un profesional con licencia en la jurisdicción del proyecto.';

/**
 * The files whose code can show a message in the browser: everything the entries import, except server code and
 * route handlers. Those read their own wording with getT on the server and answer codes, so nothing of theirs goes
 * through the page's messages (the codes a form turns into keys are read from the form's own type, below).
 */
function browserFiles(entries: readonly string[], follow = true): Set<string> {
  const files = new Set<string>();
  const stack = [...entries];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!follow) continue;
    for (const spec of scanFile(file).imports) {
      const target = resolveImport(file, spec);
      if (!target || TEST_FILE.test(target)) continue;
      const name = rel(target);
      if (name.startsWith('server/') || name.startsWith('app/api/')) continue;
      stack.push(target);
    }
  }
  return files;
}

/** The string members of a file's `type <name> = 'a' | 'b'` union. */
function unionOf(file: string, name: string): string[] {
  const path = join(SRC, file);
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: string[] = [];
  source.forEachChild((n) => {
    if (!ts.isTypeAliasDeclaration(n) || n.name.text !== name) return;
    const members = ts.isUnionTypeNode(n.type) ? n.type.types : [n.type];
    for (const m of members) {
      if (ts.isLiteralTypeNode(m) && ts.isStringLiteral(m.literal)) out.push(m.literal.text);
    }
  });
  return out;
}

/**
 * Files that build a key from an answer's code (`error.${state.error}`), with the type that lists the codes. The
 * code "unavailable" shows error.db_unavailable, which each file names in full.
 */
const CODE_TEMPLATES: Record<string, { prefix: string; type: string }> = {
  'app/sign-in/SignInForm.tsx': { prefix: 'error.', type: 'SignInError' },
  'components/auth/InviteCodeForm.tsx': { prefix: 'error.', type: 'InviteCodeError' },
};

/** The keys the files can show, each with its file, and what the reader could not settle. */
function shown(files: Set<string>): { keys: Map<string, string>; unsettled: string[] } {
  const uses: Uses = usesOf(files, KEYS);
  const keys = new Map(uses.keys);
  const unsettled = uses.unresolved.map((u) => `unreadable key template ${u}`);
  const templated = new Set<string>();
  for (const file of files) {
    const name = rel(file);
    const template = CODE_TEMPLATES[name];
    if (!template) continue;
    templated.add(template.prefix);
    const codes = unionOf(name, template.type);
    if (codes.length === 0) unsettled.push(`no ${template.type} union in ${name}`);
    for (const code of codes) {
      if (code === 'unavailable') continue;
      if (!keys.has(`${template.prefix}${code}`)) keys.set(`${template.prefix}${code}`, name);
    }
  }
  for (const [prefix, file] of uses.prefixes) {
    if (templated.has(prefix) && CODE_TEMPLATES[file]) continue;
    for (const key of KEYS) if (key.startsWith(prefix) && !keys.has(key)) keys.set(key, file);
  }
  return { keys, unsettled };
}

const page = (p: string): string => join(SRC, p);

/** What renders inside each page's own MessagesProvider. */
const SHOWN: Record<SignedOutPage, () => Set<string>> = {
  // The page file's own keys (the message and the button's label, written on the server) and the disclaimer line.
  // The signed-in header has its own provider and list (pages/not-found.ts, page-messages-coverage.test.ts).
  not_found: () =>
    new Set([
      ...browserFiles([page('app/not-found.tsx')], false),
      ...browserFiles([page('components/disclaimer/Disclaimer.tsx')]),
    ]),
  sign_in: () => browserFiles([page('app/sign-in/page.tsx')]),
  client: () => browserFiles([page('app/(client)/c/[token]/page.tsx')]),
};

const PAGES = Object.keys(SIGNED_OUT_MESSAGES) as SignedOutPage[];

function missingFor(p: SignedOutPage, list: readonly string[] = SIGNED_OUT_MESSAGES[p]): string[] {
  const { keys, unsettled } = shown(SHOWN[p]());
  const missing = [...keys].filter(([key]) => !inSignedOutList(list, key)).map(([key, file]) => `${key} (${file})`);
  return [...missing, ...unsettled].sort();
}

describe('EZD-2108 AC-1: the not-found fallback sends only the keys it shows', () => {
  it('lists the message, its button and the disclaimer line, and nothing else', () => {
    expect([...SIGNED_OUT_MESSAGES.not_found].sort()).toEqual([
      'common.back_to_projects',
      'common.disclaimer',
      'error.page_not_found',
    ]);
  });

  it('sends exactly those three, with the decided text, in English and in Spanish', () => {
    expect(signedOutMessages('not_found', 'en')).toEqual({
      'common.back_to_projects': 'Back to Projects',
      'common.disclaimer': D_EN,
      'error.page_not_found': 'Page not found.',
    });
    expect(signedOutMessages('not_found', 'es')).toEqual({
      'common.back_to_projects': 'Volver a Proyectos',
      'common.disclaimer': D_ES,
      'error.page_not_found': 'Página no encontrada.',
    });
  });

  it('the page reads its providers from that list, never from the whole sign-in catalog', () => {
    const source = readFileSync(page('app/not-found.tsx'), 'utf8');
    expect(source).not.toMatch(/catalogFor\(/);
    expect(source.match(/signedOutMessages\('not_found', language\)/g)).toHaveLength(2);
    // Before EZD-2108 the fallback sent every common.* and error.* message (143 error lines).
    expect(ERROR_KEYS.length).toBeGreaterThan(100);
    expect(Object.keys(catalogFor('sign_in', 'en')).length).toBeGreaterThan(ERROR_KEYS.length);
  });
});

describe('EZD-2108 AC-2: each signed-out page sends what it shows, and no other error line', () => {
  for (const p of PAGES) {
    it(`${p}: no message the page can show is left out`, () => {
      expect(missingFor(p), `add these to SIGNED_OUT_MESSAGES.${p} (app/src/server/messages/pages/signed-out.ts)`).toEqual([]);
    });

    it(`${p}: every error line in its list is one the page shows`, () => {
      const { keys } = shown(SHOWN[p]());
      const sent = Object.keys(signedOutMessages(p, 'en')).filter((k) => k.startsWith('error.'));
      expect(sent.filter((k) => !keys.has(k))).toEqual([]);
      expect(sent.length).toBeLessThan(ERROR_KEYS.length / 5);
    });

    it(`${p}: every entry names a message, and the same keys go out in each language the page renders`, () => {
      const list: readonly string[] = SIGNED_OUT_MESSAGES[p];
      for (const entry of list) expect(KEYS.some((k) => inSignedOutList([entry], k)), entry).toBe(true);
      const english = signedOutMessages(p, 'en');
      expect(Object.keys(english).length).toBeGreaterThan(0);
      for (const key of Object.keys(english)) {
        expect(inSignedOutList(list, key), key).toBe(true);
        expect(english[key as keyof typeof english]).toEqual((en as Record<string, unknown>)[key]);
      }
      if (p === 'client') return;
      const spanish = signedOutMessages(p, 'es');
      expect(Object.keys(spanish)).toEqual(Object.keys(english));
      for (const key of Object.keys(spanish)) {
        expect(spanish[key as keyof typeof spanish]).toEqual((es as Record<string, unknown>)[key]);
      }
    });
  }

  it('the sign-in list holds each answer its forms can show', () => {
    const sent = Object.keys(signedOutMessages('sign_in', 'en'));
    // Q-0100, Q-0091, Q-0695: the forms' answers; "unavailable" shows error.db_unavailable.
    for (const code of [...unionOf('app/sign-in/SignInForm.tsx', 'SignInError'), ...unionOf('components/auth/InviteCodeForm.tsx', 'InviteCodeError')]) {
      expect(sent, code).toContain(code === 'unavailable' ? 'error.db_unavailable' : `error.${code}`);
    }
    expect(sent).toContain('common.sign_in.title');
    expect(sent).toContain('error.captcha_unavailable');
    expect(sent).not.toContain('error.page_not_found');
    expect(sent.some((k) => k.startsWith('common.notifications.'))).toBe(false);
  });

  it('the client list holds the client words and the five refusals the page names', () => {
    const sent = Object.keys(signedOutMessages('client', 'en'));
    expect(sent.filter((k) => k.startsWith('error.')).sort()).toEqual([
      'error.client_email_mismatch',
      'error.client_verify_throttled',
      'error.selection_locked',
      'error.share_link_expired',
      'error.share_link_unavailable',
    ]);
    const clientWords = KEYS.filter((k) => k.startsWith('client.'));
    expect(sent.filter((k) => k.startsWith('client.'))).toEqual(clientWords);
    expect(() => signedOutMessages('client', 'es')).toThrow('English only');
  });

  it('the sign-in and client pages read their providers from their lists', () => {
    const signIn = readFileSync(page('app/sign-in/page.tsx'), 'utf8');
    expect(signIn).not.toMatch(/catalogFor\(/);
    expect(signIn).toContain("messages={signedOutMessages('sign_in', language)}");
    const client = readFileSync(page('app/(client)/c/[token]/page.tsx'), 'utf8');
    expect(client).not.toMatch(/catalogFor\(/);
    expect(client.match(/messages=\{signedOutMessages\('client', 'en'\)\}/g)).toHaveLength(2);
  });

  it('the check fails, naming the key and its file, when a list leaves out a message its page shows', () => {
    expect(missingFor('not_found', ['common.disclaimer'])).toEqual([
      'common.back_to_projects (app/not-found.tsx)',
      'error.page_not_found (app/not-found.tsx)',
    ]);
    const signIn = missingFor('sign_in', SIGNED_OUT_MESSAGES.sign_in.filter((k) => k !== 'error.password_wrong'));
    expect(signIn).toEqual(['error.password_wrong (app/sign-in/SignInForm.tsx)']);
    const client = missingFor('client', SIGNED_OUT_MESSAGES.client.filter((k) => k !== 'error.selection_locked'));
    expect(client).toHaveLength(1);
    expect(client[0]).toMatch(/^error\.selection_locked \(components\/client\/\w+\.tsx\)$/);
  });

  it('gives the same frozen object each time, and a whole key never matches a longer one', () => {
    const first = signedOutMessages('not_found', 'en');
    expect(Object.isFrozen(first)).toBe(true);
    expect(signedOutMessages('not_found', 'en')).toBe(first);
    expect(inSignedOutList(['common.cancel'], 'common.cancel_all')).toBe(false);
    expect(inSignedOutList(['client.'], 'client.approve')).toBe(true);
  });
});

describe('EZD-2108 AC-EZD-2108-3: the same text as before, and no more code for the browser', () => {
  it('each message the fallback sends is the text the page showed before, in both languages', () => {
    for (const language of ['en', 'es'] as const) {
      const before = catalogFor('sign_in', language) as Record<string, unknown>;
      const now = signedOutMessages('not_found', language) as Record<string, unknown>;
      for (const key of SIGNED_OUT_MESSAGES.not_found) expect(now[key], `${language} ${key}`).toEqual(before[key]);
    }
  });

  it('the lists are server code: no file the browser loads for a signed-out page imports them', () => {
    const lists = [page('server/messages/signed-out-messages.ts'), page('server/messages/pages/signed-out.ts')];
    for (const entry of ['app/not-found.tsx', 'app/sign-in/page.tsx', 'app/(client)/c/[token]/page.tsx']) {
      // The page file is a server component: it alone reads the lists.
      expect(readFileSync(page(entry), 'utf8'), entry).not.toMatch(/^['"]use client['"]/);
      const browser = [...browserFiles([page(entry)])].filter((f) => f !== page(entry));
      expect(browser.length, entry).toBeGreaterThan(0);
      for (const file of browser) {
        const imports = scanFile(file).imports.map((spec) => resolveImport(file, spec));
        for (const list of lists) expect(imports, rel(file)).not.toContain(list);
      }
    }
  });

  it('the client link budget the gate measures js-size:client-link against is unchanged', () => {
    // 11 Budgets: 200 KB for the client link page; the budgets count 1 KB as 1,000 bytes (budgets.mjs KB_BYTES).
    expect((BUDGETS['download.client-link'] as { value: number }).value).toBe(200_000);
  });
});
