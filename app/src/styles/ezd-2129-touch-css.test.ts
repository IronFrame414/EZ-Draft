// EZD-2129 (AC-EZD-2129-2; a11y audit 2026-12-11 A12; 11 Non-functional requirements "iPad touch targets at least
// 44 px"): the 3D tab's Saved views, Design options and Finish controls get their 44 px size
// (var(--ez-touch-target)) only inside `@media (any-pointer: coarse)`, written after the desktop rule, and the
// desktop rules carry no such size. The Layers buttons and the saved view row's "more" button carry the shared touch
// class (styles/touch.module.css .target), which has no rule outside the coarse block. The parser is a copy of
// ezd-2003-touch-css.test.ts.
// AC-EZD-2129-3 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2129-ipad-3d-panel-touch-targets.spec.ts.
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
const DIR = 'lazy/scene-3d';
const H = [`min-height: ${T}`];
const WH = [`min-width: ${T}`, `min-height: ${T}`];

// [file, selector, coarse declarations]
const CASES: Array<[string, string, string[]]> = [
  ['SavedViews.module.css', '.go', H],
  ['SavedViews.module.css', '.renameForm', H],
  ['SavedViews.module.css', '.menuItem', H],
  ['SavedViews.module.css', '.renameInput', ['box-sizing: border-box', ...H]],
  ['SavedViews.module.css', '.promptInput', ['box-sizing: border-box', ...H]],
  ['SavedViews.module.css', '.primary', WH],
  ['SavedViews.module.css', '.secondary', WH],
  ['Options3d.module.css', '.cardMain', H],
  ['Options3d.module.css', '.groupButton', WH],
  ['Options3d.module.css', '.cost', WH],
  ['Options3d.module.css', '.link', WH],
  ['Options3d.module.css', '.addLine input', ['box-sizing: border-box', ...H]],
  ['Finish3d.module.css', '.remove', WH],
];

const FILES = [
  'Layers3d.module.css',
  'SavedViews.module.css',
  'Options3d.module.css',
  'Finish3d.module.css',
];

describe('EZD-2129 3D side panel touch targets CSS', () => {
  it.each(CASES)('%s %s is 44 px only on a coarse pointer', (file, sel, coarse) => {
    const rules = cssRules(read(`${DIR}/${file}`));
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

  it.each(FILES)('%s: the touch token is used only inside the coarse block', (file) => {
    for (const r of cssRules(read(`${DIR}/${file}`))) {
      if (r.decls.some((d) => d.includes(T))) expect(r.media, r.sels.join(', ')).toBe(COARSE);
      // The coarse blocks of these files only size controls: nothing drawn changes.
      if (r.media === COARSE)
        for (const d of r.decls) expect(d).toMatch(/^(min-width|min-height|box-sizing): /);
    }
  });

  it('the Layers buttons and the saved view "more" button carry the shared touch class', () => {
    const layers = read(`${DIR}/Layers3d.tsx`);
    expect(layers).toContain("import touch from '../../styles/touch.module.css';");
    expect(layers.match(/\$\{styles\.eye\} \$\{touch\.target\}/g)).toHaveLength(2);
    expect(layers.match(/\$\{styles\.value\} [^`]*\$\{touch\.target\}`/g)).toHaveLength(2);
    expect(layers).toContain('className={`${styles.showHidden} ${touch.target}`}');
    const views = read(`${DIR}/SavedViews.tsx`);
    expect(views).toContain('triggerClassName={`${styles.more} ${touch.target}`}');
    // Outside the coarse block the shared file has no rule at all, so a mouse sees no change.
    const shared = cssRules(read('styles/touch.module.css'));
    expect(shared.filter((r) => r.media !== COARSE)).toEqual([]);
    const target = shared.filter((r) => r.sels.includes('.target'));
    expect(target).toHaveLength(1);
    expect(target[0]!.decls).toEqual(['box-sizing: border-box', ...WH]);
  });
});
