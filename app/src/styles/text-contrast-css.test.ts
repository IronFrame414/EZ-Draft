// EZD-2139 (Josh Q-0924, overrides Q-0906 B; audit vault/plans/audit-a11y-ipad-2026-12-11.md A20).
// Expected values: the WCAG 2 thresholds the acceptance criteria name (4.5:1 for reading text, 3:1 for a control
// outline or switch track) and the token values in tokens.css (04 Frame and visual system). Ratios are worked out
// from the token values with styles/contrast.ts, never read from a browser.
// AC-EZD-2139-5 (the gate passes): the gate's unit step runs this file with app/dev/tokens/page.test.tsx and the
// existing CSS tests it leaves unloosened (tokens, ToolRail, offline-input-css, states-css, touch-css), and its e2e
// step runs the five specs whose colour probes moved with the rules (typed-bar, offline-icon, shell-frame, projects,
// company-offline-look).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLOR_TOKENS } from './color-tokens';
import { CONTROL_MIN, TEXT_MIN, contrastRatio } from './contrast';
import { cssDecls, isDisabledSelector, paleTextRules } from './css-colour-rules';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, '..');
const T = COLOR_TOKENS as Record<string, string>;
const v = (name: string) => {
  const value = T[name];
  if (!value) throw new Error(`no colour token ${name}`);
  return value;
};

function moduleFiles(dir = srcDir, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) moduleFiles(full, out);
    else if (e.name.endsWith('.module.css')) out.push(full);
  }
  return out;
}
const rel = (f: string) => path.relative(srcDir, f);
const read = (relPath: string) => readFileSync(path.join(srcDir, relPath), 'utf8');
const declsOf = (relPath: string, selector: string) =>
  cssDecls(read(relPath)).filter((d) => d.selector === selector);
const valueOf = (relPath: string, selector: string, property: string) =>
  declsOf(relPath, selector).find((d) => d.property === property)?.value;

// The light backgrounds reading text sits on in the office editor, Settings and the field pack.
const LIGHT_BACKGROUNDS = [
  '--ez-surface',
  '--ez-canvas',
  '--ez-surface-sunken',
  '--ez-hover',
  '--ez-row-selected',
  '--ez-cobalt-tint',
  '--ez-red-tint',
  '--ez-amber-tint',
];
// Backgrounds a control outline or switch track is drawn against.
const CONTROL_BACKGROUNDS = ['--ez-surface', '--ez-canvas', '--ez-surface-sunken', '--ez-hover'];

describe('EZD-2139 AC-4: a check stops pale text colour rules coming back', () => {
  it('AC-EZD-2139-4: the check finds a color rule using slate-300, slate-400, --ez-red or --ez-amber outside a disabled state', () => {
    const added = [
      '.hint { color: var(--ez-slate-400); }',
      '.note {\n  margin: 0;\n  color: var(--ez-slate-300);\n}',
      '.error { color: var(--ez-red); }',
      '.warn { color: var(--ez-amber); }',
      '@media (any-pointer: coarse) { .x { color: var(--ez-slate-400); } }',
      // a list with one part that is not disabled still fails
      '.b:disabled, .b.off { color: var(--ez-slate-300); }',
      '.fallback { color: var(--ez-red, red); }',
    ];
    for (const css of added) expect(paleTextRules(css), css).toHaveLength(1);
    // line number of the offending declaration
    expect(paleTextRules('.note {\n  margin: 0;\n  color: var(--ez-slate-300);\n}')[0]!.line).toBe(
      3,
    );
  });

  it('AC-EZD-2139-4: disabled states, the darker tokens and other properties pass the check', () => {
    const allowed = [
      '.b:disabled { color: var(--ez-slate-300); }',
      ".t:disabled, .t[aria-pressed='true']:disabled { color: var(--ez-slate-300); }",
      ".i[aria-disabled='true'] { color: var(--ez-slate-400); }",
      '.i[disabled] { color: var(--ez-slate-400); }',
      '.e { color: var(--ez-red-text); }',
      '.w { color: var(--ez-amber-text); }',
      '.h { color: var(--ez-slate-500); }',
      '.r { border-color: var(--ez-red); background: var(--ez-red-tint); }',
      '.s { background-color: var(--ez-slate-300); stroke: var(--ez-amber); }',
      '/* .old { color: var(--ez-slate-400); } */ .n { color: var(--ez-ink); }',
    ];
    for (const css of allowed) expect(paleTextRules(css), css).toEqual([]);
    expect(isDisabledSelector('.a:hover')).toBe(false);
    expect(isDisabledSelector(':is(.a, .b):disabled')).toBe(true);
  });

  it('AC-EZD-2139-1/2/4: no CSS module colours text with slate-300, slate-400, --ez-red or --ez-amber outside a disabled state', () => {
    const files = moduleFiles();
    expect(files.length).toBeGreaterThan(100);
    const found = files.flatMap((f) =>
      paleTextRules(readFileSync(f, 'utf8'), rel(f)).map(
        (d) => `${rel(f)}:${d.line} ${d.selector} { ${d.property}: ${d.value} }`,
      ),
    );
    expect(found).toEqual([]);
  });

  it('AC-EZD-2139-2: slate-300 colours text only in disabled states', () => {
    const uses = moduleFiles().flatMap((f) =>
      cssDecls(readFileSync(f, 'utf8'))
        .filter((d) => d.property === 'color' && d.value.includes('var(--ez-slate-300)'))
        .map((d) => ({ at: `${rel(f)}:${d.line}`, selector: d.selector })),
    );
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses)
      expect(isDisabledSelector(u.selector), `${u.at} ${u.selector}`).toBe(true);
  });
});

describe('EZD-2139 AC-1: reading text and control outlines reach their ratios, worked out from the token values', () => {
  it('AC-EZD-2139-1: the text tokens reading text points at reach 4.5:1 on every light background', () => {
    for (const fg of [
      '--ez-slate-500',
      '--ez-red-text',
      '--ez-amber-text',
      '--ez-slate-700',
      '--ez-ink',
    ]) {
      for (const bg of LIGHT_BACKGROUNDS) {
        expect(contrastRatio(v(fg), v(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  it('AC-EZD-2139-1: the old text tokens do not reach 4.5:1 on white (why the rules moved)', () => {
    for (const fg of ['--ez-slate-300', '--ez-slate-400', '--ez-red', '--ez-amber']) {
      expect(contrastRatio(v(fg), v('--ez-surface')), fg).toBeLessThan(TEXT_MIN);
    }
    // the audit's figure for slate-300 on white
    expect(contrastRatio(v('--ez-slate-300'), v('--ez-surface'))).toBeCloseTo(2.55, 2);
  });

  it('AC-EZD-2139-1: the new --ez-input-outline token sits near slate-400 and reaches 3:1 against every control background', () => {
    const outline = v('--ez-input-outline');
    for (const bg of CONTROL_BACKGROUNDS) {
      expect(contrastRatio(outline, v(bg)), `outline on ${bg}`).toBeGreaterThanOrEqual(CONTROL_MIN);
    }
    // near slate-400: lighter than slate-400 (it is an outline, not text) and darker than slate-300
    const onWhite = contrastRatio(outline, v('--ez-surface'));
    expect(onWhite).toBeLessThan(contrastRatio(v('--ez-slate-400'), v('--ez-surface')));
    expect(onWhite).toBeGreaterThan(contrastRatio(v('--ez-slate-300'), v('--ez-surface')));
    // the white switch knob still shows on the off track
    expect(contrastRatio(v('--ez-surface'), outline)).toBeGreaterThanOrEqual(CONTROL_MIN);
  });

  it('AC-EZD-2139-1: the rail tooltip key, on the ink tooltip, reaches 4.5:1', () => {
    const file = 'components/shell/ToolRail.module.css';
    expect(valueOf(file, '.tip', 'background')).toBe('var(--ez-ink)');
    const key = valueOf(file, '.key', 'color');
    expect(key).toBe('var(--ez-border-hover)');
    expect(contrastRatio(v('--ez-border-hover'), v('--ez-ink'))).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  // The light --ez-divider outline on buttons and boxes (audit A20 "Outlines") and every off switch track.
  const OUTLINES: [string, string, string][] = [
    [
      'app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css',
      '.field input',
      'border',
    ],
    ['app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css', '.button', 'border'],
    [
      'app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css',
      '.commentInput',
      'border',
    ],
    ['app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css', '.sendLink', 'border'],
    ['editor/ceiling/ShapeChooser.module.css', '.kind', 'border'],
    ['editor/edit/InspectorMore.module.css', '.button', 'border'],
    ['editor/electrical/DeviceToolbar.module.css', '.choice', 'border'],
    ['editor/field-conflicts/FieldConflicts.module.css', '.iconButton', 'border'],
    ['editor/field-conflicts/FieldConflicts.module.css', '.button', 'border'],
    ['editor/field-measurements/FieldMeasurements.module.css', '.iconButton', 'border'],
    ['editor/field-measurements/FieldMeasurements.module.css', '.textarea', 'border'],
    ['editor/field-measurements/FieldMeasurements.module.css', '.secondary', 'border'],
    ['lazy/edit-menu/EditMenu.module.css', '.input', 'border'],
    ['lazy/edit-menu/EditMenu.module.css', '.button', 'border'],
    ['lazy/fixtures-panel/FixturesPanel.module.css', '.kind', 'border'],
    ['lazy/fixtures-panel/FixturesPanel.module.css', '.input', 'border'],
    ['lazy/fixtures-panel/FixturesPanel.module.css', '.close', 'border'],
    ['lazy/rcp/DeviceChooser.module.css', '.kind', 'border'],
    ['lazy/reference/Markup.module.css', '.input', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.tile', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.small', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.nameInput', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.preset', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.tool', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.tierCard', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.countSelect', 'border'],
    ['lazy/render-setup/RenderSetup.module.css', '.renderRetry', 'border'],
    ['components/settings/users/Users.module.css', '.switch', 'border'],
    ['field-pack/LayersSheet.module.css', '.switch', 'background'],
    ['editor/details/DetailEditor.module.css', '.switch', 'background'],
    ['components/settings/code-edition/CodeEditionForm.module.css', '.switch', 'background'],
    ['components/settings/render-models/WorkerCard.module.css', '.switch', 'background'],
    ['components/settings/sheet-presets/SheetPresets.module.css', '.switch', 'background'],
    ['components/settings/title-block/TitleBlockForm.module.css', '.switch', 'background'],
    ['lazy/my-profile/NotificationSettingsTab.module.css', '.switch', 'background'],
  ];

  it('AC-EZD-2139-1: buttons, boxes and off switch tracks draw their outline or track in --ez-input-outline', () => {
    for (const [file, selector, property] of OUTLINES) {
      const value = valueOf(file, selector, property);
      expect(value, `${file} ${selector} ${property}`).toBeDefined();
      expect(value, `${file} ${selector} ${property}`).toContain('var(--ez-input-outline)');
    }
  });

  it('AC-EZD-2139-1: no button or box keeps the light --ez-divider full outline', () => {
    for (const [file, selector] of OUTLINES) {
      const borders = declsOf(file, selector).filter((d) => d.property === 'border');
      for (const b of borders)
        expect(b.value, `${file} ${selector}`).not.toContain('var(--ez-divider)');
    }
  });
});

describe('EZD-2139 AC-2: the field exceptions named in the audit', () => {
  it('AC-EZD-2139-2: field measure wall labels (FieldMeasure.module.css :354 fill, :358 color) use slate-500, 4.5:1 on white', () => {
    const file = 'field-measure/FieldMeasure.module.css';
    const pale = cssDecls(read(file)).filter(
      (d) =>
        !isDisabledSelector(d.selector) &&
        (d.property === 'color' || d.property === 'fill') &&
        /var\(--ez-slate-(300|400)\)/.test(d.value),
    );
    expect(pale.map((d) => `${d.line} ${d.selector} ${d.property}`)).toEqual([]);
    expect(valueOf(file, '.fieldAuto', 'color')).toBe('var(--ez-slate-500)');
    expect(contrastRatio(v('--ez-slate-500'), v('--ez-surface'))).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('AC-EZD-2139-2: the field pack Layers off switch track reaches 3:1 on the white sheet', () => {
    const file = 'field-pack/LayersSheet.module.css';
    expect(valueOf(file, '.switch', 'background')).toBe('var(--ez-input-outline)');
    expect(contrastRatio(v('--ez-input-outline'), v('--ez-surface'))).toBeGreaterThanOrEqual(
      CONTROL_MIN,
    );
    // before: slate-300 on white, the audit's 2.55:1
    expect(contrastRatio(v('--ez-slate-300'), v('--ez-surface'))).toBeLessThan(CONTROL_MIN);
  });
});
