// EZD-2136 (a11y audit 2026-12-11 A22; 11 Non-functional requirements, Accessibility and input): a :hover style
// outside @media (hover: hover) stays on a touch screen after a tap, until the next tap elsewhere. The project rule
// (docs/architecture.md, "44 px targets": ":hover styles sit only under @media (hover: hover), except the rail
// pressed rule") was checked only for the shell files (touch-css.test.ts, EZD-014b). This file checks every
// stylesheet under app/src.
// AC-EZD-2136-1: the client page menu button and the render name hover rules sit inside the block, with the same
// declarations. AC-EZD-2136-2: the scan below. AC-EZD-2136-3: with a mouse (hover: hover) matches, so a rule moved
// into the block in place, with its declarations unchanged, looks the same; the declarations are pinned here.
// AC-EZD-2136-4 (the gate passes): the gate's test step runs this file.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

type Rule = { atRules: string[]; sel: string; decls: string[] };

/** Every style rule of a stylesheet with the at-rule preludes around it (outermost first). */
function cssRules(text: string): Rule[] {
  const s = text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ');
  const out: Rule[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const ch of s) {
    if (ch === '{') {
      stack.push(buf.trim());
      buf = '';
      continue;
    }
    if (ch === '}') {
      const top = stack.pop();
      if (top !== undefined && !top.startsWith('@')) {
        out.push({
          atRules: stack.filter((p) => p.startsWith('@')),
          sel: top,
          decls: buf
            .split(';')
            .map((d) => d.trim())
            .filter((d) => d.length > 0),
        });
      }
      buf = '';
      continue;
    }
    buf += ch;
  }
  return out;
}

const underHover = (r: Rule) => r.atRules.some((p) => p.startsWith('@media') && p.includes('(hover: hover)'));

function cssFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...cssFiles(full));
    else if (e.name.endsWith('.css')) out.push(full);
  }
  return out.sort();
}

// The one exception docs/architecture.md names: the pressed rail tool keeps its look while the pointer is on it.
const RAIL_FILE = 'components/shell/ToolRail.module.css';
const RAIL_PRESSED = ".tool[aria-pressed='true'], .tool[aria-pressed='true']:hover";

describe('EZD-2136 hover styles only where the device can hover', () => {
  it('the scanner tells a rule inside @media (hover: hover) from one outside', () => {
    const rules = cssRules(`
      .a:hover { color: red; }
      /* .gone:hover { color: red; } */
      @media (hover: hover) { .b:hover { color: red; } .c { color: blue } }
      @media (width < 600px) { .d:hover { color: red; } }
      @container (max-width: 100px) { @media (hover: hover) { .e:hover, .f { color: red; } } }
    `);
    expect(rules.map((r) => r.sel)).toEqual(['.a:hover', '.b:hover', '.c', '.d:hover', '.e:hover, .f']);
    expect(rules.filter((r) => r.sel.includes(':hover') && !underHover(r)).map((r) => r.sel)).toEqual([
      '.a:hover',
      '.d:hover',
    ]);
    expect(rules[4]?.decls).toEqual(['color: red']);
  });

  it('AC-EZD-2136-2: no stylesheet under app/src has a :hover rule outside @media (hover: hover), other than the rail pressed rule', () => {
    const files = cssFiles(src);
    const modules = files.filter((f) => f.endsWith('.module.css'));
    // The scan really reads the tree: the two files of this ticket and the rail are in it.
    const rels = modules.map((f) => path.relative(src, f).split(path.sep).join('/'));
    expect(rels).toContain('components/client/ClientPage.module.css');
    expect(rels).toContain('lazy/render-setup/RenderSetup.module.css');
    expect(rels).toContain(RAIL_FILE);

    const offenders: string[] = [];
    let hoverRules = 0;
    let railPressed = 0;
    for (const f of files) {
      const rel = path.relative(src, f).split(path.sep).join('/');
      for (const r of cssRules(readFileSync(f, 'utf8'))) {
        if (!r.sel.includes(':hover')) continue;
        hoverRules += 1;
        if (underHover(r)) continue;
        if (rel === RAIL_FILE && r.sel.replace(/"/g, "'") === RAIL_PRESSED) {
          railPressed += 1;
          continue;
        }
        offenders.push(`${rel}: ${r.sel}`);
      }
    }
    expect(hoverRules).toBeGreaterThan(0);
    expect(railPressed).toBe(1);
    expect(offenders).toEqual([]);
  });

  it.each([
    ['client page menu button', 'components/client/ClientPage.module.css', '.menuButton:hover', ['background: var(--ez-hover)']],
    [
      'render name',
      'lazy/render-setup/RenderSetup.module.css',
      '.renderName:hover',
      ['color: var(--ez-cobalt)', 'text-decoration: underline'],
    ],
  ])(
    'AC-EZD-2136-1, AC-EZD-2136-3: the %s hover rule is inside @media (hover: hover) with the same declarations',
    (_name, file, sel, decls) => {
      const rules = cssRules(readFileSync(path.join(src, file), 'utf8')).filter((r) => r.sel === sel);
      expect(rules.length).toBe(1);
      expect(rules[0]?.atRules).toEqual(['@media (hover: hover)']);
      expect(rules[0]?.decls).toEqual(decls);
    },
  );
});
