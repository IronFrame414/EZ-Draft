// EZD-2141 (Q-0926; AC-EZD-2141-1, AC-EZD-2141-2): the plan canvas's height rules. A phone keeps the 420 px canvas
// (board S17Field); only a screen at least 744 px wide and 744 px tall (larger than a phone, as the editor's iPad rule
// Q-0908) takes the free height, less one 80 px sheet row (vault/build/assumptions/EZD-2141.md). The browser sizes
// are checked in e2e/ezd-2141-field-pack-ipad.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.join(process.cwd(), 'src/field-pack/plan/FieldPlan.module.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);
const TABLET = '@media (min-width: 744px) and (min-height: 744px)';

describe('EZD-2141 plan canvas height', () => {
  it('a phone keeps 420 px: the rule outside any media query', () => {
    const at = css.indexOf(TABLET);
    expect(at).toBeGreaterThan(-1);
    const phone = css.slice(0, at);
    expect(phone).toMatch(/\.canvas\s*\{[^}]*height:\s*420px;/);
  });

  it('larger than a phone: the free height less what stands above and one 80 px sheet row', () => {
    const tablet = css.slice(css.indexOf(TABLET));
    const rule = /\.canvas\s*\{([^}]*)\}/.exec(tablet)?.[1] ?? '';
    expect(rule).toContain('var(--field-free-height');
    expect(rule).toContain('var(--field-plan-above, 0px)');
    expect(rule.replace(/\s+/g, ' ')).toContain('- 80px)');
    // The only media query of the file: nothing else changes the phone layout.
    expect(css.match(/@media/g)).toHaveLength(1);
  });
});
