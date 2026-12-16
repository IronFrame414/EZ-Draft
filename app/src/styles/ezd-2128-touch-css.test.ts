// EZD-2128 (AC-EZD-2128-2, AC-EZD-2128-3; a11y audit 2026-12-11 A11; 11 Non-functional requirements "44 px minimum on
// touch"): Render setup's small, step, Next, tool, Retry and text-link buttons, the name box and the count select get
// their 44 px size (var(--ez-touch-target)) only inside `@media (any-pointer: coarse)`, written after the desktop
// rule, and each desktop rule keeps the size the audit lists (32 px small, step, tool, count select and Retry; 36 px
// Next and name box; text links with no padding; 28 x 28 px alignment handles). The alignment handles keep their
// drawn size and get an invisible 44 px area on a coarse pointer only. The parser is a copy of
// ezd-2003-touch-css.test.ts.
// AC-EZD-2128-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2128-ipad-render-setup-touch.spec.ts.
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
const CSS = 'lazy/render-setup/RenderSetup.module.css';
const BOTH = [`min-height: ${T}`, `min-width: ${T}`];

// [selector, desktop declarations kept outside any media block (audit A11), coarse declarations]
const CASES: Array<[string, string[], string[]]> = [
  ['.small', ['min-height: 32px'], BOTH],
  ['.stepButton', ['min-height: 32px'], BOTH],
  ['.primary', ['min-height: 36px'], BOTH],
  ['.nameInput', ['min-height: 36px'], BOTH],
  ['.tool', ['min-height: 32px'], BOTH],
  ['.countSelect', ['min-height: 32px'], BOTH],
  ['.renderRetry', ['min-height: 32px'], BOTH],
  ['.link', ['padding: 0'], BOTH],
];

describe('EZD-2128 Render setup touch targets CSS', () => {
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

  it('AC-EZD-2128-2 the alignment handles keep their drawn 28 px size; the coarse rule only raises them', () => {
    const handle = rules.filter((r) => r.sels.includes('.alignHandle'));
    const base = handle.filter((r) => r.media === null);
    expect(base).toHaveLength(1);
    expect(base[0]!.decls).toEqual(expect.arrayContaining(['position: absolute', 'width: 28px', 'height: 28px']));
    const coarse = handle.filter((r) => r.media === COARSE);
    expect(coarse.flatMap((r) => r.decls)).toEqual(['z-index: 1']);
  });

  it('AC-EZD-2128-2 the alignment handles get an invisible 44 px area, on a coarse pointer only', () => {
    const area = rules.filter((r) => r.sels.includes('.alignHandle::after'));
    expect(area).toHaveLength(1);
    expect(area[0]!.media).toBe(COARSE);
    // The same box as the shared touch.hitArea::after: it grows a smaller control to 44 px and draws nothing.
    const half = `min(0px, calc(50% - ${T} / 2))`;
    expect(area[0]!.decls).toEqual([
      "content: ''",
      'position: absolute',
      `top: ${half}`,
      `bottom: ${half}`,
      `left: ${half}`,
      `right: ${half}`,
    ]);
    const shared = cssRules(read('styles/touch.module.css')).filter((r) => r.sels.includes('.hitArea::after'));
    expect(shared).toHaveLength(1);
    expect(area[0]!.decls).toEqual(shared[0]!.decls);
  });

  it('AC-EZD-2128-3 the touch size token is used only inside the coarse block', () => {
    for (const r of rules) {
      if (r.decls.some((d) => d.includes(T))) expect(r.media, r.sels.join(', ')).toBe(COARSE);
    }
  });
});
