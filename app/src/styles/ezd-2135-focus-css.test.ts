// EZD-2135 (AC-EZD-2135-1, AC-EZD-2135-3; a11y audit 2026-12-11 A18; 11 Non-functional requirements,
// Accessibility): the code-rule search, the catalog drawer search and the Add product link box take the input's own
// outline away, so the wrapping box draws the ring with :focus-within, the same rule the Projects search box has
// (components/projects/Projects.module.css `.search:focus-within`: 2px solid var(--ez-cobalt), offset 2px). The
// pasted-text box is a bare textarea that is its own box, so its :focus rule carries the ring.
// AC-EZD-2135-2 is e2e/ezd-2135-search-focus-ring.spec.ts.
// AC-EZD-2135-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2135-search-focus-ring.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');

/** The declarations of every top-level rule whose selector list has `selector`, in file order. */
function declsOf(css: string, selector: string): string[][] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const out: string[][] = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = (m[1] ?? '').split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (!sels.includes(selector)) continue;
    out.push(
      (m[2] ?? '')
        .split(';')
        .map((d) => d.trim().replace(/\s+/g, ' '))
        .filter((d) => d.length > 0),
    );
  }
  return out;
}

const RING = ['outline: 2px solid var(--ez-cobalt)', 'outline-offset: 2px'];

const BOXES = [
  ['code-rule search', 'components/settings/code-edition/CodeRules.module.css', '.search:focus-within'],
  ['catalog search', 'components/catalog-drawer/CatalogDrawer.module.css', '.searchRow:focus-within'],
  ['product link box', 'components/catalog-drawer/AddProductCard.module.css', '.urlRow:focus-within'],
  ['pasted-text box', 'components/catalog-drawer/AddProductCard.module.css', '.text:focus'],
] as const;

describe('EZD-2135 focus ring on four text boxes', () => {
  it('the ring is the one the Projects search box has', () => {
    expect(declsOf(read('components/projects/Projects.module.css'), '.search:focus-within')).toEqual([RING]);
  });

  it.each(BOXES)('%s: one focus rule, the cobalt ring and nothing else', (_name, file, selector) => {
    expect(declsOf(read(file), selector)).toEqual([RING]);
  });

  it('the pasted-text box no longer takes its focus outline away', () => {
    const css = read('components/catalog-drawer/AddProductCard.module.css');
    for (const selector of ['.text', '.text:focus', '.text:focus-visible']) {
      for (const decls of declsOf(css, selector)) expect(decls).not.toContain('outline: none');
    }
  });
});
