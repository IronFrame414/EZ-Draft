// EZD-2229 (AC-EZD-2229-1, AC-EZD-2229-2, AC-EZD-2229-4; accessibility audit 2027-01-02 P2, P3, P4, P13; 11
// Non-functional requirements "iPad touch targets at least 44 px"). Browsers draw no ::after on a select or a text box,
// so the unseen tap-area class (touch.hitArea) left the Elevation tool cards' lists, the zone height box and the 3D
// place list at 32 px on an iPad, and stacked rows' tap areas overlapped the next row's.
// - AC-4: the touch check holds a select or text input only by its own size, never by a ::before / ::after tap area.
// - AC-1: each select, input and row the audit names is the touch target high inside `(any-pointer: coarse)` and
//   carries no tap-area class; outside it (a mouse) it keeps its own size (32 px, or the picker's 6 px padding).
// - AC-2: the zone line's drag strip is the touch target wide on touch and stays 14 with a mouse.
// Expected values: 44 px is the spec's touch target (tokens.css --ez-touch-target); the mouse sizes are the style
// files' values before this ticket.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { controlsIn, cssRules, heldBy, moduleInfo, type ModuleInfo } from './touch-targets';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');
const TOUCH_CSS = read('styles/touch.module.css');

const fixture = (css: string, tsx: string) => {
  const modules = new Map<string, ModuleInfo>([
    ['styles', moduleInfo(css, false)],
    ['touch', moduleInfo(TOUCH_CSS, true)],
  ]);
  const head =
    "import styles from './X.module.css';\nimport touch from '../../styles/touch.module.css';\n";
  return controlsIn(head + tsx).map((c) => heldBy(c, modules));
};

describe('EZD-2229 AC-4: a ::after tap area holds no select or text box', () => {
  const small = '.box { min-height: 32px; }';
  it('AC-EZD-2229-4: the tap-area class on a select or text input is not held', () => {
    expect(fixture(small, '<select className={`${styles.box} ${touch.hitArea}`}></select>')).toEqual([null]);
    expect(fixture(small, '<input type="text" className={`${styles.box} ${touch.hitArea}`} />')).toEqual([null]);
    expect(fixture(small, '<input className={`${styles.box} ${touch.hitArea}`} />')).toEqual([null]);
    expect(fixture(small, '<textarea className={`${styles.box} ${touch.hitArea}`} rows={1} />')).toEqual([null]);
  });

  it("AC-EZD-2229-4: a module's own ::after tap area does not hold a select or text input", () => {
    const css =
      '.box { position: relative; min-height: 32px; }\n' +
      '@media (any-pointer: coarse) { .box::after { content: ""; position: absolute; top: calc(50% - var(--ez-touch-target) / 2); bottom: calc(50% - var(--ez-touch-target) / 2); } }';
    expect(fixture(css, '<select className={styles.box}></select>')).toEqual([null]);
    expect(fixture(css, '<input type="text" className={styles.box} />')).toEqual([null]);
    // The same tap area still holds a button, a link and a check box.
    expect(fixture(css, '<button className={styles.box}>x</button>')).toEqual(['touch rule']);
    expect(fixture(css, '<a className={styles.box} href="/a">a</a>')).toEqual(['touch rule']);
    expect(fixture(css, '<input type="checkbox" className={styles.box} />')).toEqual(['touch rule']);
  });

  it('AC-EZD-2229-4: the tap-area class still holds a button, a link, a check box and a radio; a size rule holds a select', () => {
    expect(fixture(small, '<button className={`${styles.box} ${touch.hitArea}`}>x</button>')).toEqual([
      'touch class',
    ]);
    expect(fixture(small, '<Link className={`${styles.box} ${touch.hitArea}`} href="/a">a</Link>')).toEqual([
      'touch class',
    ]);
    expect(fixture(small, '<input type="checkbox" className={touch.hitArea} />')).toEqual(['touch class']);
    expect(fixture(small, '<input type="radio" className={touch.hitArea} />')).toEqual(['touch class']);
    expect(fixture(small, '<select className={`${styles.box} ${touch.target}`}></select>')).toEqual([
      'touch class',
    ]);
    expect(
      fixture(
        '@media (any-pointer: coarse) { .box { min-height: var(--ez-touch-target); } }',
        '<select className={styles.box}></select>',
      ),
    ).toEqual(['touch rule']);
  });
});

/** A class's declarations: in rules with no media query, and in rules inside `(any-pointer: coarse)`. */
function declsOf(css: string, cls: string) {
  const mouse = new Map<string, string>();
  const coarse = new Map<string, string>();
  for (const r of cssRules(css)) {
    const parts = r.selector.split(',').map((s) => s.trim());
    if (!parts.includes(`.${cls}`)) continue;
    if (r.media.length === 0) for (const [p, v] of r.decls) mouse.set(p, v);
    else if (r.media.every((m) => /any-pointer:\s*coarse/.test(m)))
      for (const [p, v] of r.decls) coarse.set(p, v);
  }
  return { mouse, coarse };
}

// The audit's P2 and P3 controls: file, its CSS module, the class, and the mouse size it keeps.
const NAMED = [
  ['lazy/elevation-view/ElevationView.tsx', 'lazy/elevation-view/ElevationView.module.css', 'toolSelect', ['min-height', '32px']],
  ['lazy/elevation-view/elevation-zones.tsx', 'lazy/elevation-view/ElevationView.module.css', 'zonesInput', ['min-height', '32px']],
  ['lazy/elevation-view/elevation-zones.tsx', 'lazy/elevation-view/ElevationView.module.css', 'zonesButton', ['min-height', '32px']],
  ['lazy/scene-3d/Place3d.tsx', 'lazy/scene-3d/Place3d.module.css', 'select', ['min-height', '32px']],
  ['editor/tools/parts/pieces/cabinet-picker.tsx', 'editor/tools/parts/pieces/cabinet-picker.module.css', 'row', ['padding', '6px 8px']],
] as const;

describe('EZD-2229 AC-1: the Elevation lists, zone box and rows are a finger high on touch', () => {
  it.each(NAMED)('AC-EZD-2229-1: %s .%s', (tsxFile, cssFile, cls, [prop, mouseValue]) => {
    const { mouse, coarse } = declsOf(read(cssFile), cls);
    expect(coarse.get('min-height')).toBe('var(--ez-touch-target)');
    // With a mouse only the size stays as it was.
    expect(mouse.get(prop)).toBe(mouseValue);
    expect(mouse.get('min-height') ?? null).not.toBe('var(--ez-touch-target)');
    // Every control with the class is held by its own size, with no tap-area class reaching into the next row.
    const tsx = read(tsxFile);
    const named = controlsIn(tsx).filter((c) => c.classes.some(([, k]) => k === cls));
    expect(named.length).toBeGreaterThan(0);
    for (const c of named) expect(c.classes.map(([, k]) => k)).not.toContain('hitArea');
  });

  it('AC-EZD-2229-1: the zone card buttons are also a finger wide on touch', () => {
    const { coarse } = declsOf(read('lazy/elevation-view/ElevationView.module.css'), 'zonesButton');
    expect(coarse.get('min-width')).toBe('var(--ez-touch-target)');
  });
});

describe('EZD-2229 AC-2: the zone line drag strip is 44 px on touch', () => {
  it('AC-EZD-2229-2: .zoneLineHit is the touch target on touch, 14 with a mouse, as a non-scaling stroke', () => {
    const { mouse, coarse } = declsOf(read('lazy/elevation-view/ElevationView.module.css'), 'zoneLineHit');
    expect(coarse.get('stroke-width')).toBe('var(--ez-touch-target)');
    expect(mouse.get('stroke-width')).toBe('14');
    const tsx = read('lazy/elevation-view/elevation-zones.tsx');
    const at = tsx.indexOf('className={styles.zoneLineHit}');
    expect(at).toBeGreaterThan(0);
    expect(tsx.slice(at, tsx.indexOf('/>', at))).toContain('vectorEffect="non-scaling-stroke"');
  });
});
