// EZD-2168 (a11y audit 2026-12-17 N1; AC-EZD-2168-1, AC-EZD-2168-2): the screens EZD-2122 left out name their
// safe-area insets too. As in safe-area-insets-css.test.ts, each rule keeps its old length (the value with the inset
// at 0) and adds the inset to it, so a screen with no notch or home bar lays out as before. The browser check with
// simulated insets is e2e/ezd-2168-safe-area-insets.spec.ts.
// AC-EZD-2168-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs this file and
// src/field-pack/safe-area-insets-css.test.ts, and its e2e step runs e2e/ezd-2168-safe-area-insets.spec.ts with
// e2e/ezd-2122-safe-area-insets.spec.ts and the field pack, field measure and client specs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = (f: string) =>
  readFileSync(path.join(src, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ');

// The declarations of the first rule whose selector is exactly `selector`.
function decls(file: string, selector: string): string[] {
  const text = css(file);
  const at = ` ${text}`.indexOf(` ${selector} {`);
  if (at < 0) throw new Error(`${selector} not in ${file}`);
  const body = text.slice(text.indexOf('{', at) + 1, text.indexOf('}', at));
  return body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
}

const TOP = 'env(safe-area-inset-top, 0px)';
const RIGHT = 'env(safe-area-inset-right, 0px)';
const BOTTOM = 'env(safe-area-inset-bottom, 0px)';
const LEFT = 'env(safe-area-inset-left, 0px)';
const ALL = `padding: ${TOP} ${RIGHT} ${BOTTOM} ${LEFT}`;

// Each screen the ticket names, with the old length of each rule from the file before this ticket.
const RULES: ReadonlyArray<{ what: string; file: string; selector: string; rules: string[] }> = [
  {
    what: 'the field pack lists (the phone frame main, sides)',
    file: 'components/phone/PhoneFrame.module.css',
    selector: '.main',
    rules: [`padding: 0 ${RIGHT} 0 ${LEFT}`],
  },
  {
    what: 'a phone screen with no footer (field measure) ends above the home bar',
    file: 'components/phone/PhoneFrame.module.css',
    selector: '.main:last-child',
    rules: [`padding-bottom: ${BOTTOM}`],
  },
  {
    what: "the editor's phone notice with no header above it (padding 16px before)",
    file: 'components/phone/EditorPhoneNotice.module.css',
    selector: 'main:first-child > .notice:first-child',
    rules: [`padding-top: calc(16px + ${TOP})`],
  },
  {
    what: 'the field pack tab bar, held sideways',
    file: 'field-pack/FieldPack.module.css',
    selector: '.tabBar',
    rules: [`padding-left: ${LEFT}`, `padding-right: ${RIGHT}`],
  },
  {
    what: 'the "could not load, Retry" line (88 px and 12 px before)',
    file: 'field-pack/PlanPanel.module.css',
    selector: '.failed',
    rules: [
      `right: calc(12px + ${RIGHT})`,
      `bottom: calc(88px + ${BOTTOM})`,
      `left: calc(12px + ${LEFT})`,
    ],
  },
  {
    what: "the detail view's bar (56 px, padding 0 4px 0 16px before)",
    file: 'field-pack/plan/PlanViews.module.css',
    selector: '.viewHeader',
    rules: ['min-height: 56px', `padding: ${TOP} 4px 0 16px`],
  },
  {
    what: 'the detail view (its drawing, zoom buttons and piece viewer) keeps clear of the notch and the home bar',
    file: 'field-pack/plan/PlanViews.module.css',
    selector: '.view',
    rules: ['box-sizing: border-box', `padding: 0 ${RIGHT} ${BOTTOM} ${LEFT}`],
  },
  {
    what: 'the field measure header (padding 10px 16px 10px before)',
    file: 'field-measure/FieldMeasure.module.css',
    selector: '.header',
    rules: [`padding: calc(10px + ${TOP}) 16px 10px`],
  },
  {
    what: 'the client page, held sideways',
    file: 'components/client/ClientPage.module.css',
    selector: '.frame',
    rules: [`padding: 0 ${RIGHT} 0 ${LEFT}`],
  },
  {
    what: 'the client page header (padding 14px 16px 0 before)',
    file: 'components/client/ClientPage.module.css',
    selector: '.header',
    rules: [`padding: calc(14px + ${TOP}) 16px 0`],
  },
  {
    what: 'the client Approve bar (padding 12px 16px before)',
    file: 'components/client/ClientPage.module.css',
    selector: '.actions',
    rules: [`padding: 12px 16px calc(12px + ${BOTTOM})`],
  },
  {
    what: "the client's full-screen plan",
    file: 'components/client/ClientPlans.module.css',
    selector: '.viewer',
    rules: ['box-sizing: border-box', ALL],
  },
  {
    what: "the client's compare sheet",
    file: 'components/client/CompareSheet.module.css',
    selector: '.sheet',
    rules: ['box-sizing: border-box', ALL],
  },
  {
    what: 'sign-in (padding 24px before)',
    file: 'components/auth/auth.module.css',
    selector: '.canvas',
    rules: [
      `padding: calc(24px + ${TOP}) calc(24px + ${RIGHT}) calc(24px + ${BOTTOM}) calc(24px + ${LEFT})`,
    ],
  },
  {
    what: "the editor frame's bottom edge (its status bar)",
    file: 'components/shell/EditorFrame.module.css',
    selector: '.frame',
    rules: [ALL],
  },
];

describe('EZD-2168 every phone screen clears the notch and the home bar', () => {
  for (const { what, file, selector, rules } of RULES) {
    it(`AC-EZD-2168-1 ${what} (${file} ${selector})`, () => {
      const d = decls(file, selector);
      for (const rule of rules) {
        expect(d).toContain(rule);
        // One declaration of the property, so nothing later in the rule undoes the inset.
        const property = rule.slice(0, rule.indexOf(':') + 1);
        expect(d.filter((x) => x.startsWith(property))).toHaveLength(1);
      }
    });
  }

  it('AC-EZD-2168-2 every inset falls back to 0, so a screen with none lays out as before', () => {
    for (const file of new Set(RULES.map((r) => r.file))) {
      const uses = css(file).match(/env\(safe-area-inset-[a-z]+[^)]*\)/g) ?? [];
      expect(uses.length).toBeGreaterThan(0);
      for (const u of uses) {
        // FieldPack.module.css .tabBar's bottom term is EZD-2122's, written without the fallback (0 by default).
        if (u === 'env(safe-area-inset-bottom)') continue;
        expect(u).toMatch(/^env\(safe-area-inset-(top|right|bottom|left), 0px\)$/);
      }
    }
  });
});
