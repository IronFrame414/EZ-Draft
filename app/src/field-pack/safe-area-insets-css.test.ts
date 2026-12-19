// EZD-2122 (audit 2026-12-11 A1; Q-0907; AC-EZD-2122-1, AC-EZD-2122-2): every style file that sits at a screen edge
// on a phone names its safe-area inset. Each rule keeps its old length (the value with the inset at 0) and adds the
// inset to it, so desktop and every browser without a home bar or notch lay out as before. The root viewport asks
// iOS for the insets (layout-pwa.test.tsx); without that every env() here is 0.
// AC-EZD-2122-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs this file and
// app/layout-pwa.test.tsx, and its e2e step runs e2e/ezd-2122-safe-area-insets.spec.ts with the field pack and phone
// specs, unchanged.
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

// The bottom sheets: 24 px under the last row (their padding before this ticket) plus the home bar.
const SHEET_PADDING = `padding: 8px 16px calc(24px + ${BOTTOM})`;
const NOTICE_BOTTOM = `bottom: calc(16px + var(--ez-bottom-bar, 0px) + ${BOTTOM})`;

// AC-EZD-2122-2 "a unit test lists each of these style files and checks its inset rule".
const BOTTOM_RULES: ReadonlyArray<{ what: string; file: string; selector: string; rule: string }> = [
  {
    what: 'the field pack tab bar',
    file: 'field-pack/FieldPack.module.css',
    selector: '.tabBar',
    rule: 'padding-bottom: env(safe-area-inset-bottom)',
  },
  {
    what: 'the Layers sheet',
    file: 'field-pack/LayersSheet.module.css',
    selector: '.sheet',
    rule: SHEET_PADDING,
  },
  {
    what: 'the photo sheet of the photo panel',
    file: 'field-pack/PhotoPanel.module.css',
    selector: '.sheet',
    rule: SHEET_PADDING,
  },
  {
    what: 'the "made on an older version" sheet',
    file: 'field-pack/StaleActionsSheet.module.css',
    selector: '.sheet',
    rule: SHEET_PADDING,
  },
  {
    what: 'the phone 3D viewer (room for the closed saved views sheet)',
    file: 'lazy/phone-3d/PhoneViewer3d.module.css',
    selector: '.viewer',
    rule: `padding-bottom: calc(52px + ${BOTTOM})`,
  },
  {
    what: "the phone 3D viewer's saved views sheet",
    file: 'lazy/phone-3d/PhoneViewer3d.module.css',
    selector: '.sheet',
    rule: `padding-bottom: ${BOTTOM}`,
  },
  {
    what: 'the toasts (Q-0907)',
    file: 'components/states/Toast.module.css',
    selector: '.viewport',
    rule: NOTICE_BOTTOM,
  },
  {
    what: 'the reload notice (Q-0907)',
    file: 'components/pwa/DeviceNotices.module.css',
    selector: '.reload',
    rule: NOTICE_BOTTOM,
  },
];

describe('EZD-2122 phone styles clear the home bar and the notch', () => {
  for (const { what, file, selector, rule } of BOTTOM_RULES) {
    it(`AC-EZD-2122-2 ${what} adds the bottom inset (${file} ${selector})`, () => {
      const d = decls(file, selector);
      expect(d).toContain(rule);
      const property = rule.slice(0, rule.indexOf(':') + 1);
      expect(d.filter((x) => x.startsWith(property))).toHaveLength(1);
    });
  }

  it('AC-EZD-2122-2 the 3D viewer inside the field pack tab keeps no bottom padding (the tab bar below it has the inset)', () => {
    expect(decls('lazy/phone-3d/PhoneViewer3d.module.css', '.field')).toContain('padding-bottom: 0');
  });

  it('AC-EZD-2122-1 the phone header adds the top and side insets to its 12 px and 16 px padding', () => {
    const d = decls('components/phone/PhoneHeader.module.css', '.header');
    expect(d).toContain(
      `padding: calc(12px + ${TOP}) calc(16px + ${RIGHT}) 12px calc(16px + ${LEFT})`,
    );
    expect(d.filter((x) => x.startsWith('padding'))).toHaveLength(1);
  });

  it('AC-EZD-2122-1 the editor frame adds the top and side insets', () => {
    const d = decls('components/shell/EditorFrame.module.css', '.frame');
    expect(d).toEqual(expect.arrayContaining(['position: fixed', 'inset: 0', 'box-sizing: border-box']));
    // EZD-2168 (AC-EZD-2168-1) adds the bottom inset for the editor's bottom status bar.
    expect(d).toContain(`padding: ${TOP} ${RIGHT} ${BOTTOM} ${LEFT}`);
    expect(d.filter((x) => x.startsWith('padding'))).toHaveLength(1);
  });

  it("AC-EZD-2122-1 the full-screen 3D viewer's header adds the top and side insets to its 12 px and 4 px padding", () => {
    const d = decls('lazy/phone-3d/PhoneViewer3d.module.css', '.header');
    expect(d).toContain(`padding: ${TOP} calc(12px + ${RIGHT}) 0 calc(4px + ${LEFT})`);
    expect(d.filter((x) => x.startsWith('padding'))).toHaveLength(1);
  });
});
