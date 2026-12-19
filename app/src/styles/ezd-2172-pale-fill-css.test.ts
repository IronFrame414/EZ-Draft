// EZD-2172 AC-3 (a11y audit 2026-12-17 N11): the pale-text check (styles/css-colour-rules.ts paleTextRules, Q-0924)
// also reads fill:, which colours SVG text. The three fills the audit found (CountertopsView.module.css .seamLabel,
// ImportReview.module.css .underlay, SheetsScreen.module.css .watermark) are not reading text and are allowed by
// file and selector; any other pale fill fails. The whole-repo run is text-contrast-css.test.ts.
// AC-EZD-2172-4 (the gate passes): the gate's unit step runs this file.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALE_FILL_ALLOWED, cssDecls, paleTextRules } from './css-colour-rules';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('EZD-2172 AC-3: the pale-text check reads fill:', () => {
  it('AC-EZD-2172-3: a fill: with slate-300, slate-400, --ez-red or --ez-amber outside a disabled state is found', () => {
    for (const css of [
      '.label { fill: var(--ez-slate-400); }',
      '.label { fill: var(--ez-slate-300); }',
      '.mark text { fill: var(--ez-red); }',
      '@media (any-pointer: coarse) { .t { fill: var(--ez-amber); } }',
    ])
      expect(paleTextRules(css), css).toHaveLength(1);
    const [d] = paleTextRules('.a {\n  stroke: none;\n  fill: var(--ez-slate-400);\n}');
    expect(d).toMatchObject({ property: 'fill', line: 3 });
  });

  it('AC-EZD-2172-3: dark fills, disabled states and other properties pass', () => {
    for (const css of [
      '.t { fill: var(--ez-slate-500); }',
      '.t { fill: var(--ez-ink); }',
      '.t:disabled { fill: var(--ez-slate-300); }',
      '.t { stroke: var(--ez-slate-300); }',
      '.t { fill-opacity: 0.25; }',
    ])
      expect(paleTextRules(css), css).toEqual([]);
  });

  it('AC-EZD-2172-3: the allowed fills are the audit three, only in their own file and selector', () => {
    expect(PALE_FILL_ALLOWED.map(([f, s]) => `${f} ${s}`).sort()).toEqual([
      'editor/import-review/ImportReview.module.css .underlay',
      'lazy/countertops/CountertopsView.module.css .seamLabel',
      'lazy/sheets-screen/SheetsScreen.module.css .watermark',
    ]);
    for (const [file, selector] of PALE_FILL_ALLOWED) {
      const css = readFileSync(path.join(src, file), 'utf8');
      // the pale fill is there and is found without the file …
      expect(
        paleTextRules(css).filter((d) => d.selector === selector && d.property === 'fill'),
        `${file} ${selector}`,
      ).toHaveLength(1);
      // … and left out with it
      expect(
        paleTextRules(css, file).filter((d) => d.property === 'fill'),
        file,
      ).toEqual([]);
      // the same selector in another file is not allowed
      const same = cssDecls(css).find((d) => d.selector === selector && d.property === 'fill')!;
      expect(
        paleTextRules(`${selector} { fill: ${same.value}; }`, 'other/Other.module.css'),
      ).toHaveLength(1);
    }
  });
});
