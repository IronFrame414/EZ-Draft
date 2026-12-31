// EZD-2065 (AC-EZD-2065-1, AC-EZD-2065-3; Q-0814; CLAUDE.md rule 11): the editor page sends with its HTML only the
// messages its first-load code uses. Words only a lazy screen uses are in that screen's own list
// (screen-prefixes.ts) and load with its code.
// AC-1: the editor page's inline messages, measured as scripts/perf measures them (inline-messages.mjs) at the page
// the perf check opens (/dev/benchmark-plan: the editor's pageMessages and the not-found page's own three messages, EZD-2108),
// are at least 15% of the inline-messages.editor cap (budgets.mjs) smaller than with the prefixes as they were before
// EZD-2065, and within the cap. Both sizes are measured on today's catalog, so words a later ticket adds to the
// editor's first load grow both and leave this room for the cap; no budget value changes.
// AC-3: every prefix of the editor page is listed with a first-load file that uses it; a prefix only lazy screens use
// fails, by name.
// AC-EZD-2065-4 (the gate passes): the gate's unit step runs this file with page-messages-coverage.test.ts,
// pages-split.test.ts and screen-messages.test.ts, and its e2e step (e2e/perf-check.spec.ts) measures the real
// editor page's inline messages against the unchanged inline-messages.editor cap.
import { describe, expect, it } from 'vitest';
import { BUDGETS } from '../../../../scripts/perf/budgets.mjs';
import { inlineMessagesOf } from '../../../../scripts/perf/inline-messages.mjs';
import { catalogFor } from './catalog';
import { en } from './catalogs/en';
import {
  UNRESOLVED_PREFIXES,
  apiRoutesFor,
  entriesOf,
  pageGraph,
  screensOf,
  usesOf,
} from './message-usage.test-helpers';
import type { Uses } from './message-usage.test-helpers';
import { PAGE_MESSAGES, SHARED_PREFIXES } from './page-messages';
import { SCREEN_MESSAGES } from './screen-prefixes';
import { signedOutMessages } from './signed-out-messages';

const KEYS = Object.keys(en);
const OFFICE: Readonly<Record<string, unknown>> = catalogFor('office', 'en');

/** The editor prefixes EZD-2065 narrowed or took out: before, the editor page held each of them whole. */
const BEFORE_EZD_2065 = [
  'office.beam.',
  'office.cabinets.tile.pattern.',
  'office.catalog.',
  'office.ceiling.',
  'office.check.',
  'office.device.',
  'office.engineer.',
  'office.fixtures.mount_height',
  'office.inspector.',
  'office.left_panel.',
  'office.lock.',
  'office.pin.',
  'office.review.gap_back',
  'office.tools.',
  'office.versions.',
];

/** The office messages under the prefixes, in catalog order, as pageMessages builds them. */
function messagesUnder(prefixes: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(OFFICE)) if (prefixes.some((p) => key.startsWith(p))) out[key] = OFFICE[key];
  return out;
}

/** The inline messages of the perf check's editor page, through scripts/perf's own measure. */
function measured(prefixes: readonly string[]): number {
  const flight = [messagesUnder(prefixes), signedOutMessages('not_found', 'en')]
    .map((m, i) => `${i + 1}:["$","div",null,{"messages":${JSON.stringify(m)}}]`)
    .join('\n');
  const html = `<script>self.__next_f.push(${JSON.stringify([1, flight])})</script>`;
  const result = inlineMessagesOf(html) as { value: number; details: { objects: number } };
  expect(result.details.objects).toBe(2);
  return result.value;
}

const NOW: readonly string[] = [...SHARED_PREFIXES, ...PAGE_MESSAGES.editor];

describe('EZD-2065 AC-1: the editor page sends at least 15% less, and later tickets have room', () => {
  const cap = (BUDGETS['inline-messages.editor'] as { value: number }).value;

  it('the cap is the one budgets.mjs holds, unchanged', () => {
    // 11 Budgets via AC-EZD-1995-3: the EZD-1995 measure (24,612 bytes) + 10%, rounded up.
    expect(cap).toBe(Math.ceil(24612 * 1.1));
  });

  it('the moved messages weigh at least 15% of the cap, and the page is within it', () => {
    const now = measured(NOW);
    const before = measured([...NOW, ...BEFORE_EZD_2065]);
    expect(now).toBeLessThanOrEqual(cap);
    expect(before - now, `before ${before} bytes, now ${now} bytes, cap ${cap} bytes`).toBeGreaterThanOrEqual(
      Math.ceil(cap * 0.15),
    );
  });

  it('every message the editor page no longer sends is in the list of a screen it opens', () => {
    const screens = screensOf('editor');
    const screenLists: readonly string[] = [...screens.values()]
      .flat()
      .flatMap((n) => (SCREEN_MESSAGES as Record<string, readonly string[]>)[n] ?? []);
    const gone = Object.keys(messagesUnder([...NOW, ...BEFORE_EZD_2065])).filter(
      (k) => !NOW.some((p) => k.startsWith(p)),
    );
    expect(gone.length).toBeGreaterThan(0);
    expect(gone.filter((k) => !screenLists.some((p) => k.startsWith(p)))).toEqual([]);
  });
});

/** The first-load and lazy-screen uses of the editor page. */
function editorUses(): { firstLoad: Uses[]; lazy: Uses[] } {
  const withApi = (files: Iterable<string>): Uses[] => {
    const uses = usesOf(files, KEYS);
    return [uses, usesOf(pageGraph(apiRoutesFor(uses.apiUrls)).files, KEYS)];
  };
  const firstLoad = withApi(pageGraph(entriesOf('editor')).files);
  const lazy = [...screensOf('editor').keys()].flatMap((file) => withApi(pageGraph([file]).files));
  return { firstLoad, lazy };
}

/** A file in the uses that uses a message under the prefix, or null. */
function userOf(prefix: string, uses: readonly Uses[]): string | null {
  for (const u of uses) {
    for (const [key, file] of u.keys) if (key.startsWith(prefix)) return file;
    for (const [p, file] of u.prefixes) {
      if (p.startsWith(prefix) || (prefix.startsWith(p) && KEYS.some((k) => k.startsWith(prefix)))) return file;
    }
    for (const text of u.unresolved) {
      const file = text.slice(0, text.indexOf(':'));
      if ((UNRESOLVED_PREFIXES[file] ?? []).some((p) => p.startsWith(prefix) || prefix.startsWith(p))) return file;
    }
  }
  return null;
}

type Listing = { prefix: string; firstLoad: string | null; lazy: string | null };

function listing(prefixes: readonly string[], uses: { firstLoad: Uses[]; lazy: Uses[] }): Listing[] {
  return prefixes.map((prefix) => ({
    prefix,
    firstLoad: userOf(prefix, uses.firstLoad),
    lazy: userOf(prefix, uses.lazy),
  }));
}

/** The prefixes only lazy screens use: they belong in the screen's list (screen-prefixes.ts), not the page's. */
const lazyOnly = (rows: readonly Listing[]): string[] =>
  rows.filter((r) => r.firstLoad === null && r.lazy !== null).map((r) => r.prefix);

describe('EZD-2065 AC-3: every editor prefix has a first-load user', () => {
  const uses = editorUses();
  const rows = listing([...new Set(NOW)], uses);

  it('lists each prefix with a first-load file that uses it, and none is used only by lazy screens', () => {
    expect(rows.length).toBe(new Set(NOW).size);
    expect(
      lazyOnly(rows),
      'move these prefixes from app/src/server/messages/pages/editor.ts to the screen that uses them in screen-prefixes.ts',
    ).toEqual([]);
  });

  it('names a real first-load file, including the offline icon read through UNRESOLVED_PREFIXES', () => {
    const byPrefix = new Map(rows.map((r) => [r.prefix, r.firstLoad]));
    expect(byPrefix.get('office.inspector.empty')).toBe('editor/inspector/InspectorEmpty.tsx');
    expect(byPrefix.get('office.offline_icon.')).toBe('components/phone/OfflineStatusIcon.tsx');
    expect(byPrefix.get('field.offline_icon.')).toBe('components/phone/OfflineStatusIcon.tsx');
  });

  it('fails, naming the prefix, when a prefix only lazy screens use is put back on the editor page', () => {
    const back = listing(['office.engineer.', 'office.pin.', 'office.versions.action_'], uses);
    expect(lazyOnly(back)).toEqual(['office.engineer.', 'office.pin.']);
    expect(back.find((r) => r.prefix === 'office.engineer.')?.lazy).toMatch(/^editor\/inspector\//);
  });
});
