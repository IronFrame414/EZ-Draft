// EZD-2130 (AC-EZD-2130-2, AC-EZD-2130-3; a11y audit 2026-12-11 A13; 11 Non-functional requirements "iPad touch
// targets at least 44 px"): the Supplier markup tools, segment, Fit, chips, code box, opacity slider, tag rows,
// suggestion buttons, order report buttons, file rows, supplier boxes, kind box and "Try again" get their 44 px size
// (var(--ez-touch-target)) only inside `@media (any-pointer: coarse)`, written after the desktop rule, and the desktop
// rules carry no such size. The tags and suggested tags on the rendering carry the shared touch class
// (styles/touch.module.css .hitArea), which has no rule outside the coarse block; the stylesheet only keeps them
// position: absolute there. The parser is a copy of ezd-2003-touch-css.test.ts.
// AC-EZD-2130-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2130-ipad-supplier-touch-targets.spec.ts.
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
const DIR = 'components/supplier';
const TAGS = 'SupplierTags.module.css';
const FILES_CSS = 'SupplierFilesPanel.module.css';
const H = [`min-height: ${T}`];
const WH = [`min-width: ${T}`, `min-height: ${T}`];
const BOX = ['box-sizing: border-box', ...H];

// [file, desktop selector, coarse selector, coarse declarations]
const CASES: Array<[string, string, string, string[]]> = [
  [TAGS, '.tool', '.tool', WH],
  [TAGS, '.segmentItem', '.segmentItem', WH],
  [TAGS, '.textButton', '.textButton', WH],
  [TAGS, '.viewChip', '.viewChip', WH],
  [TAGS, '.chip', '.chip', WH],
  [TAGS, '.suggestedCode', '.suggestedCode', WH],
  [TAGS, '.suggestedConfirm', '.suggestedConfirm', WH],
  [TAGS, '.suggestedSkip', '.suggestedSkip', WH],
  [TAGS, '.reportButton', '.reportButton', WH],
  [TAGS, '.tagRow', '.tagRow', H],
  [TAGS, '.opacity', '.opacity input', H],
  [TAGS, '.codeInput', '.codeInput', BOX],
  [FILES_CSS, '.row', '.row', H],
  [FILES_CSS, '.text', '.text', BOX],
  // A native select is sized by height on touch, not min-height (pattern RenderModelsForm, SendDialog).
  [FILES_CSS, '.kind', '.kind', ['box-sizing: border-box', `height: ${T}`]],
  [FILES_CSS, '.link', '.link', WH],
];

// What a coarse block of these files may set: sizes, how a 44 px button holds its text, and the tags' own position.
const ALLOWED = /^(min-width|min-height|height|box-sizing|display|align-items|justify-content|position): /;

describe('EZD-2130 Supplier markup touch targets CSS', () => {
  it.each(CASES)('%s %s is 44 px only on a coarse pointer (%s)', (file, baseSel, sel, coarse) => {
    const rules = cssRules(read(`${DIR}/${file}`));
    const base = rules.filter((r) => r.media === null && r.sels.includes(baseSel));
    expect(base.length, `${baseSel} desktop rule`).toBeGreaterThan(0);
    const desktop = rules.filter((r) => r.media === null && r.sels.includes(sel));
    for (const d of coarse) expect(desktop.flatMap((r) => r.decls)).not.toContain(d);
    const touch = rules.filter((r) => r.media === COARSE && r.sels.includes(sel));
    expect(touch.length, `${sel} coarse rule`).toBeGreaterThan(0);
    const decls = touch.flatMap((r) => r.decls);
    for (const d of coarse) expect(decls).toContain(d);
    const lastBase = Math.max(-1, ...base.map((r) => r.at));
    expect(Math.min(...touch.map((r) => r.at))).toBeGreaterThan(lastBase);
  });

  it.each([TAGS, FILES_CSS])('%s: the touch token is used only inside the coarse block', (file) => {
    const text = read(`${DIR}/${file}`);
    expect(text).not.toContain('44px');
    for (const r of cssRules(text)) {
      if (r.decls.some((d) => d.includes(T))) expect(r.media, r.sels.join(', ')).toBe(COARSE);
      if (r.media === COARSE) for (const d of r.decls) expect(d).toMatch(ALLOWED);
    }
  });

  it('the desktop sizes named by the audit are as they were', () => {
    const tags = cssRules(read(`${DIR}/${TAGS}`));
    const files = cssRules(read(`${DIR}/${FILES_CSS}`));
    const desk = (rules: Rule[], sel: string) =>
      rules.filter((r) => r.media === null && r.sels.includes(sel)).flatMap((r) => r.decls);
    // Audit A13: tools 32 px, tag rows 32 px, the report button 32 px, file name and kind boxes 32 px.
    expect(desk(tags, '.tool')).toContain('min-height: 32px');
    expect(desk(tags, '.tagRow')).toContain('min-height: 32px');
    expect(desk(tags, '.reportButton')).toContain('min-height: 32px');
    expect(desk(files, '.text')).toContain('min-height: 32px');
    expect(desk(files, '.kind')).toContain('min-height: 32px');
    for (const sel of ['.tag', '.suggestedTag']) {
      expect(desk(tags, sel)).toContain('position: absolute');
      expect(desk(tags, sel)).toContain('padding: 2px 8px');
    }
  });

  it('AC-EZD-2130-2 the tags and suggested tags on the rendering carry the shared hit-area class', () => {
    const card = read(`${DIR}/RenderingCard.tsx`);
    expect(card).toContain("import touch from '../../styles/touch.module.css';");
    expect(card).toContain('className={`${styles.tag} ${touch.hitArea}`}');
    expect(card).toContain('className={`${styles.suggestedTag} ${touch.hitArea}`}');
    const panel = read(`${DIR}/SupplierFilesPanel.tsx`);
    expect(panel).toContain('className={`${styles.upload} ${touch.hitArea}`}');
    expect(panel).toContain('className={`${styles.send} ${touch.hitArea}`}');
    // Outside the coarse block the shared file has no rule at all, so a mouse sees no change.
    const shared = cssRules(read('styles/touch.module.css'));
    expect(shared.filter((r) => r.media !== COARSE)).toEqual([]);
    expect(shared.find((r) => r.sels.includes('.hitArea'))!.decls).toEqual(['position: relative']);
    // The shared class would make a tag position: relative; the supplier sheet keeps it placed on the rendering, on
    // touch only, with a selector that wins over the one-class shared rule, and sets no size on it.
    const tags = cssRules(read(`${DIR}/${TAGS}`));
    for (const sel of ['.overlay .tag', '.overlay .suggestedTag']) {
      const kept = tags.filter((r) => r.sels.includes(sel));
      expect(kept).toHaveLength(1);
      expect(kept[0]!.media).toBe(COARSE);
      expect(kept[0]!.decls).toEqual(['position: absolute']);
    }
    for (const r of tags.filter((x) => x.media === COARSE))
      for (const sel of ['.tag', '.suggestedTag']) expect(r.sels).not.toContain(sel);
  });
});
