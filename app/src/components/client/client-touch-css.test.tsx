// EZD-2125 (AC-EZD-2125-2, AC-EZD-2125-3; a11y audit 2026-12-11 A8; 11 Non-functional requirements "44 px minimum on
// touch"): the client page's tabs, menu links, comment rows and Reply get their 44 px size (var(--ez-touch-target))
// only inside `@media (any-pointer: coarse)`, written after the desktop rule, and each desktop rule keeps what the
// audit read (tab padding 8px 0 10px; menu link 14 px text; comment row padding 2px; Reply min-height 32px; pin
// 22 x 22). The pin on the picture carries the shared touch class (styles/touch.module.css .hitArea), which draws
// nothing and applies only on a coarse pointer. The parser is a copy of styles/ezd-2127-touch-css.test.ts.
// AC-EZD-2125-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2125-client-touch-targets.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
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
const PAGE = 'components/client/ClientPage.module.css';
const COMMENTS = 'components/client/ClientComments.module.css';
const BOTH = [`min-width: ${T}`, `min-height: ${T}`];

// [file, selector, desktop declarations kept outside any media block, coarse declarations]
const CASES: Array<[string, string, string[], string[]]> = [
  [PAGE, '.tab', ['padding: 8px 0 10px', 'border-bottom: 2px solid transparent'], BOTH],
  [PAGE, '.menuLink', ['font-size: var(--ez-text-14)'], BOTH],
  [COMMENTS, '.item', ['padding: 2px', 'align-items: flex-start'], BOTH],
  [COMMENTS, '.replyButton', ['min-height: 32px'], BOTH],
];

describe('EZD-2125 client page touch targets CSS', () => {
  it.each(CASES)('%s %s is 44 px only on a coarse pointer', (file, sel, desktop, coarse) => {
    const rules = cssRules(read(file));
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

  it('AC-EZD-2125-2 the pin keeps its drawn 22 px; no rule resizes it on touch', () => {
    const rules = cssRules(read(COMMENTS));
    const pin = rules.filter((r) => r.sels.includes('.pin'));
    expect(pin).toHaveLength(1);
    expect(pin[0]!.media).toBeNull();
    expect(pin[0]!.decls).toEqual(
      expect.arrayContaining(['position: absolute', 'width: 22px', 'height: 22px']),
    );
    // Inside the coarse block a pin rule only keeps the pin's place on the picture (the shared class sets
    // position: relative).
    const coarsePin = rules.filter(
      (r) => r.media === COARSE && r.sels.some((s) => /\.pin\b/.test(s)),
    );
    expect(coarsePin.map((r) => r.sels)).toEqual([['.layer > .pin']]);
    expect(coarsePin.flatMap((r) => r.decls)).toEqual(['position: absolute']);
  });

  it('AC-EZD-2125-2 the pin button carries the shared touch.hitArea class, an invisible 44 px area on touch only', () => {
    const tsx = read('components/client/ClientComments.tsx');
    expect(tsx).toContain("import touch from '../../styles/touch.module.css';");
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

  it.each([PAGE, COMMENTS])('AC-EZD-2125-3 %s: every rule this ticket added is inside the coarse block', (file) => {
    const text = read(file);
    expect(text.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\b44px\b/);
    const rules = cssRules(text);
    // The 44 px sizes that were on the page before this ticket (the menu button, Download selections PDF, Approve,
    // Comment and the comment box buttons) stay outside the block; the selectors of this ticket never do.
    for (const r of rules) {
      const named = r.sels.some((s) => ['.tab', '.menuLink', '.item', '.replyButton'].includes(s));
      if (named && r.decls.some((d) => d.includes(T))) expect(r.media, r.sels.join(', ')).toBe(COARSE);
    }
    const coarse = rules.filter((r) => r.media === COARSE);
    expect(coarse.length).toBeGreaterThan(0);
    // The coarse block comes last, so no desktop rule after it can undo it.
    expect(Math.min(...coarse.map((r) => r.at))).toBeGreaterThan(
      Math.max(...rules.filter((r) => r.media === null).map((r) => r.at)),
    );
  });
});
