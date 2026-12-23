// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1 to -5; vault/build/assumptions/EZD-2044.md). Expected values are worked by
// hand: wall W1 runs (0,0) to (120,0), 4.5" thick centred on its line, so its left face (+y, walking start to end) is
// at y = +2.25 and its right face at y = -2.25 (wall.ts wallFaceOffsets). Wall W2 runs (0,0) to (0,96), its left face
// at x = -2.25. A shower head or handle is a 6" circle (6" x 6") whose back edge sits on the face, so its centre is 3"
// off the face: 5.25" off W1's line. On the left of W1 its back (the left of its axis) faces -y, so its axis runs
// -x: (-1, 0); on the right the axis runs +x. Heights start at 80" (head) and 48" (handle), Q-0921.
import { describe, expect, it } from 'vitest';
import { buildDrawingList } from '../drawing/build';
import { symbolIdOf, SYSTEM_SYMBOLS, usedSymbols } from '../drawing/symbol-key';
import { moveSelection } from '../moves/selection';
import { plumbingLocations } from '../plumbing/locations';
import {
  CURRENT_SCHEMA_VERSION,
  FIXTURE_KINDS,
  parseStoredObject,
  WALL_FIXTURE_HEIGHTS_IN,
  type FixtureData,
  type ModelObject,
} from '../schema';
import { countTakeoff } from '../takeoff/counts';
import { createWallData, type WallObject } from '../walls/wall';
import { fixtureSymbolItems } from './fixture-symbol';
import type { FixtureObject } from './fixtures';
import { placeWallFixture, slideWallFixture, wallFixtureHostUpdates } from './wall-fixtures';

const F1 = '00000000-0000-4000-8000-0000000000f1';
const W1 = '00000000-0000-4000-8000-0000000000a1';
const W2 = '00000000-0000-4000-8000-0000000000a2';
const SH = '00000000-0000-4000-8000-0000000000c1';
const V = '00000000-0000-4000-8000-0000000000c2';

function wall(id: string, start: { x: number; y: number }, end: { x: number; y: number }): WallObject {
  const r = createWallData({ start, end, level: F1, thicknessSide: 'center' });
  if (!r.ok) throw new Error(r.reason);
  return { id, type: 'wall', data: r.data };
}
const w1 = wall(W1, { x: 0, y: 0 }, { x: 120, y: 0 });
const w2 = wall(W2, { x: 0, y: 0 }, { x: 0, y: 96 });

function draft(kind: 'shower_head' | 'shower_handle', status: FixtureData['status'] = 'new'): FixtureData {
  return {
    geometry: { center: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
    status,
    level: F1,
    attributes: { kind, width: 6, depth: 6, height: WALL_FIXTURE_HEIGHTS_IN[kind] },
  };
}

const close = (p: { x: number; y: number }, q: { x: number; y: number }) => {
  expect(p.x).toBeCloseTo(q.x, 9);
  expect(p.y).toBeCloseTo(q.y, 9);
};

function on(id: string, data: FixtureData | null): FixtureObject {
  if (data === null) throw new Error('not placed');
  return { id, type: 'fixture', data };
}

describe('EZD-2044 shower head and shower handle', () => {
  it('AC-EZD-2044-1: both are fixture kinds and start at 80" and 48" above the floor', () => {
    expect(FIXTURE_KINDS).toContain('shower_head');
    expect(FIXTURE_KINDS).toContain('shower_handle');
    expect(WALL_FIXTURE_HEIGHTS_IN).toEqual({ shower_head: 80, shower_handle: 48 });
  });

  it('AC-EZD-2044-1, AC-EZD-2044-5: a click near a wall places it on the face clicked, back to the wall, with the given status', () => {
    const left = placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 });
    expect(left?.geometry.hostWallId).toBe(W1);
    close(left!.geometry.center, { x: 30, y: 5.25 });
    close(left!.geometry.axis, { x: -1, y: 0 });
    expect(left?.status).toBe('new');
    const right = placeWallFixture({ data: draft('shower_handle', 'existing'), at: { x: 30, y: -4 }, objects: [w1], captureIn: 12 });
    close(right!.geometry.center, { x: 30, y: -5.25 });
    close(right!.geometry.axis, { x: 1, y: 0 });
    expect(right?.status).toBe('existing');
    expect(right?.attributes.height).toBe(48);
  });

  it('AC-EZD-2044-5: a click in open floor places nothing', () => {
    expect(placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 40 }, objects: [w1], captureIn: 12 })).toBeNull();
    expect(placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [], captureIn: 12 })).toBeNull();
  });

  it('AC-EZD-2044-5: it is kept between the wall ends (centre 3" in from the end)', () => {
    const p = placeWallFixture({ data: draft('shower_head'), at: { x: 119, y: 5 }, objects: [w1], captureIn: 12 });
    close(p!.geometry.center, { x: 117, y: 5.25 });
  });

  it('AC-EZD-2044-1, AC-EZD-2044-4: a placed one is a valid stored fixture; a host is only for the two wall kinds', () => {
    const data = placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 });
    const ok = parseStoredObject({ id: SH, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data });
    expect(ok.ok).toBe(true);
    const noHost = { ...draft('shower_head') };
    expect(parseStoredObject({ id: SH, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data: noHost }).ok).toBe(false);
    const toilet = {
      geometry: { center: { x: 0, y: 0 }, axis: { x: 1, y: 0 }, hostWallId: W1 },
      status: 'new',
      level: F1,
      attributes: { kind: 'toilet', width: 20, depth: 28 },
    };
    expect(parseStoredObject({ id: SH, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data: toilet }).ok).toBe(false);
  });

  it('AC-EZD-2044-4: a fixture saved before this change opens unchanged at the same version', () => {
    const stored = {
      geometry: { center: { x: 40, y: 20 }, axis: { x: 0, y: 1 } },
      status: 'existing',
      level: F1,
      attributes: { kind: 'sink', width: 33, depth: 22 },
    };
    const r = parseStoredObject({ id: SH, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data: stored });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.object.data).toEqual(stored);
  });

  it('AC-EZD-2044-2: a head and a handle of one shower sit on different walls; moving one alone leaves the other', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1, w2], captureIn: 12 }));
    const handle = on(V, placeWallFixture({ data: draft('shower_handle'), at: { x: -10, y: 40 }, objects: [w1, w2], captureIn: 12 }));
    expect(head.data.geometry.hostWallId).toBe(W1);
    expect(handle.data.geometry.hostWallId).toBe(W2);
    // W2 runs +y; its left (-x) face is at x = -2.25, so the handle's centre is at x = -5.25.
    close(handle.data.geometry.center, { x: -5.25, y: 40 });
    const objects: ModelObject[] = [w1, w2, head, handle];
    const r = moveSelection(objects, [SH], { x: 10, y: 0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.changed.map((o) => o.id)).toEqual([SH]);
    close((r.changed[0] as FixtureObject).data.geometry.center, { x: 40, y: 5.25 });
  });

  it('AC-EZD-2044-5: dragged alone it slides only along its wall (the part across the wall is dropped)', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const r = moveSelection([w1, head], [SH], { x: 12, y: 30 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const moved = r.changed[0] as FixtureObject;
    close(moved.data.geometry.center, { x: 42, y: 5.25 });
    expect(moved.data.geometry.hostWallId).toBe(W1);
    const slid = slideWallFixture(head, w1, { x: 500, y: -50 });
    close(slid!.data.geometry.center, { x: 117, y: 5.25 });
  });

  it('AC-EZD-2044-5: moved with its selected wall it moves by the same delta', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const r = moveSelection([w1, head], [W1, SH], { x: 0, y: 24 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const moved = r.changed.find((o) => o.id === SH) as FixtureObject;
    close(moved.data.geometry.center, { x: 30, y: 29.25 });
  });

  it('AC-EZD-2044-5: a wall edit carries it: moved by the delta, stretched from its fixed end, turned with the wall', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const far = on(V, placeWallFixture({ data: draft('shower_handle'), at: { x: 100, y: -10 }, objects: [w1], captureIn: 12 }));
    const fixtures = [head, far];
    // Moved 24" north: both move 24" north.
    const up = wallFixtureHostUpdates({ walls: [wall(W1, { x: 0, y: 24 }, { x: 120, y: 24 })], previousWalls: [w1], fixtures });
    close(up[0]!.data.geometry.center, { x: 30, y: 29.25 });
    close(up[1]!.data.geometry.center, { x: 100, y: 18.75 });
    // The end pulled in to 60": the head (30" from the start) stays; the handle (100") is kept 3" inside the end.
    const short = wallFixtureHostUpdates({ walls: [wall(W1, { x: 0, y: 0 }, { x: 60, y: 0 })], previousWalls: [w1], fixtures });
    expect(short.map((o) => o.id)).toEqual([V]);
    close(short[0]!.data.geometry.center, { x: 57, y: -5.25 });
    // The start pulled out to -30": both keep their distance from the end that stayed (90" and 20").
    const long = wallFixtureHostUpdates({ walls: [wall(W1, { x: -30, y: 0 }, { x: 120, y: 0 })], previousWalls: [w1], fixtures });
    expect(long).toEqual([]);
    // Turned to run north from its start: the head 30" up it on its left (-x) face, facing +x.
    const turned = wallFixtureHostUpdates({ walls: [wall(W1, { x: 0, y: 0 }, { x: 0, y: 120 })], previousWalls: [w1], fixtures });
    close(turned[0]!.data.geometry.center, { x: -5.25, y: 30 });
    close(turned[0]!.data.geometry.axis, { x: 0, y: -1 });
    // Unchanged: nothing.
    expect(wallFixtureHostUpdates({ walls: [w1], previousWalls: [w1], fixtures })).toEqual([]);
  });

  it('AC-EZD-2044-5: when its wall is deleted it stays where it stands, flagged (as openings and blocking)', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const r = wallFixtureHostUpdates({ walls: [], previousWalls: [w1], fixtures: [head] });
    expect(r).toHaveLength(1);
    expect(r[0]!.data.geometry.hostWallId).toBeNull();
    expect(r[0]!.data.geometry.center).toEqual(head.data.geometry.center);
    expect(parseStoredObject({ id: SH, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data: r[0]!.data }).ok).toBe(true);
  });

  it('AC-EZD-2044-3: each draws its own lettered circle in its status layer, 6" across', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head', 'new'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const handle = on(V, placeWallFixture({ data: draft('shower_handle', 'demo'), at: { x: 60, y: 10 }, objects: [w1], captureIn: 12 }));
    for (const [o, text, layer] of [
      [head, 'SH', 'new'],
      [handle, 'V', 'demo'],
    ] as const) {
      const items = fixtureSymbolItems(o, 6.75);
      const arcs = items.filter((i) => i.kind === 'arc');
      const texts = items.filter((i) => i.kind === 'text');
      expect(arcs).toHaveLength(1);
      expect(arcs[0]).toMatchObject({ radius: 3, startAngle: 0, endAngle: 360, layer, objectId: o.id });
      close((arcs[0] as { center: { x: number; y: number } }).center, o.data.geometry.center);
      expect(texts.map((t) => (t as { text: string }).text)).toEqual([text]);
      expect(items.every((i) => i.layer === layer)).toBe(true);
    }
  });

  it('AC-EZD-2044-3: the plan drawing list (canvas and sheets) carries both symbols, wall and fixture apart', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const handle = on(V, placeWallFixture({ data: draft('shower_handle', 'existing'), at: { x: -10, y: 40 }, objects: [w1, w2], captureIn: 12 }));
    const list = buildDrawingList(
      { objects: [{ id: F1, type: 'floor', data: { name: 'Floor 1', order: 1 } }, w1, w2, head, handle] },
      { level: F1, dimensionTextPt: 10, roomHatch: null, roomLabelPt: 11 },
    );
    const mine = (id: string) =>
      list.items
        .filter((i) => i.objectId === id)
        .map((i) => (i.kind === 'arc' ? ['arc', i.layer, i.radius] : i.kind === 'text' ? ['text', i.layer, i.text] : [i.kind]));
    expect(mine(SH)).toEqual([
      ['arc', 'new', 3],
      ['text', 'new', 'SH'],
    ]);
    expect(mine(V)).toEqual([
      ['arc', 'existing', 3],
      ['text', 'existing', 'V'],
    ]);
  });

  it('AC-EZD-2044-3: the sheet legend lists each one with its lettered circle', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const handle = on(V, placeWallFixture({ data: draft('shower_handle'), at: { x: 60, y: 10 }, objects: [w1], captureIn: 12 }));
    expect(symbolIdOf(head)).toBe('fixture.shower_head');
    expect(symbolIdOf(handle)).toBe('fixture.shower_handle');
    const used = usedSymbols([w1, head, handle], F1).filter((s) => s.id.startsWith('fixture.'));
    expect(used).toEqual([
      { id: 'fixture.shower_head', group: 'plumbing', label: 'Shower head', glyph: { kind: 'circle', text: 'SH' } },
      { id: 'fixture.shower_handle', group: 'plumbing', label: 'Shower handle', glyph: { kind: 'circle', text: 'V' } },
    ]);
    expect(SYSTEM_SYMBOLS.find((s) => s.id === 'fixture.toilet')?.glyph).toEqual({ kind: 'outline' });
  });

  it('AC-EZD-2044-4: the takeoff counts New shower heads and handles, one EA line per kind', () => {
    const heads = [SH, '00000000-0000-4000-8000-0000000000c3'].map((id, i) =>
      on(id, placeWallFixture({ data: draft('shower_head'), at: { x: 20 + 40 * i, y: 10 }, objects: [w1], captureIn: 12 })),
    );
    const handle = on(V, placeWallFixture({ data: draft('shower_handle'), at: { x: 30, y: -10 }, objects: [w1], captureIn: 12 }));
    const oldHandle = on('00000000-0000-4000-8000-0000000000c4', placeWallFixture({ data: draft('shower_handle', 'existing'), at: { x: 90, y: -10 }, objects: [w1], captureIn: 12 }));
    const lines = countTakeoff([w1, ...heads, handle, oldHandle], { countertopWaste: null, wireSlack: null }, { scope: 'new' }).filter(
      (l) => l.item === 'fixture',
    );
    expect(lines.map((l) => [l.key, l.unit, l.qty])).toEqual([
      ['shower_head', 'EA', 2],
      ['shower_handle', 'EA', 1],
    ]);
  });

  it('AC-EZD-2044-4: plumbing locations: the handle has hot and cold 4" each side of its centre on the face, the head its mixed supply', () => {
    const head = on(SH, placeWallFixture({ data: draft('shower_head'), at: { x: 30, y: 10 }, objects: [w1], captureIn: 12 }));
    const handle = on(V, placeWallFixture({ data: draft('shower_handle'), at: { x: 60, y: 10 }, objects: [w1], captureIn: 12 }));
    // Facing the handle from its front (from +y looking -y), its axis (-x) points to the right, so hot (left) is +x.
    const v = plumbingLocations(handle);
    expect(v.map((l) => l.kind)).toEqual(['hot', 'cold']);
    close(v[0]!.point, { x: 64, y: 2.25 });
    close(v[1]!.point, { x: 56, y: 2.25 });
    const h = plumbingLocations(head);
    expect(h.map((l) => l.kind)).toEqual(['mixed']);
    close(h[0]!.point, { x: 30, y: 2.25 });
  });
});
