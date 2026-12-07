// EZD-1614 (AC-EZD-1614-1 "Changing the start point moves the cuts in the elevation, and wall tile is cut around
// openings in the elevation"; vault/build/assumptions/EZD-1614.md Settled "What is left after EZD-733" and "Wording for
// Josh to confirm": the tile layout bar "{sf} SF · {boxes} boxes"). Hand figures: board wall 117 1/2" x 96" in no
// room, tiled with the default 12" x 24" tile, 1/8" joint, to 96": 117.5 x 96 = 11,280 sq in. A 36" x 48" window
// centred 60" along on a 36" sill takes 36 x 48 = 1,728 sq in: 9,552 sq in = 66.33 SF, 66.4 SF up to 0.1. With 10%
// tile waste and 0% for a straight lay: 66.33 x 1.1 = 72.97 SF, 73.0 SF; 72.97 / 10 SF per box = 7.3, 8 boxes.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  NO_CABINET_SELECTION,
  cabinetView,
  modelObjects,
  wallTileAddChanges,
  wallTileChanges,
} from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, CAB_WALL } from '../../editor/cabinets/test-utils/board-run';
import { createModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { CabinetRunScreen, CabinetRunView } from './CabinetRunView';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const WIN = 'e0000000-0000-4000-8000-0000000000f1';
const TILE = 'e0000000-0000-4000-8000-000000000001';

const windowValue = {
  type: 'opening',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x: 60, y: 0 }, hostWallId: CAB_WALL, axis: null },
    status: 'new',
    level: CAB_FLOOR,
    attributes: {
      kind: 'window',
      width: 36,
      height: 48,
      roughOpening: { width: 38, height: 50 },
      sillHeight: 36,
      swing: null,
      hand: null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  },
};

function tiledModel(o: { window?: boolean; fromLeft?: number } = {}): Objects {
  const objects = new Map(boardModel());
  if (o.window === true) objects.set(WIN, windowValue as never);
  const v0 = cabinetView(modelObjects(objects), CAB_FLOOR)!;
  const [add] = wallTileAddChanges(v0, () => TILE);
  objects.set(add!.id, add!.value!);
  if (o.fromLeft !== undefined) {
    const v1 = cabinetView(modelObjects(objects), CAB_FLOOR)!;
    const [c] = wallTileChanges(v1, modelObjects(objects), { startFromLeft: o.fromLeft });
    objects.set(c!.id, c!.value!);
  }
  return objects;
}

const screen = (objects: Objects) =>
  html(
    <CabinetRunScreen
      view={cabinetView(modelObjects(objects), CAB_FLOOR)}
      selection={NO_CABINET_SELECTION}
      onInput={() => {}}
    />,
  );

// The cut pieces an opening reaches into, as drawn.
const holed = (s: string) => [...s.matchAll(/<g [^>]*data-tile-holes="(\d+)"[^>]*>/g)];

describe('EZD-1614 wall tile cut around openings on the elevation', () => {
  it('AC-EZD-1614-1: a window cuts the tile around it: the pieces it reaches into are drawn with a hole', () => {
    const plain = screen(tiledModel());
    expect(holed(plain)).toHaveLength(0);
    const s = screen(tiledModel({ window: true }));
    const cut = holed(s);
    expect(cut.length).toBeGreaterThan(0);
    for (const m of cut) expect(m[0]).toContain('data-tile-cut="true"');
    expect(s).toMatch(/<path [^>]*fill-rule="evenodd"/);
    expect(s).toContain('data-tile-edges');
  });

  it('AC-EZD-1614-1: moving the start point moves the cuts in the elevation (EZD-733, kept)', () => {
    const starts = (s: string) =>
      [...s.matchAll(/<polygon [^>]*data-tile-cut="true"[^>]*>/g)]
        .filter((m) => /data-y0="0"/.test(m[0]))
        .map((m) => Number(/data-x0="([^"]+)"/.exec(m[0])?.[1]));
    // From the left end the tenth column, 109.125" on, is cut at the wall end; from 6" the first piece (0") is.
    expect(starts(screen(tiledModel()))).toContain(109.125);
    expect(starts(screen(tiledModel({ fromLeft: 6 })))).toContain(0);
    expect(starts(screen(tiledModel({ fromLeft: 6 })))).not.toContain(109.125);
  });
});

describe('EZD-1614 the tile layout bar shows SF and boxes', () => {
  const DEFAULTS = {
    waste_tile: 10,
    pattern_straight: 0,
    pattern_diagonal: 5,
    pattern_herringbone: 10,
    tile_box_coverage: 10,
  };
  const quantity = (s: string) =>
    /<span[^>]*data-testid="cabinet-tile-quantity"[^>]*>([^<]*)<\/span>/.exec(s)?.[1] ?? null;

  it("the window's wall: 73.0 SF with waste, 8 boxes", () => {
    const store = createModelStore({ objects: tiledModel({ window: true }) });
    const s = html(<CabinetRunView store={store} tileDefaults={DEFAULTS} />);
    expect(quantity(s)).toBe('73.0 SF · 8 boxes');
  });

  it('while the tile waste is not set: the SF before waste and a pointer to Defaults', () => {
    const store = createModelStore({ objects: tiledModel({ window: true }) });
    const s = html(
      <CabinetRunView store={store} tileDefaults={{ ...DEFAULTS, waste_tile: null }} />,
    );
    expect(quantity(s)).toBe('66.4 SF before waste · Set tile waste in Defaults');
  });

  it('no quantity on the bar before a wall tile is added', () => {
    const store = createModelStore({ objects: boardModel() });
    const s = html(<CabinetRunView store={store} tileDefaults={DEFAULTS} />);
    expect(s).toContain('data-testid="cabinet-tile-bar"');
    expect(quantity(s)).toBeNull();
  });
});
