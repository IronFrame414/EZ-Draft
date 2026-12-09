// EZD-734 (AC-EZD-734-1, -2; vault/build/assumptions/EZD-734.md Settled "Where who signed and when shows": "in the tile
// layout panel (EZD-733)"): the wall tile bar on the cabinet elevation ends with the tile layout's client sign-off.
// Expected text from the Settled row: "Tile layout signed off by {name} · {Mon D, YYYY}", or "Tile layout changed
// since sign-off", or nothing before any sign-off. The wall tile is EZD-733's board run fixture.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { TileSignoff } from '../../lib/sheets/tile-signoff';
import { catalogFor } from '../../server/messages/catalog';
import {
  NO_CABINET_SELECTION,
  cabinetView,
  modelObjects,
  wallTileAddChanges,
} from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR } from '../../editor/cabinets/test-utils/board-run';
import { CabinetRunScreen } from './CabinetRunView';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

function tiled() {
  const objects = new Map(boardModel());
  const v0 = cabinetView(modelObjects(objects), CAB_FLOOR)!;
  const [add] = wallTileAddChanges(v0, () => 'e0000000-0000-4000-8000-000000000001');
  objects.set(add!.id, add!.value!);
  return cabinetView(modelObjects(objects), CAB_FLOOR)!;
}

const SIGNED: TileSignoff = {
  printedName: 'Jo Hendricks',
  approvedAt: '2026-12-09T15:00:00.000Z',
  timeZone: 'America/Chicago',
  changed: false,
};

const line = (signoff: TileSignoff | null) =>
  elements(
    html(
      <CabinetRunScreen view={tiled()} selection={NO_CABINET_SELECTION} onInput={() => {}} tileSignoff={signoff} />,
    ),
    'cabinet-tile-signoff',
  );

describe('EZD-734 wall tile bar: the sign-off line', () => {
  it('AC-EZD-734-1 shows who signed off and when', () => {
    const l = line(SIGNED);
    expect(l).toHaveLength(1);
    expect(textOf(l[0].inner)).toBe('Tile layout signed off by Jo Hendricks · Dec 9, 2026');
  });

  it('AC-EZD-734-2 a changed layout shows it needs a new sign-off', () => {
    expect(textOf(line({ ...SIGNED, changed: true })[0].inner)).toBe('Tile layout changed since sign-off');
  });

  it('shows nothing before any sign-off', () => {
    expect(line(null)).toHaveLength(0);
  });
});
