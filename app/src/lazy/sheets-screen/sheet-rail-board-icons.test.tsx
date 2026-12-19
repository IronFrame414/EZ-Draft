// EZD-2183 (spec readiness audit 2026-12-17 N12; board S13Sheets rail: Pan pan_tool, Keynote format_list_numbered,
// Callout near_me; AC-EZD-2183-1): the sheet rail's Pan, Keynote and Callout use the board's icons, and the three
// are in the icon sprite. AC-EZD-2183-2: no browser screenshot shows the Sheets screen, so none needed updating
// (checked below). AC-EZD-2183-3: these tests run in the gate's unit step.
import { readdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcut-keys';
import { ICON_NAMES } from '../../components/icon/icon-names.generated';
import { sheetRailTools } from './SheetRail';

const here = path.dirname(fileURLToPath(import.meta.url));
const BOARD: Record<string, string> = { pan: 'pan_tool', keynote: 'format_list_numbered', callout: 'near_me' };

describe('EZD-2183 the sheet rail draws the board icons for Pan, Keynote and Callout', () => {
  const tools = sheetRailTools(DEFAULT_BINDINGS);
  for (const [id, icon] of Object.entries(BOARD)) {
    it(`${id} uses ${icon}`, () => {
      expect(tools.find((e) => e.kind === 'tool' && e.id === id)).toMatchObject({ icon });
    });
  }

  it('the three icons are in the icon list and the sprite', () => {
    const sprite = readFileSync(path.resolve(here, '../../../public/icons/sprite.svg'), 'utf8');
    for (const icon of Object.values(BOARD)) {
      expect(ICON_NAMES).toContain(icon);
      expect(sprite).toContain(`<symbol id="${icon}"`);
    }
  });

  it('AC-EZD-2183-2: no screenshot test opens the Sheets screen, so no baseline changes with the rail icons', () => {
    const e2e = path.resolve(here, '../../../e2e');
    const shotSpecs = readdirSync(e2e)
      .filter((f) => f.endsWith('.spec.ts'))
      .filter((f) => readFileSync(path.join(e2e, f), 'utf8').includes('toHaveScreenshot'));
    expect(shotSpecs.length).toBeGreaterThan(0);
    for (const f of shotSpecs) expect(readFileSync(path.join(e2e, f), 'utf8')).not.toMatch(/\bsheets?\b/i);
    const baselines = readdirSync(path.join(e2e, '__screenshots__'), { recursive: true }).map(String);
    expect(baselines.filter((b) => /sheet/i.test(b))).toEqual([]);
  });
});
