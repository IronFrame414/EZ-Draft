// EZD-2228 (accessibility audit 2027-01-02 P1, P10 and the matching part of P13; vault/plans/audit-a11y-ipad-2027-01-02.md).
// AC-EZD-2228-1: every var(--ez-*) a stylesheet reads is defined: in tokens.css, in a stylesheet's own custom property,
// or as a next/font variable (styles/fonts.ts). The old --ez-ink-2 and --ez-slate-100 are caught.
// AC-EZD-2228-3: the audit's P10 rules use --ez-cobalt-text on the cobalt tint and --ez-input-outline on the two new
// screens' boxes. Expected values: the WCAG 2 thresholds (4.5:1 text, 3:1 outline) and the audit's worked ratios
// (--ez-cobalt on the tint 4.42:1, --ez-cobalt-text on it 6.84:1, --ez-slate-300 on white 2.55:1, --ez-input-outline
// 3.35:1). Ratios come from styles/contrast.ts and the token values in color-tokens.ts.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLOR_TOKENS } from './color-tokens';
import { CONTROL_MIN, TEXT_MIN, contrastRatio } from './contrast';
import { colourOnBackgroundRules, cssDecls, ezVarsDeclared, undefinedEzVars } from './css-colour-rules';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..');
const T = COLOR_TOKENS as Record<string, string>;
const v = (name: string) => {
  const value = T[name];
  if (!value) throw new Error(`no colour token ${name}`);
  return value;
};
const read = (relPath: string) => readFileSync(path.join(srcDir, relPath), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const rel = (f: string) => path.relative(srcDir, f);
const stylesheets = () =>
  Object.fromEntries(
    walk(srcDir)
      .filter((f) => f.endsWith('.css'))
      .map((f) => [rel(f), readFileSync(f, 'utf8')]),
  );

// The names a stylesheet may read: tokens.css, any stylesheet's own --ez-* declaration, and the next/font variables.
function definedNames(sheets: Record<string, string>): Set<string> {
  const defined = new Set<string>(ezVarsDeclared(read('styles/tokens.css')));
  for (const source of Object.values(sheets)) for (const n of ezVarsDeclared(source)) defined.add(n);
  for (const m of read('styles/fonts.ts').matchAll(/variable:\s*'(--ez-[\w-]+)'/g)) defined.add(m[1]!);
  return defined;
}

describe('EZD-2228 AC-1: every --ez-* token a stylesheet reads is defined', () => {
  it('AC-EZD-2228-1: the check catches --ez-ink-2 and --ez-slate-100 as the stylesheets had them', () => {
    const defined = definedNames(stylesheets());
    expect(defined.has('--ez-ink-2')).toBe(false);
    expect(defined.has('--ez-slate-100')).toBe(false);
    const before = {
      'lazy/elevation-view/ElevationView.module.css': '.zoneLine {\n  stroke: var(--ez-ink-2);\n  stroke-width: 1;\n}\n',
      'components/catalog-drawer/CatalogDrawer.module.css': '.tag {\n  background: var(--ez-slate-100);\n}\n',
    };
    expect(undefinedEzVars(before, defined)).toEqual([
      'components/catalog-drawer/CatalogDrawer.module.css: --ez-slate-100',
      'lazy/elevation-view/ElevationView.module.css: --ez-ink-2',
    ]);
    // A var() with a fallback still counts as a read of the name.
    expect(undefinedEzVars({ x: 'a { color: var( --ez-ink-2 , #000); }' }, defined)).toEqual(['x: --ez-ink-2']);
  });

  it('AC-EZD-2228-1: the fonts and a stylesheet-local property count as defined', () => {
    const defined = definedNames(stylesheets());
    for (const n of ['--ez-font-sans', '--ez-font-mono', '--ez-bottom-bar', '--ez-slate-700', '--ez-divider'])
      expect(defined.has(n), n).toBe(true);
  });

  it('AC-EZD-2228-1: no stylesheet under app/src reads an undefined --ez-* name', () => {
    const sheets = stylesheets();
    expect(Object.keys(sheets).length).toBeGreaterThan(50);
    expect(undefinedEzVars(sheets, definedNames(sheets))).toEqual([]);
  });

  it('AC-EZD-2228-1/2: the Elevation zone lines, zone outlines and labels draw in --ez-slate-700', () => {
    const decls = cssDecls(read('lazy/elevation-view/ElevationView.module.css'));
    const value = (selector: string, property: string) =>
      decls.find((d) => d.selector === selector && d.property === property)?.value;
    expect(value('.zoneLine', 'stroke')).toBe('var(--ez-slate-700)');
    expect(value('.zoneArea', 'stroke')).toBe('var(--ez-slate-700)');
    expect(value('.zoneText', 'fill')).toBe('var(--ez-slate-700)');
    expect(value('.zoneLineChosen', 'stroke')).toBe('var(--ez-cobalt)');
    // The audit: --ez-slate-700 is 10.13:1 on white.
    expect(contrastRatio(v('--ez-slate-700'), v('--ez-surface'))).toBeCloseTo(10.13, 1);
  });
});

// Audit P10: the rules that put selected text on the cobalt tint, and the two new screens' box outlines.
const TINT_TEXT_RULES: readonly [file: string, selector: string][] = [
  ['components/settings/code-edition/CodeRules.module.css', ".chip[aria-pressed='true']"],
  ['components/settings/code-edition/CodeRules.module.css', '.companyTag'],
  ['components/settings/defaults/DefaultsForm.module.css', ".chip[aria-pressed='true']"],
  ['components/settings/defaults/ShortcutsTable.module.css', ".key[aria-pressed='true']"],
  ['components/settings/libraries/Libraries.module.css', '.chipOn'],
  ['components/settings/users/Roles.module.css', '.chipOn'],
  ['editor/electrical/DeviceToolbar.module.css', ".item[aria-pressed='true']"],
  ['editor/import-review/ImportReview.module.css', '.meshOn'],
  ['editor/inspector/InspectorPanel.module.css', ".tile[aria-checked='true']"],
  ['lazy/phone-3d/PhoneViewer3d.module.css', ".tool[aria-pressed='true']"],
  ['lazy/render-setup/RenderSetup.module.css', ".tool[aria-pressed='true']"],
];
const OUTLINE_RULES: readonly [file: string, selector: string][] = [
  ['editor/import-review/LayoutReview.module.css', '.input, .select'],
  ['editor/import-review/LayoutReview.module.css', '.button'],
  ['editor/plan/WallHeightsStep.module.css', '.input'],
  ['editor/plan/WallHeightsStep.module.css', '.button'],
];
const tokenOf = (value: string) => /var\(\s*(--ez-[\w-]+)\s*\)/.exec(value)?.[1];

describe('EZD-2228 AC-3: selected text on the cobalt tint and the new screens\' box outlines pass', () => {
  it('AC-EZD-2228-3: the ratios behind the change, from the token values', () => {
    const tint = v('--ez-cobalt-tint');
    expect(contrastRatio(v('--ez-cobalt'), tint)).toBeLessThan(TEXT_MIN);
    expect(contrastRatio(v('--ez-cobalt'), tint)).toBeCloseTo(4.42, 1);
    expect(contrastRatio(v('--ez-cobalt-text'), tint)).toBeGreaterThanOrEqual(TEXT_MIN);
    expect(contrastRatio(v('--ez-cobalt-text'), tint)).toBeCloseTo(6.84, 1);
    const white = v('--ez-surface');
    expect(contrastRatio(v('--ez-slate-300'), white)).toBeLessThan(CONTROL_MIN);
    expect(contrastRatio(v('--ez-slate-300'), white)).toBeCloseTo(2.55, 1);
    expect(contrastRatio(v('--ez-input-outline'), white)).toBeGreaterThanOrEqual(CONTROL_MIN);
    expect(contrastRatio(v('--ez-input-outline'), white)).toBeCloseTo(3.35, 1);
  });

  it('AC-EZD-2228-3: each rule the audit names sets --ez-cobalt-text on the tint, at least 4.5:1', () => {
    for (const [file, selector] of TINT_TEXT_RULES) {
      const rule = colourOnBackgroundRules(read(file)).find((r) => r.selector === selector);
      expect(rule, `${file} ${selector}`).toBeDefined();
      expect(rule!.background, `${file} ${selector}`).toBe('var(--ez-cobalt-tint)');
      expect(rule!.color, `${file} ${selector}`).toBe('var(--ez-cobalt-text)');
      expect(contrastRatio(v('--ez-cobalt-text'), v('--ez-cobalt-tint'))).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });

  it('AC-EZD-2228-3: no rule anywhere puts text under 4.5:1 on the cobalt tint', () => {
    const found: string[] = [];
    let seen = 0;
    for (const [file, source] of Object.entries(stylesheets())) {
      for (const r of colourOnBackgroundRules(source)) {
        if (tokenOf(r.background) !== '--ez-cobalt-tint') continue;
        const color = tokenOf(r.color);
        if (!color || !T[color]) continue;
        seen += 1;
        if (contrastRatio(T[color], v('--ez-cobalt-tint')) < TEXT_MIN) found.push(`${file}:${r.line} ${r.selector}`);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(TINT_TEXT_RULES.length);
    expect(found).toEqual([]);
  });

  it('AC-EZD-2228-3: the import layout review and wall heights boxes are outlined in --ez-input-outline, at least 3:1', () => {
    for (const [file, selector] of OUTLINE_RULES) {
      const border = cssDecls(read(file)).find((d) => d.selector === selector && d.property === 'border')?.value;
      expect(border, `${file} ${selector}`).toBe('1px solid var(--ez-input-outline)');
      const bg = cssDecls(read(file)).find((d) => d.selector === selector && d.property === 'background')?.value;
      expect(bg, `${file} ${selector}`).toBe('var(--ez-surface)');
    }
    expect(contrastRatio(v('--ez-input-outline'), v('--ez-surface'))).toBeGreaterThanOrEqual(CONTROL_MIN);
  });

  it('AC-EZD-2228-3: the office text boxes the 2026-12-17 decision left in --ez-border are unchanged', () => {
    const border = cssDecls(read('editor/inspector/InspectorPanel.module.css')).find(
      (d) => d.selector === '.input, .select' && d.property === 'border',
    )?.value;
    expect(border).toBe('1px solid var(--ez-border)');
  });
});
