// EZD-1995 (AC-EZD-1995-1): each lazy screen's own messages, and the app build's loader that writes them out.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogFor } from './catalog';
import { pageMessages } from './page-messages';
import { SRC } from './message-usage.test-helpers';
import { SCREEN_MESSAGES, screenSlice } from './screen-messages';
import type { MessageScreen } from './screen-messages';

const OFFICE: Readonly<Record<string, unknown>> = catalogFor('office', 'en');
const SCREENS = Object.keys(SCREEN_MESSAGES) as MessageScreen[];
const loaderPath = join(SRC, '..', 'tools', 'screen-messages-loader.cjs');
const loader = createRequire(import.meta.url)(loaderPath) as {
  (this: { resourcePath: string; addDependency?: (f: string) => void }): string;
  sliceFor(screen: string): Record<string, unknown>;
};

describe('EZD-1995 AC-1: a lazy screen loads only its own messages', () => {
  it("a screen's slice is the office messages under its prefixes, unchanged, and never the whole catalog", () => {
    const whole = Object.keys(OFFICE).length;
    for (const screen of SCREENS) {
      const prefixes: readonly string[] = SCREEN_MESSAGES[screen];
      const slice = screenSlice(screen);
      expect(Object.keys(slice).length, screen).toBeGreaterThan(0);
      // The largest screen uses well under a tenth of the 3,000-message catalog.
      expect(Object.keys(slice).length, screen).toBeLessThan(whole / 10);
      for (const [key, value] of Object.entries(OFFICE)) {
        const wanted = prefixes.some((p) => key.startsWith(p));
        expect(Object.hasOwn(slice, key), `${screen} ${key}`).toBe(wanted);
        if (wanted) expect(slice[key]).toEqual(value);
      }
    }
  });

  it('the countertops screen gets its panel text and not the Users settings text', () => {
    const slice = screenSlice('countertops');
    expect(slice['office.countertops.panel.tab_pieces']).toBe('Pieces');
    expect(Object.keys(slice).some((k) => k.startsWith('office.users.'))).toBe(false);
  });

  it('the build loader writes the same slice for every screen', () => {
    for (const screen of SCREENS) {
      expect(loader.sliceFor(screen), screen).toEqual(screenSlice(screen));
      const deps: string[] = [];
      const source = loader.call({
        resourcePath: join(SRC, 'lib/messages/screens', `${screen}.messages.ts`),
        addDependency: (f) => deps.push(f),
      });
      expect(source.startsWith('export default {')).toBe(true);
      expect(JSON.parse(source.slice('export default '.length).replace(/;\n$/, ''))).toEqual(screenSlice(screen));
      expect(deps.map((d) => d.slice(d.lastIndexOf('/') + 1)).sort()).toEqual(['en.ts', 'screen-prefixes.ts']);
    }
  });

  it('the loader refuses a screen with no list and a file that is not a messages file', () => {
    expect(() => loader.sliceFor('nope')).toThrow(/no SCREEN_MESSAGES entry "nope"/);
    expect(() => loader.call({ resourcePath: join(SRC, 'lib/messages/t.ts') })).toThrow(/not a <screen>\.messages\.ts/);
  });
});

// EZD-2064 (AC-EZD-2064-2): a rule's own detail line is a catalog key under one prefix, office.check_detail., which
// the check list's screens load with the list; the editor page sends none of it. The registry note tells rule tickets
// to add keys only.
// AC-EZD-2064-4 (the gate passes): the gate's unit step runs this file with CheckResultsPanel.test.tsx, and its e2e
// step runs e2e/code-check.spec.ts and e2e/perf-check.spec.ts against the real pages.
describe('EZD-2064 per-rule detail lines in the message lists', () => {
  it('AC-EZD-2064-2 the check list screens hold office.check_detail. once, and the editor page does not', () => {
    for (const screen of ['check-panel', 'sheets-screen'] as const) {
      const prefixes: readonly string[] = SCREEN_MESSAGES[screen];
      expect(prefixes.filter((p) => p === 'office.check_detail.'), screen).toHaveLength(1);
    }
    expect(Object.keys(pageMessages('editor')).some((k) => k.startsWith('office.check_detail.'))).toBe(false);
  });

  it('AC-EZD-2064-2 the registry note says a rule ticket adds catalog keys and leaves the Check panel alone', () => {
    const note = readFileSync(join(SRC, 'lib/code-check/registry.ts'), 'utf8');
    expect(note).toContain('office.check_detail.<rule_id>.<status>');
    expect(note).toContain('never edit CheckResultsPanel.tsx or CheckResultsPanel.test.tsx');
  });

  it('AC-EZD-2064-3 the check list loads the R3-089 and P-010 lines from their new keys, and no longer the old ones', () => {
    // The two lines moved, none added, so the list's own messages do not grow; the perf check (e2e/perf-check.spec.ts)
    // measures the panel's download against its unchanged budget.
    const slice = screenSlice('check-panel');
    expect(slice['office.check_detail.r3_089.cannot_check']).toBe('No door drawn in {object}');
    expect(slice['office.check_detail.p_010.fail']).toBe('No drain connection drawn for {object}');
    // Rule tickets add their own detail keys (app/src/lib/code-check/registry.ts); EZD-2064's two are the only R3/P ones
    // besides EZD-639's R314 lines, which name NE4-121 to 123 (assumptions/EZD-639.md Settled "Smoke alarms beside
    // EZD-617").
    // EZD-646 adds R3-045's line, which names the top switch (assumptions/EZD-646.md Settled "R3-045 and NE2-124").
    const ezd639 = ['r3_121.fail', 'r3_124.cannot_check', 'r3_124.fail', 'r3_125.cannot_check', 'r3_125.fail', 'r3_045.fail'];
    expect(
      Object.keys(slice)
        .filter((k) => /^office\.check_detail\.(r3|p)_/.test(k))
        .filter((k) => !ezd639.some((e) => k === `office.check_detail.${e}`)),
    ).toHaveLength(2);
    expect(Object.hasOwn(OFFICE, 'office.check_panel.no_door')).toBe(false);
    expect(Object.hasOwn(OFFICE, 'office.check.no_drain')).toBe(false);
  });
});
