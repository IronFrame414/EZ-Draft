// EZD-2140 (Josh Q-0925, audit A21): a client's comment pin draws its white number on --ez-amber-strong, not on
// --ez-amber (2.57:1). Expected values: the token the decision names (--ez-amber-strong), the 4.5:1 reading-text
// minimum AC-EZD-2140-1 names (TEXT_MIN), and the staff pin's existing --ez-cobalt (AC-EZD-2140-2). The ratio is worked
// out from the token values in styles/color-tokens.ts with styles/contrast.ts, never read from a browser.
// AC-EZD-2140-4 (the gate passes): the gate's unit step runs this file with the existing tests it leaves unchanged
// (styles/text-contrast-css.test.ts, comment-pins.test.tsx, ClientCommentsList.test.tsx, the components/client tests),
// and its e2e step runs the render-comment and client-comment specs, which read the pins by test id, not by colour.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLOR_TOKENS } from '../../styles/color-tokens';
import { TEXT_MIN, contrastRatio } from '../../styles/contrast';
import { cssDecls } from '../../styles/css-colour-rules';

const srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relPath: string) => readFileSync(path.join(srcDir, relPath), 'utf8');
const valueOf = (relPath: string, selector: string, property: string) =>
  cssDecls(read(relPath)).find((d) => d.selector === selector && d.property === property)?.value;

const RENDER_VIEW = 'app/(editor)/projects/[id]/renders/[renderId]/RenderView.module.css';
const LIST = 'components/shell/ClientCommentsList.module.css';
const CLIENT_PAGE = 'components/client/ClientComments.module.css';
const T = COLOR_TOKENS as Record<string, string>;

describe('EZD-2140 client comment pins use the darker amber behind the white number', () => {
  it('AC-EZD-2140-3: the client pin on the render view (and its small copy in the comments list) is --ez-amber-strong', () => {
    expect(valueOf(RENDER_VIEW, ".pin[data-kind='client']", 'background')).toBe('var(--ez-amber-strong)');
    // The number is the pin's text colour, the surface white.
    expect(valueOf(RENDER_VIEW, '.pin', 'color')).toBe('var(--ez-surface)');
  });

  it('AC-EZD-2140-3: the pin on the Client comments list sheet or render image is --ez-amber-strong', () => {
    expect(valueOf(LIST, '.pin', 'background')).toBe('var(--ez-amber-strong)');
    expect(valueOf(LIST, '.pin', 'color')).toBe('var(--ez-surface)');
  });

  it("AC-EZD-2140-1: the client page's pins and their numbered list badges are --ez-amber-strong", () => {
    for (const selector of ['.pin', '.badge']) {
      expect(valueOf(CLIENT_PAGE, selector, 'background')).toBe('var(--ez-amber-strong)');
      expect(valueOf(CLIENT_PAGE, selector, 'color')).toBe('var(--ez-surface)');
    }
  });

  it('AC-EZD-2140-1: the white number on --ez-amber-strong is at least 4.5:1, worked out from the token values', () => {
    const surface = T['--ez-surface'];
    const strong = T['--ez-amber-strong'];
    expect(surface).toBeDefined();
    expect(strong).toBeDefined();
    expect(contrastRatio(surface!, strong!)).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('AC-EZD-2140-1: no client pin rule is left on the pale --ez-amber', () => {
    for (const file of [RENDER_VIEW, LIST, CLIENT_PAGE]) {
      const pins = cssDecls(read(file)).filter(
        (d) => /^\.(pin|badge)\b/.test(d.selector) && d.property === 'background',
      );
      for (const d of pins) expect(d.value, `${file} ${d.selector}`).not.toMatch(/var\(--ez-amber\)/);
    }
  });

  it('AC-EZD-2140-2: staff pins keep their cobalt look', () => {
    expect(valueOf(RENDER_VIEW, '.pin', 'background')).toBe('var(--ez-cobalt)');
    expect(valueOf(RENDER_VIEW, '.pin[data-active]', 'outline')).toBe('2px solid var(--ez-cobalt-deep)');
  });
});
