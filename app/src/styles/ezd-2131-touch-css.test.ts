// EZD-2131 (AC-EZD-2131-2, AC-EZD-2131-3; a11y audit 2026-12-11 A14; 11 Non-functional requirements "iPad touch
// targets at least 44 px"): the Reference, Takeoff and catalog card controls get their 44 px size
// (var(--ez-touch-target)) only inside `@media (any-pointer: coarse)`, written after the desktop rule, and the desktop
// rules carry no such size. The Reference comment pin and the card's price-source dot carry the shared touch class
// (styles/touch.module.css .hitArea), which has no rule outside the coarse block. WasteByMaterial is drawn by no page
// yet, so its waste box is held here only. The parser is a copy of ezd-2129-touch-css.test.ts.
// AC-EZD-2131-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2131-ipad-reference-takeoff-catalog-touch.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');

type Rule = { media: string | null; sels: string[]; decls: string[]; at: number };

function cssRules(text: string): Rule[] {
  const s = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'");
  const out: Rule[] = [];
  const stack: { prelude: string; isMedia: boolean }[] = [];
  let buf = '';
  for (const ch of s) {
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      stack.push({ prelude, isMedia: prelude.startsWith('@media') });
      continue;
    }
    if (ch === '}') {
      const top = stack.pop();
      if (top && !top.isMedia) {
        out.push({
          media: stack.find((x) => x.isMedia)?.prelude ?? null,
          sels: top.prelude.split(',').map((x) => x.trim()),
          decls: buf
            .split(';')
            .map((d) => d.trim())
            .filter((d) => d.length > 0),
          at: out.length,
        });
      }
      buf = '';
      continue;
    }
    buf += ch;
  }
  return out;
}

const COARSE = '@media (any-pointer: coarse)';
const T = 'var(--ez-touch-target)';
const H = [`min-height: ${T}`];
const WH = [`min-width: ${T}`, `min-height: ${T}`];
const SELECT = ['box-sizing: border-box', `height: ${T}`];

const MARKUP = 'lazy/reference/Markup.module.css';
const PANEL = 'lazy/reference/ReferencePanel.module.css';
const VERSIONS = 'lazy/reference/ReferenceVersions.module.css';
const LAYOUT = 'lazy/reference/LayoutSelect.module.css';
const TAKEOFF = 'lazy/takeoff-screen/TakeoffScreen.module.css';
const WASTE = 'components/takeoff/WasteByMaterial.module.css';
const CARD = 'components/catalog-drawer/AddProductCard.module.css';

// [file, selector, coarse declarations]
const CASES: Array<[string, string, string[]]> = [
  [MARKUP, '.input', ['box-sizing: border-box', ...H]],
  [MARKUP, '.link', WH],
  [MARKUP, '.post', WH],
  [MARKUP, '.tool', H],
  [MARKUP, '.row', H],
  [PANEL, '.layerName', WH],
  [PANEL, '.slider', WH],
  [PANEL, '.select', SELECT],
  [PANEL, '.menuItem', H],
  [PANEL, '.layer', [`height: ${T}`]],
  [VERSIONS, '.input', H],
  [LAYOUT, '.select', ['box-sizing: border-box', `min-width: ${T}`, `height: ${T}`]],
  [TAKEOFF, '.select', SELECT],
  [TAKEOFF, '.rowButton', H],
  [TAKEOFF, '.linkButton', WH],
  [TAKEOFF, '.wasteInput', ['box-sizing: border-box', ...H]],
  [TAKEOFF, '.tradeRow', H],
  [WASTE, '.input', ['box-sizing: border-box', `height: ${T}`]],
  [CARD, '.close', WH],
  [CARD, '.star', WH],
  [CARD, '.mode', H],
  [CARD, '.chip', WH],
  [CARD, '.read', WH],
  [CARD, '.input', H],
  [CARD, '.add', WH],
  [CARD, '.addPlace', WH],
  [CARD, '.deleteConfirm', WH],
];

const FILES = [MARKUP, PANEL, VERSIONS, LAYOUT, TAKEOFF, WASTE, CARD];

// What a coarse block of these files may set: sizes, the place of a control and the invisible tap area. Nothing
// drawn (no colour, border, font or background).
const SIZING =
  /^(min-width|min-height|width|height|box-sizing|position|top|bottom|left|right|content|display|align-items|justify-content): /;

describe('EZD-2131 Reference, Takeoff and catalog card touch targets CSS', () => {
  it.each(CASES)('%s %s is 44 px only on a coarse pointer', (file, sel, coarse) => {
    const rules = cssRules(read(file));
    const base = rules.filter((r) => r.media === null && r.sels.includes(sel));
    expect(base.length, `${sel} desktop rule`).toBeGreaterThan(0);
    const baseDecls = base.flatMap((r) => r.decls);
    for (const d of coarse) expect(baseDecls).not.toContain(d);
    const touch = rules.filter((r) => r.media === COARSE && r.sels.includes(sel));
    expect(touch.length, `${sel} coarse rule`).toBeGreaterThan(0);
    const decls = touch.flatMap((r) => r.decls);
    for (const d of coarse) expect(decls).toContain(d);
    const lastBase = Math.max(-1, ...base.map((r) => r.at));
    expect(Math.min(...touch.map((r) => r.at))).toBeGreaterThan(lastBase);
  });

  it.each(FILES)('%s: the new touch sizes are only inside the coarse block', (file) => {
    const rules = cssRules(read(file));
    expect(rules.some((r) => r.media === COARSE)).toBe(true);
    for (const r of rules) {
      if (r.media === COARSE) for (const d of r.decls) expect(d, r.sels.join(', ')).toMatch(SIZING);
    }
    // Outside the coarse block the token stays where it was before this ticket: Export CSV (EZD-3068 removed Back to
    // takeoff, which the Takeoff header tab replaced).
    const outside = rules
      .filter((r) => r.media !== COARSE && r.decls.some((d) => d.includes(T)))
      .flatMap((r) => r.sels);
    expect(outside).toEqual(file === TAKEOFF ? ['.exportButton'] : []);
  });

  it('AC-EZD-2131-2 the comment pin and the price-source dot carry the shared touch.hitArea class', () => {
    const layer = read('lazy/reference/MarkupLayer.tsx');
    expect(layer).toContain("import touch from '../../styles/touch.module.css';");
    expect(layer).toContain("className={`${styles.pin} ${touch.hitArea} ${on ? styles.on : ''}`}");
    const rows = read('components/catalog-drawer/FieldRows.tsx');
    expect(rows).toContain("import touch from '../../styles/touch.module.css';");
    expect(rows).toContain(
      'className={`${styles.dot} ${styles.dotButton} ${touch.hitArea} ${styles[`dot_${level}`]}`}',
    );
    // The drawn sizes stay: the pin 22 x 22, the dot 8 x 8 inside 8 px of padding.
    const markup = cssRules(read(MARKUP));
    const pin = markup
      .filter((r) => r.media === null && r.sels.includes('.pin'))
      .flatMap((r) => r.decls);
    expect(pin).toContain('width: 22px');
    expect(pin).toContain('height: 22px');
    // The shared class sets `position: relative`; on the plan the pin keeps its own place.
    const kept = markup.filter((r) => r.media === COARSE && r.sels.includes('.anchor > .pin'));
    expect(kept.flatMap((r) => r.decls)).toEqual(['position: absolute']);
    const card = cssRules(read(CARD));
    const dot = card
      .filter((r) => r.media === null && r.sels.includes('.dot'))
      .flatMap((r) => r.decls);
    expect(dot).toContain('width: 8px');
    expect(dot).toContain('height: 8px');
    const button = card
      .filter((r) => r.media === null && r.sels.includes('.dotButton'))
      .flatMap((r) => r.decls);
    expect(button).toContain('padding: 8px');
    // Outside the coarse block the shared file has no rule at all, so a mouse sees no change; the area is 44 px
    // around the control's middle and draws nothing.
    const shared = cssRules(read('styles/touch.module.css'));
    expect(shared.filter((r) => r.media !== COARSE)).toEqual([]);
    const area = shared.filter((r) => r.sels.includes('.hitArea::after'));
    expect(area).toHaveLength(1);
    const side = `min(0px, calc(50% - ${T} / 2))`;
    expect(area[0]!.decls).toEqual([
      "content: ''",
      'position: absolute',
      `top: ${side}`,
      `bottom: ${side}`,
      `left: ${side}`,
      `right: ${side}`,
    ]);
  });

  it('on a touch screen the long layer list counts its window in 44 px rows', () => {
    const panel = read('lazy/reference/ReferencePanel.tsx');
    expect(panel).toContain('export const REFERENCE_ROW_PX = 28;');
    expect(panel).toContain('export const REFERENCE_TOUCH_ROW_PX = 44;');
    expect(panel).toContain("window.matchMedia('(any-pointer: coarse)').matches");
  });
});
