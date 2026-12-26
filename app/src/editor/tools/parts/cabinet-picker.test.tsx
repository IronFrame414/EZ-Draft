// EZD-3057 (AC-EZD-3057-4 "the catalog picker ... loads in a lazy part, so the editor's first-load budget is
// unchanged"): the Cabinet tool's picker is a lazy piece. Markup only (node environment); the browser lists the seeded
// codes in e2e/ezd-3057-cabinet-tool.spec.ts.
import fs from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import type { DrawingController, DrawingUi } from '../drawing-controller';
import { cabinetPickerModule, part } from './cabinet';
import type { LayerPartProps } from './types';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  ).replace('<div lang="en" style="display:contents"></div>', '');

const props = (tool: DrawingUi['tool']) =>
  ({
    ui: { tool, cabinetChoice: null } as unknown as DrawingUi,
    controller: {} as DrawingController,
    handle: {} as never,
    targets: {} as never,
  }) satisfies LayerPartProps;

describe('EZD-3057 Cabinet tool picker', () => {
  it('the part file loads the picker only through a lazy module', () => {
    const src = fs.readFileSync(path.join(__dirname, 'cabinet.tsx'), 'utf8');
    expect(src).not.toMatch(/^import[^;]*pieces\/cabinet-picker/m);
    expect(src).toContain("import('./pieces/cabinet-picker')");
    expect(cabinetPickerModule.peek()).toBeUndefined();
    const Layer = part.Layer!;
    // Before its code is there the part shows nothing.
    expect(render(<Layer {...props('cabinet')} />)).toBe('');
    // Like Fixtures, the tool has no typed bar of its own (TypedDrawingToolId leaves it out); a chip entry still shows.
    expect(part.noTypedEntry).toBeUndefined();
  });

  it('once loaded, shows its title and hint while the Cabinet tool is on, and nothing otherwise', async () => {
    const { CabinetPicker } = await cabinetPickerModule.load();
    const html = render(<CabinetPicker {...props('cabinet')} />);
    expect(html).toContain('data-testid="cabinet-picker"');
    expect(html).toContain('Pick a cabinet, then click near a wall');
    expect(html).toContain('Loading cabinets…');
    expect(render(<CabinetPicker {...props('wall')} />)).toBe('');
  });

  it('makes each row of the read into the box it places, leaving out a row that makes none', async () => {
    const { cabinetChoices } = await cabinetPickerModule.load();
    const id = '00000000-0000-4000-8000-000000000001';
    const row = (model: string, subcategory: string, w: number, d: number, h: number, group: string) => ({
      id,
      name: model,
      subcategory,
      model,
      width: w,
      depth: d,
      height: h,
      installSpecs: { group, counter: group === 'base' },
    });
    const choices = cabinetChoices([
      row('B24', 'base', 24, 24, 34.5, 'base'),
      row('W3030', 'wall', 30, 12, 30, 'wall'),
      row('X1', 'base', 24, 24, 34.5, 'nope'),
    ]);
    expect(choices.map((c) => c.code)).toEqual(['B24', 'W3030']);
    expect(choices[0]!.attributes).toMatchObject({ width: 24, depth: 24, group: 'base', counter: true, catalogItemId: id });
    expect(choices[1]!.attributes).toMatchObject({ boxType: 'wall', depth: 12, group: 'wall' });
  });
});
