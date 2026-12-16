// EZD-2127 (AC-EZD-2127-2, AC-EZD-2127-3; a11y audit 2026-12-11 A10; 11 Non-functional requirements "44 px minimum on
// touch"): the Render view's segment, zoom, tool, plain and text buttons, fields, comment rows and send-link box get
// their 44 px size (var(--ez-touch-target)) only inside `@media (any-pointer: coarse)`, written after the desktop
// rule, and each desktop rule keeps the size the audit lists (32 px segment, 32 x 32 zoom and tool buttons, 36 px
// buttons and 40 px in the action row, 32 px text buttons, 26 px and 20 px pins, 2 px row padding, 32 px send-link
// box). The pins on the picture carry the shared touch class (styles/touch.module.css .hitArea), which draws nothing
// and applies only on a coarse pointer. The parser is a copy of ezd-2003-touch-css.test.ts.
// AC-EZD-2127-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2127-ipad-render-touch-targets.spec.ts.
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
const DIR = 'app/(editor)/projects/[id]/renders/[renderId]';
const CSS = `${DIR}/RenderView.module.css`;

// [selector, desktop declarations kept outside any media block, coarse declarations]
const CASES: Array<[string, string[], string[]]> = [
  ['.segmentButton', ['min-height: 32px'], [`min-height: ${T}`, `min-width: ${T}`]],
  ['.tool', ['min-width: 32px', 'min-height: 32px'], [`min-height: ${T}`, `min-width: ${T}`]],
  // The zoom value keeps its 52 px width on touch; only its height grows.
  ['.zoomValue', ['min-width: 52px', 'min-height: 32px'], [`min-height: ${T}`]],
  ['.button', ['min-height: 36px'], [`min-height: ${T}`, `min-width: ${T}`]],
  ['.actionRow .button', ['min-height: 40px'], [`min-height: ${T}`]],
  ['.linkButton', ['min-height: 32px'], [`min-height: ${T}`, `min-width: ${T}`]],
  ['.field input', ['min-height: 36px'], [`min-height: ${T}`]],
  ['.commentMain', ['padding: 2px'], [`min-height: ${T}`]],
  ['.sendLink', ['min-height: 32px'], [`min-height: ${T}`]],
];

describe('EZD-2127 Render view touch targets CSS', () => {
  const rules = cssRules(read(CSS));

  it.each(CASES)('%s is 44 px only on a coarse pointer', (sel, desktop, coarse) => {
    const base = rules.filter((r) => r.media === null && r.sels.includes(sel));
    expect(base.length, `${sel} desktop rule`).toBeGreaterThan(0);
    const baseDecls = base.flatMap((r) => r.decls);
    for (const d of desktop) expect(baseDecls).toContain(d);
    for (const d of coarse) expect(baseDecls).not.toContain(d);
    const touch = rules.filter((r) => r.media === COARSE && r.sels.includes(sel));
    expect(touch.length, `${sel} coarse rule`).toBeGreaterThan(0);
    const decls = touch.flatMap((r) => r.decls);
    for (const d of coarse) expect(decls).toContain(d);
    const lastBase = Math.max(-1, ...base.map((r) => r.at));
    expect(Math.min(...touch.map((r) => r.at))).toBeGreaterThan(lastBase);
  });

  it('the zoom value is not narrowed on touch (its 52 px desktop width stands)', () => {
    const touch = rules.filter((r) => r.media === COARSE && r.sels.includes('.zoomValue'));
    for (const r of touch) expect(r.decls.some((d) => d.startsWith('min-width'))).toBe(false);
  });

  it('AC-EZD-2127-2 the pins keep their drawn 26 px and 20 px sizes; no rule of this file resizes them', () => {
    const pin = rules.filter((r) => r.sels.includes('.pin'));
    expect(pin).toHaveLength(1);
    expect(pin[0]!.media).toBeNull();
    expect(pin[0]!.decls).toEqual(expect.arrayContaining(['width: 26px', 'height: 26px']));
    const small = rules.filter((r) => r.sels.includes(".pin[data-small]"));
    expect(small).toHaveLength(1);
    expect(small[0]!.media).toBeNull();
    expect(small[0]!.decls).toEqual(expect.arrayContaining(['width: 20px', 'height: 20px']));
    // Inside the coarse block a pin rule may only raise the pin over its popover.
    const coarsePin = rules.filter((r) => r.media === COARSE && r.sels.some((s) => /\.pin\b/.test(s)));
    expect(coarsePin.flatMap((r) => r.decls)).toEqual(['z-index: 1']);
  });

  it('AC-EZD-2127-2 the pin button carries the shared touch.hitArea class, an invisible 44 px area on touch only', () => {
    const tsx = read(`${DIR}/Comments.tsx`);
    expect(tsx).toContain("import touch from '../../../../../../styles/touch.module.css';");
    expect(tsx).toContain('className={`${styles.pin} ${touch.hitArea}`}');
    const shared = cssRules(read('styles/touch.module.css'));
    const area = shared.filter((r) => r.sels.includes('.hitArea::after'));
    expect(area).toHaveLength(1);
    expect(area[0]!.media).toBe(COARSE);
    const half = `min(0px, calc(50% - ${T} / 2))`;
    expect(area[0]!.decls).toEqual([
      "content: ''",
      'position: absolute',
      `top: ${half}`,
      `bottom: ${half}`,
      `left: ${half}`,
      `right: ${half}`,
    ]);
    // Outside the coarse block the shared file has no rule at all, so a mouse sees no change.
    expect(shared.filter((r) => r.media !== COARSE)).toEqual([]);
  });

  it('AC-EZD-2127-3 every 44 px size of this file is the token, inside the coarse block', () => {
    const text = read(CSS);
    expect(text.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\b44px\b/);
    for (const r of rules) {
      if (r.decls.some((d) => d.includes(T))) expect(r.media, r.sels.join(', ')).toBe(COARSE);
    }
  });
});
