// EZD-2170 (accessibility audit 2026-12-17 N2, N10 and the rest of A20; decided under Josh's 2026-12-17 delegation).
// Expected values: the WCAG 2 thresholds (4.5:1 reading text, 3:1 control outline), the audit's worked ratios
// (white on --ez-amber 2.57:1, on --ez-amber-strong 8.39:1, on --ez-red 4.33:1, on --ez-red-text 6.62:1, the
// --ez-border outline 1.30:1) and the token values in tokens.css. Ratios come from styles/contrast.ts.
// AC-EZD-2170-5 (the gate passes): the gate's unit step runs this file with the CSS tests the change touches
// (text-contrast-css, lock-ui-css, states-css), and its e2e step runs states.spec.ts, whose danger button colour
// probe moved to --ez-red-text.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLOR_TOKENS } from './color-tokens';
import { CONTROL_MIN, TEXT_MIN, contrastRatio } from './contrast';
import { cssDecls, whiteOnStatusFillRules } from './css-colour-rules';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..');
const T = COLOR_TOKENS as Record<string, string>;
const v = (name: string) => {
  const value = T[name];
  if (!value) throw new Error(`no colour token ${name}`);
  return value;
};
const read = (relPath: string) => readFileSync(path.join(srcDir, relPath), 'utf8');
const declsOf = (relPath: string, selector: string) =>
  cssDecls(read(relPath)).filter((d) => d.selector === selector);
const valueOf = (relPath: string, selector: string, property: string) =>
  declsOf(relPath, selector).find((d) => d.property === property)?.value;

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const rel = (f: string) => path.relative(srcDir, f);

describe('EZD-2170: the ratios behind the change, worked out from the token values', () => {
  const white = () => v('--ez-surface');

  it('AC-EZD-2170-1: white on --ez-amber-strong reaches 4.5:1; white on --ez-amber does not (audit 2.57:1)', () => {
    expect(contrastRatio(white(), v('--ez-amber-strong'))).toBeGreaterThanOrEqual(TEXT_MIN);
    expect(contrastRatio(white(), v('--ez-amber-strong'))).toBeCloseTo(8.39, 1);
    expect(contrastRatio(white(), v('--ez-amber'))).toBeLessThan(TEXT_MIN);
    expect(contrastRatio(white(), v('--ez-amber'))).toBeCloseTo(2.57, 1);
  });

  it('AC-EZD-2170-2: white on --ez-red-text reaches 4.5:1; white on --ez-red does not (audit 4.33:1)', () => {
    expect(contrastRatio(white(), v('--ez-red-text'))).toBeGreaterThanOrEqual(TEXT_MIN);
    expect(contrastRatio(white(), v('--ez-red-text'))).toBeCloseTo(6.62, 1);
    expect(contrastRatio(white(), v('--ez-red'))).toBeLessThan(TEXT_MIN);
    expect(contrastRatio(white(), v('--ez-red'))).toBeCloseTo(4.33, 1);
  });

  it('AC-EZD-2170-3: --ez-input-outline reaches 3:1 on white; --ez-border does not (audit 1.30:1)', () => {
    expect(contrastRatio(v('--ez-input-outline'), white())).toBeGreaterThanOrEqual(CONTROL_MIN);
    expect(contrastRatio(v('--ez-border'), white())).toBeLessThan(CONTROL_MIN);
    expect(contrastRatio(v('--ez-border'), white())).toBeCloseTo(1.3, 1);
  });
});

describe('EZD-2170 AC-4: a check stops white text on the light red and amber fills coming back', () => {
  it('AC-EZD-2170-4: the check finds white text on a --ez-red or --ez-amber background', () => {
    const found = [
      '.a { background: var(--ez-red); color: var(--ez-surface); }',
      '.b { background-color: var(--ez-amber); color: #fff; }',
      '.c {\n  color: white;\n  background: var(--ez-red);\n}',
      '@media (any-pointer: coarse) { .d { background: var(--ez-amber); color: var(--ez-surface); } }',
      '.e { background: var(--ez-red, red); color: #FFFFFF; }',
    ];
    for (const css of found) expect(whiteOnStatusFillRules(css), css).toHaveLength(1);
    expect(
      whiteOnStatusFillRules('.c {\n  color: white;\n  background: var(--ez-red);\n}')[0]!.line,
    ).toBe(3);
  });

  it('AC-EZD-2170-4: the darker fills, dots without text, tints and disabled states pass the check', () => {
    const allowed = [
      '.a { background: var(--ez-red-text); color: var(--ez-surface); }',
      '.b { background: var(--ez-amber-strong); color: var(--ez-surface); }',
      '.dot { background: var(--ez-amber); }',
      '.t { background: var(--ez-red-tint); color: var(--ez-red-text); }',
      '.w { background: var(--ez-amber-tint); color: var(--ez-amber-text); }',
      '.x:disabled { background: var(--ez-red); color: var(--ez-surface); }',
      '.r { border-color: var(--ez-red); color: var(--ez-surface); background: var(--ez-ink); }',
    ];
    for (const css of allowed) expect(whiteOnStatusFillRules(css), css).toEqual([]);
  });

  it('AC-EZD-2170-2/4: no CSS module sets white text on a --ez-red or --ez-amber background', () => {
    const files = walk(srcDir).filter((f) => f.endsWith('.module.css'));
    expect(files.length).toBeGreaterThan(100);
    const found = files.flatMap((f) =>
      whiteOnStatusFillRules(readFileSync(f, 'utf8')).map(
        (d) => `${rel(f)}:${d.line} ${d.selector} { ${d.property}: ${d.value} }`,
      ),
    );
    expect(found).toEqual([]);
  });
});

describe('EZD-2170 AC-1: lock-holder initials are white on --ez-amber-strong', () => {
  it('AC-EZD-2170-1: the Projects card badge fills and rings in --ez-amber-strong behind white text', () => {
    const file = 'components/projects/Projects.module.css';
    expect(valueOf(file, '.lockHolder', 'background')).toBe('var(--ez-amber-strong)');
    expect(valueOf(file, '.lockHolder', 'box-shadow')).toBe('0 0 0 1px var(--ez-amber-strong)');
    expect(valueOf(file, '.lockHolder', 'color')).toBe('var(--ez-surface)');
  });

  it('AC-EZD-2170-1: the editor holder avatar (white text from .avatar) fills and rings in --ez-amber-strong', () => {
    const file = 'editor/lock-ui/LockUi.module.css';
    expect(valueOf(file, '.avatar', 'color')).toBe('var(--ez-surface)');
    expect(valueOf(file, '.holder', 'background')).toBe('var(--ez-amber-strong)');
    expect(valueOf(file, '.holder', 'box-shadow')).toBe('0 0 0 1px var(--ez-amber-strong)');
  });
});

describe('EZD-2170 AC-2: white text on red buttons and pins sits on --ez-red-text', () => {
  const RED: [string, string][] = [
    ['components/states/StateButton.module.css', '.danger'],
    ['components/catalog-drawer/AddProductCard.module.css', '.deleteConfirm'],
    ['lazy/sheets-screen/SheetsScreen.module.css', '.checkGate'],
    ['lazy/reference/Markup.module.css', '.pin'],
    ['lazy/reference/Markup.module.css', '.pinBadge'],
    ['editor/tools/DrawingTools.module.css', '.pill'],
  ];
  it('AC-EZD-2170-2: each audit N10 rule has a --ez-red-text background behind white text', () => {
    for (const [file, selector] of RED) {
      expect(valueOf(file, selector, 'background'), `${file} ${selector}`).toBe(
        'var(--ez-red-text)',
      );
      expect(valueOf(file, selector, 'color'), `${file} ${selector}`).toBe('var(--ez-surface)');
    }
  });
  it('AC-EZD-2170-2: the filled danger buttons keep their edge the same colour as the fill', () => {
    expect(valueOf(RED[0]![0], '.danger', 'border-color')).toBe('var(--ez-red-text)');
    expect(valueOf(RED[1]![0], '.deleteConfirm', 'border')).toBe('1px solid var(--ez-red-text)');
  });
});

describe('EZD-2170 AC-3: phone, client and sign-in text boxes use --ez-input-outline', () => {
  const BOXES: [string, string][] = [
    ['field-pack/MeasurePanel.module.css', '.field'],
    ['field-pack/PhotoPanel.module.css', '.field'],
    ['field-pack/TasksPanel.module.css', '.taskEditBox'],
    ['field-measure/FieldMeasure.module.css', '.nameInput'],
    ['field-measure/FieldMeasure.module.css', '.field'],
    ['components/client/ClientComments.module.css', '.textarea'],
    ['components/client/SignatureCard.module.css', '.input'],
    ['components/auth/auth.module.css', '.input'],
  ];

  it('AC-EZD-2170-3: each text box the audit names is outlined in --ez-input-outline', () => {
    for (const [file, selector] of BOXES) {
      const border = valueOf(file, selector, 'border');
      expect(border, `${file} ${selector}`).toBe('1px solid var(--ez-input-outline)');
    }
  });

  // Any input, textarea or select in the four areas: no border rule on its class uses the light --ez-border grey.
  const AREAS = ['field-pack', 'field-measure', 'components/client', 'components/auth'];
  const TEXT_BOX = /<(input|textarea|select)\b(?:[^>]|=>)*?className=\{[^}]*?styles\.(\w+)/g;
  const STYLES_IMPORT = /import\s+(\w+)\s+from\s+'(\.[^']+\.module\.css)'/g;

  it('AC-EZD-2170-3/4: no text box on the field pack, field measure, client page or sign-in uses --ez-border', () => {
    const found: string[] = [];
    let boxes = 0;
    for (const area of AREAS) {
      for (const f of walk(path.join(srcDir, area))) {
        if (!f.endsWith('.tsx') || f.includes('.test.')) continue;
        const tsx = readFileSync(f, 'utf8');
        const sheet = [...tsx.matchAll(STYLES_IMPORT)].find((m) => m[1] === 'styles')?.[2];
        if (!sheet) continue;
        const css = cssDecls(readFileSync(path.join(path.dirname(f), sheet), 'utf8'));
        for (const m of tsx.matchAll(TEXT_BOX)) {
          const cls = m[2]!;
          boxes += 1;
          const own = css.filter((d) => new RegExp(`\\.${cls}(?![\\w-])`).test(d.selector));
          for (const d of own)
            if (d.property.startsWith('border') && d.value.includes('var(--ez-border)'))
              found.push(`${rel(f)} .${cls} -> ${d.selector} { ${d.property}: ${d.value} }`);
        }
      }
    }
    expect(boxes).toBeGreaterThanOrEqual(7);
    expect(found).toEqual([]);
  });

  it('AC-EZD-2170-3: office editor boxes are unchanged (they keep the outline the mockups draw)', () => {
    // The audit's decision: only sunlight (field) and public (client, sign-in) boxes move; the office Inspector
    // boxes keep the border grey, as the office mockups draw them.
    expect(valueOf('editor/inspector/InspectorPanel.module.css', '.input, .select', 'border')).toBe(
      '1px solid var(--ez-border)',
    );
  });
});
