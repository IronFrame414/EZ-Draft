// EZD-1917 (AC-EZD-1917-1 "rcpList draws ridge, beams, ACT grids, troffers, zones, shapes and tags from registered
// drawers in today's order (rcp.ts:460-512); rcp.ts keeps every export the lazy module offers today"; editor plan 5.3
// "ceiling/draw/"). Today's order is rcpList's before EZD-1917: the floor list's items, the ridge, beams, framing
// lines (EZD-514), ACT grids, troffers, stored zones then the zone being drawn, shapes then the outline being drawn,
// tags, and the auto-layout preview (EZD-509) last. The export lists are the names rcp.ts and rcp-list.ts exported
// before the split (read from their source at develop e5784207f). No browser.
// AC-EZD-1917-2 ("rcp.test.ts and every ceiling e2e spec pass unchanged"): those files are not edited by this ticket and
// run in the gate as they are (ceiling-rcp, ceiling-devices, ceiling-shapes, act-grid, switching-zones e2e specs); the
// 'exports kept' and 'rcpList draws from the drawers in order' tests below hold the surface they test through.
import {
  CURRENT_SCHEMA_VERSION,
  newRoomAttributes,
  type BeamData,
  type DrawingItem,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { planDetailItems } from '../../../lazy/room-fields/details-drawing';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import type { Objects } from '../../model/patches';
import { planDrawingList } from '../../plan/batches';
import { placeActGrid } from '../../tools/act-grid-edits';
import { placeCeilingDevice } from '../../tools/fixture-tool';
import { DOOR, F1, roomValue, uid } from '../../tools/test-utils/fixtures';
import { placeCeilingShape, placeCeilingTag, SHAPE_DRAFT_ID } from '../ceiling-shapes';
import * as rcp from '../rcp';
import * as rcpListModule from '../rcp-list';
import { ceilingDrawers } from './index.generated';

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const ZONE_ID = uid(80);
const GRID_ID = uid(90);
const LIGHT_ID = uid(91);
const SHAPE_ID = uid(92);
const TAG_ID = uid(93);
const ACT_ROOM_ID = uid(94);

const LIST_EXPORTS = [
  'ACT_START_MARK_IN',
  'AUTO_LAYOUT_DRAFT_ID',
  'AUTO_LAYOUT_GHOST_RADIUS_IN',
  'DIMMER_MARK_PT',
  'DIMMER_SUB_PT',
  'FRAMING_DASH_IN',
  'GREYED_FLOOR_TOKEN',
  'NO_CHECKS',
  'RCP_DEVICE_KINDS',
  'RCP_HVAC_KINDS',
  'RIDGE_DASH_IN',
  'TROFFER_INSET_IN',
  'ZONE_DASH_IN',
  'ZONE_DRAFT_ID',
  'ZONE_LAYER',
  'actGridItems',
  'autoLayoutDraftItems',
  'beamItems',
  'clipToRing',
  'dashes',
  'dimmerMark',
  'flaggedCeilingIds',
  'framingItems',
  'framingRepeats',
  'rcpList',
  'trofferItems',
  'zoneDraftItems',
  'zoneItems',
  'zoneLabelPoint',
];

const RCP_OWN_EXPORTS = [
  'ActGridInspector',
  'ActLegend',
  'AutoLayout',
  'CeilingLegend',
  'CeilingViewStatus',
  'FixtureSchedule',
  'JoistsStatus',
  'Lighting',
  'LightingSection',
  'RoomCeiling',
  'ShapeChooser',
  'actReceiver',
  'framingDrawingFor',
  'framingReceiver',
  'greyedBatches',
  'placeSwitchZone',
  'rcpView',
  'roomAt',
  'shapeReceiver',
  'showRcp',
  'switchZoneReceiver',
  'tagReceiver',
  'zoneDrawingFor',
  'zoneReceiver',
];

describe('EZD-1917 exports kept (AC-EZD-1917-1, AC-EZD-1917-2)', () => {
  it('rcp-list.ts offers every name it offered before the split', () => {
    for (const name of LIST_EXPORTS) expect(rcpListModule, name).toHaveProperty(name);
  });

  it('rcp.ts (the lazy RCP module) offers every name it offered before the split', () => {
    for (const name of [...LIST_EXPORTS, ...RCP_OWN_EXPORTS])
      expect(rcp, name).toHaveProperty(name);
  });
});

describe('EZD-1917 registered drawers', () => {
  it('are listed in rcpList’s order before the split, each with its own order', () => {
    expect(ceilingDrawers.map((d) => d.id)).toEqual([
      'ridge',
      'beams',
      'framing',
      'act-grid',
      'troffers',
      'zones',
      'shapes',
      'tags',
      'auto-layout',
    ]);
    expect(new Set(ceilingDrawers.map((d) => d.order)).size).toBe(ceilingDrawers.length);
  });
});

function apply(
  objects: Map<string, ObjectValue>,
  change: { id: string; value: ObjectValue | null } | null,
) {
  if (change === null || change.value === null) throw new Error('not placed');
  const next = new Map(objects);
  next.set(change.id, change.value);
  return next;
}

/**
 * The 144 x 120 room (EZD-502 fixture) vaulted with a ridge at y = 60, 13' 0" high, a framing joist line at y = 24
 * with no spacing, a level beam set at 9' 0" (EZD-505 fixture), a switching zone, a tray and a tag; beside it a flat
 * 114 x 94 laundry (EZD-511 fixture, moved 200" east) with an ACT grid and a recessed light in it.
 */
function everything(): Map<string, ObjectValue> {
  let objects = new Map(DOOR);
  const room = roomValue([P(0, 0), P(144, 0), P(144, 120), P(0, 120)], 'Family room', null);
  const data = room.data as { attributes: Record<string, unknown> };
  data.attributes = {
    ...(data.attributes as ReturnType<typeof newRoomAttributes>),
    ceilingType: 'vaulted',
    ceiling: {
      heightsBy: 'pitch',
      wallHeights: [],
      pointHeights: [],
      pitch: 9.4,
      ridge: { start: P(0, 60), end: P(144, 60), height: 156 },
    },
    framing: {
      known: 'entered',
      lines: [{ kind: 'joist', start: P(0, 24), end: P(144, 24), spacing: null }],
    },
  };
  objects.set(ROOM_ID, room);
  const beam: BeamData = {
    geometry: { roomId: ROOM_ID, shift: P(0, 0) },
    status: 'new',
    level: F1,
    attributes: {
      placement: 'level_in_vault',
      heightAff: 108,
      match: 'custom',
      matchRoomId: null,
      width: 6,
      height: 8,
      layout: { by: 'spacing', spacing: 48 },
      length: null,
      direction: 'across_ridge',
      endDetail: 'square',
    },
  };
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: beam as unknown as Record<string, unknown>,
  });
  objects.set(
    ACT_ROOM_ID,
    roomValue([P(200, 0), P(314, 0), P(314, 94), P(200, 94)], 'Laundry', null),
  );
  const grid = placeActGrid(objects, F1, P(250, 50), 'new', () => GRID_ID, 0.5);
  if (grid.kind !== 'placed') throw new Error('grid not placed');
  objects = apply(objects, grid.change);
  objects = apply(
    objects,
    placeCeilingDevice('recessed_light', P(257, 59), { level: F1, newId: () => LIGHT_ID }),
  );
  objects.set(ZONE_ID, {
    type: 'switch_zone',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { roomId: ROOM_ID, boundary: [P(24, 24), P(96, 24), P(96, 72), P(24, 72)] },
      status: 'new',
      level: F1,
      attributes: { dimmer: true },
    },
  });
  objects = apply(
    objects,
    placeCeilingShape(
      objects,
      F1,
      'tray',
      [P(12, 84), P(60, 84), P(60, 108), P(12, 108)],
      6,
      'new',
      () => SHAPE_ID,
    ),
  );
  objects = apply(
    objects,
    placeCeilingTag(objects, F1, P(120, 100), 'new', () => TAG_ID),
  );
  return objects;
}

/** Which drawer (or the floor list) an item of the fixture's RCP comes from. */
function stageOf(item: DrawingItem, floorIds: ReadonlySet<string>): string {
  const id = item.objectId.toLowerCase();
  if (id === ROOM_ID || id === ACT_ROOM_ID) {
    if (item.kind === 'text' && item.text.startsWith('RIDGE')) return 'ridge';
    if (item.kind === 'line' && item.from.y === 60 && item.to.y === 60) return 'ridge';
    if (item.kind === 'line' && item.from.y === 24 && item.to.y === 24) return 'framing';
  }
  const byId: Record<string, string> = {
    [BEAM_ID]: 'beams',
    [GRID_ID]: 'act-grid',
    [LIGHT_ID]: 'troffers',
    [ZONE_ID]: 'zones',
    [rcp.ZONE_DRAFT_ID]: 'zone-draft',
    [SHAPE_ID]: 'shapes',
    [SHAPE_DRAFT_ID]: 'shape-draft',
    [TAG_ID]: 'tags',
    [rcp.AUTO_LAYOUT_DRAFT_ID]: 'auto-layout',
  };
  return byId[id] ?? (floorIds.has(id) ? 'floor' : `unknown ${id}`);
}

describe('EZD-1917 rcpList draws from the drawers in order (AC-EZD-1917-1, AC-EZD-1917-2)', () => {
  it('draws the floor items, then ridge, beams, framing, ACT grids, troffers, zones, shapes, tags, preview', () => {
    const objects: Objects = everything();
    // The ceiling devices' marks come with the details drawing, as on the Ceiling surface (EZD-511 troffer test).
    const floor = planDrawingList(objects, { extraItems: planDetailItems }, null, null)!;
    const floorIds = new Set(floor.items.map((i) => i.objectId.toLowerCase()));
    const list = rcp.rcpList(
      floor,
      objects,
      rcp.NO_CHECKS,
      [P(10, 10), P(30, 10)],
      [P(10, 100), P(40, 100)],
      [P(72, 30)],
    )!;
    const stages: string[] = [];
    for (const item of list.items) {
      const s = stageOf(item, floorIds);
      if (stages[stages.length - 1] !== s) stages.push(s);
    }
    expect(stages).toEqual([
      'floor',
      'ridge',
      'beams',
      'framing',
      'act-grid',
      'troffers',
      'zones',
      'zone-draft',
      'shapes',
      'shape-draft',
      'tags',
      'auto-layout',
    ]);
  });

  it('adds nothing after the floor items when no drawer has anything to draw', () => {
    const objects = new Map(DOOR);
    objects.set(
      ROOM_ID,
      roomValue([P(0, 0), P(144, 0), P(144, 120), P(0, 120)], 'Family room', null),
    );
    const floor = planDrawingList(objects, {}, null, null)!;
    const kept = floor.items.filter((i) => i.layer !== 'dimensions' && i.objectId !== uid(50));
    expect(rcp.rcpList(floor, objects)!.items).toEqual(kept);
  });
});
