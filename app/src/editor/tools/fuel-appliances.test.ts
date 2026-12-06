// EZD-655 AC-EZD-655-1, -2, -3: fuel-burning appliances, heaters and generators on the Mechanical layer.
// Expected values from the spec, never the code:
// - phase-57 EZD-655: the twelve kinds in the Mechanical section, in its order; "Plan symbol: outline with its letters
//   (FURN, OF, B, WF, UGH, UH, IR, STOVE, FS, SH, GEN) at the centre as EZD-731's AH and CU, vent terminal a 4 in.
//   circle on the wall"; "A gas utility point may serve these kinds"; a row on the M2.0 equipment schedule.
// - vault/build/assumptions/EZD-644.md starting sizes (gas furnace 22" x 30", ... standby generator 48" x 26").
// - vault/build/assumptions/EZD-655.md: both wall furnaces read WF; the 4 in. circle is 4 in. across (radius 2).
// - Q-0704 05-screens: after an appliance moves its linked utility points stay put and are listed with their distance
//   from the new outline.
// - 09j Default wall: 4 1/2" thick, so a terminal on the outside face of a wall whose inside face is y = 0 sits at
//   y = -4.5.
// By hand: a gas furnace 22" x 30" at (100, 100) has corners (89, 85), (111, 85), (111, 115), (89, 115). Moved 48" to
// (148, 100) its outline runs x 137 to 159, so a gas point left at (100, 100) is 37" from it.
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SNAP_SETTINGS,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
  type UtilityPointObject,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import { mechanicalViewportDrawingList } from '../../lazy/mechanical-sheet';
import { equipmentRows, equipmentSheetFor } from '../../lib/sheets/trade-tables';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { PhaseEyes } from '../../lib/plan/phase-view';
import { levelModelObjects } from '../inspector/inspector-edits';
import { createLayerSetting, objectLayers, type LayerPhase } from '../layers/layer-setting';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import { fixturesModule } from './fixtures-module';
import { planDrawingList } from '../plan/batches';
import { linkedFixture, servedAt, utilitiesToMove } from './fixture-geometry';
import {
  MECHANICAL_KINDS,
  MECHANICAL_SIZES,
  mechanicalChoice,
  placeFixture,
  utilityChoice,
} from './fixture-tool';
import {
  applyChanges,
  baseObjects,
  F1,
  idSeq,
  roomValue,
  uid,
  WHO,
  withWalls,
} from './test-utils/fixtures';
import { ventTerminalAt, ventTerminalChange } from './vent-terminal';

const KINDS = [
  ['gas_furnace', 'FURN', 22, 30],
  ['oil_furnace', 'OF', 22, 30],
  ['boiler', 'B', 24, 30],
  ['gas_wall_furnace', 'WF', 16, 8],
  ['oil_wall_furnace', 'WF', 16, 8],
  ['unvented_gas_heater', 'UGH', 24, 8],
  ['gas_unit_heater', 'UH', 24, 24],
  ['infrared_heater', 'IR', 48, 12],
  ['solid_fuel_stove', 'STOVE', 28, 24],
  ['fireplace_stove', 'FS', 28, 24],
  ['sauna_heater', 'SH', 16, 12],
  ['generator', 'GEN', 48, 26],
] as const;

const ALL_ON: PhaseEyes = { existing: true, demo: true, new: true };
const phase = (): LayerPhase => ({
  get: () => ({ eyes: ALL_ON }),
  version: () => 0,
  setEye: () => {},
  subscribe: () => () => {},
});

const place = (
  objects: Map<string, ObjectValue>,
  kind: (typeof KINDS)[number][0],
  at: { x: number; y: number },
  n: number,
) => {
  const change = placeFixture(mechanicalChoice(kind), at, {
    level: F1,
    objects: levelModelObjects(objects, F1),
    newId: idSeq(n),
    status: 'new',
  });
  expect(change).not.toBeNull();
  return applyChanges(objects, [change!]);
};

const itemsOf = (
  objects: Map<string, ObjectValue>,
  layers: ReturnType<typeof createLayerSetting>,
  id: string,
) =>
  planDrawingList(objects, { extraItems: planDetailItems }, layers, null)!.items.filter(
    (i) => i.objectId.toLowerCase() === id,
  );

// Save and reload: the stored value as JSON, read back through the schema.
function reload(objects: Map<string, ObjectValue>): ModelObject[] {
  const saved: StoredObject[] = JSON.parse(
    JSON.stringify(
      [...objects].map(([id, v]) => ({
        id,
        type: v.type,
        schema_version: v.schemaVersion,
        data: v.data,
      })),
    ),
  ) as StoredObject[];
  return saved.map((s) => {
    const r = parseStoredObject(s);
    expect(r.ok, s.type).toBe(true);
    return (r as { ok: true; object: ModelObject }).object;
  });
}

describe('EZD-655 AC-EZD-655-1 each kind places from the Mechanical section on the Mechanical layer', () => {
  it('the Mechanical section lists the twelve kinds after the registers, in the ticket order', () => {
    expect([...MECHANICAL_KINDS]).toEqual([
      'air_handler',
      'condenser',
      'supply',
      'return',
      ...KINDS.map((k) => k[0]),
    ]);
  });

  it.each(KINDS)(
    'a %s places as hvac at its starting size, draws its outline and %s, and hides with Mechanical',
    (kind, letters, w, d) => {
      expect(MECHANICAL_SIZES[kind]).toEqual({ width: w, depth: d });
      const objects = place(baseObjects(), kind, { x: 200, y: 100 }, 1);
      const id = uid(1);
      const stored = objects.get(id)!;
      expect(stored.type).toBe('hvac');
      expect(stored.data).toEqual({
        geometry: { center: { x: 200, y: 100 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: F1,
        attributes: { kind, width: w, depth: d },
      });
      expect(objectLayers('hvac', 'new', kind)).toEqual(['new', 'mechanical']);

      const layers = createLayerSetting(phase());
      const items = itemsOf(objects, layers, id);
      const lines = items.filter((i) => i.kind === 'line');
      expect(lines).toHaveLength(4);
      const from = lines.map((l) => (l.kind === 'line' ? l.from : null));
      for (const corner of [
        { x: 200 - w / 2, y: 100 - d / 2 },
        { x: 200 + w / 2, y: 100 - d / 2 },
        { x: 200 + w / 2, y: 100 + d / 2 },
        { x: 200 - w / 2, y: 100 + d / 2 },
      ])
        expect(from).toContainEqual(corner);
      const texts = items.filter((i) => i.kind === 'text');
      expect(texts).toHaveLength(1);
      expect(texts[0]!.kind === 'text' && texts[0]!.text).toBe(letters);
      expect(texts[0]!.kind === 'text' && texts[0]!.at).toEqual({ x: 200, y: 100 });
      expect(items.every((i) => i.layer === 'new')).toBe(true);

      layers.setMechanicalEye(false);
      expect(itemsOf(objects, layers, id)).toHaveLength(0);
      layers.setMechanicalEye(true);
      expect(itemsOf(objects, layers, id)).toHaveLength(5);
    },
  );

  it('takes the View status, Existing in the Existing view', () => {
    const change = placeFixture(
      mechanicalChoice('boiler'),
      { x: 0, y: 0 },
      {
        level: F1,
        objects: [],
        newId: idSeq(1),
        status: 'existing',
      },
    );
    expect((change!.value!.data as { status: string }).status).toBe('existing');
  });
});

describe('EZD-655 AC-EZD-655-2 a gas utility point serves a gas furnace', () => {
  const FURNACE = uid(1);
  const GAS = uid(2);
  const setup = () => {
    const withFurnace = place(baseObjects(), 'gas_furnace', { x: 100, y: 100 }, 1);
    const change = placeFixture(
      utilityChoice('gas'),
      { x: 100, y: 100 },
      {
        level: F1,
        objects: levelModelObjects(withFurnace, F1),
        newId: idSeq(2),
        status: 'new',
      },
    );
    return applyChanges(withFurnace, [change!]);
  };

  it('a gas point placed inside the furnace outline links to it, and the link survives save and reload', () => {
    const objects = setup();
    expect((objects.get(GAS)!.data.attributes as { servesObjectId: string }).servesObjectId).toBe(
      FURNACE,
    );
    const back = reload(objects);
    const point = back.find(
      (o): o is UtilityPointObject => o.id === GAS && o.type === 'utility_point',
    )!;
    expect(point.data.attributes.servesObjectId).toBe(FURNACE);
    expect(linkedFixture(point, back)?.id).toBe(FURNACE);
  });

  it('a water point inside the furnace outline does not link to it; an electric point does not either', () => {
    const objects = place(baseObjects(), 'gas_furnace', { x: 100, y: 100 }, 1);
    const model = levelModelObjects(objects, F1);
    expect(servedAt(model, { x: 100, y: 100 }, F1, 'gas')?.id).toBe(FURNACE);
    expect(servedAt(model, { x: 100, y: 100 }, F1, 'water')).toBeNull();
    expect(servedAt(model, { x: 100, y: 100 }, F1, 'electric')).toBeNull();
  });

  it('a gas point serves each fuel-burning kind', () => {
    for (const [kind] of KINDS) {
      const model = levelModelObjects(place(baseObjects(), kind, { x: 0, y: 0 }, 1), F1);
      expect(servedAt(model, { x: 0, y: 0 }, F1, 'gas')?.id, kind).toBe(FURNACE);
    }
  });

  it('moving the furnace lists the gas point to move, with its distance from the new outline', () => {
    const before = reload(setup());
    const after = before.map((o) =>
      o.id === FURNACE && o.type === 'hvac'
        ? {
            ...o,
            data: { ...o.data, geometry: { ...o.data.geometry, center: { x: 148, y: 100 } } },
          }
        : o,
    );
    expect(utilitiesToMove(before, after)).toEqual([
      { fixtureId: FURNACE, utilities: [{ pointId: GAS, kind: 'gas', distance: 37 }] },
    ]);
    expect(utilitiesToMove(before, before)).toEqual([]);
  });
});

describe('EZD-655 AC-EZD-655-3 vent terminal and the M2.0 equipment schedule', () => {
  // A 144" x 120" room: walls S (0,0)-(144,0), E, N, W with their inside face on the room (uid 1 to 4), the room, and
  // a gas furnace at (100, 20), nearest the S wall.
  const FURNACE = uid(20);
  const S_WALL = uid(1);
  const box = [
    { x: 0, y: 0 },
    { x: 144, y: 0 },
    { x: 144, y: 120 },
    { x: 0, y: 120 },
  ];
  const room = () => {
    const walls = withWalls(baseObjects(), 1, box, true);
    walls.set(uid(10), roomValue(box, 'Utility', null));
    return place(walls, 'gas_furnace', { x: 100, y: 20 }, 20);
  };

  it('is placed on the outside face of the nearest exterior wall and stored on the appliance', () => {
    const objects = room();
    const change = ventTerminalChange(objects, levelModelObjects(objects, F1), FURNACE);
    expect(change).not.toBeNull();
    const after = applyChanges(objects, [change!]);
    const back = reload(after).find((o) => o.id === FURNACE)!;
    expect(back.type === 'hvac' && back.data.attributes.ventTerminal).toEqual({
      point: { x: 100, y: -4.5 },
      hostWallId: S_WALL,
    });
  });

  it('is drawn as a 4 in. circle at its point, with the appliance, and hides with Mechanical', () => {
    const objects = room();
    const after = applyChanges(objects, [
      ventTerminalChange(objects, levelModelObjects(objects, F1), FURNACE)!,
    ]);
    const layers = createLayerSetting(phase());
    const arcs = itemsOf(after, layers, FURNACE).filter((i) => i.kind === 'arc');
    expect(arcs).toHaveLength(1);
    const arc = arcs[0]!;
    expect(
      arc.kind === 'arc' && {
        center: arc.center,
        radius: arc.radius,
        start: arc.startAngle,
        end: arc.endAngle,
      },
    ).toEqual({ center: { x: 100, y: -4.5 }, radius: 2, start: 0, end: 360 });
    expect(arc.layer).toBe('new');
    layers.setMechanicalEye(false);
    expect(itemsOf(after, layers, FURNACE)).toHaveLength(0);
  });

  it('skips a wall with a room on both sides; a floor with no exterior wall gives none', () => {
    const objects = room();
    // A second room south of the S wall makes it interior; the nearest exterior wall is then the E wall (44" away).
    objects.set(
      uid(11),
      roomValue(
        [
          { x: 0, y: -100 },
          { x: 144, y: -100 },
          { x: 144, y: -4.5 },
          { x: 0, y: -4.5 },
        ],
        'Hall',
        null,
      ),
    );
    const t = ventTerminalAt(levelModelObjects(objects, F1), F1, { x: 100, y: 20 });
    expect(t?.hostWallId).toBe(uid(2));
    expect(t?.point).toEqual({ x: 148.5, y: 20 });
    const bare = place(baseObjects(), 'gas_furnace', { x: 0, y: 0 }, 20);
    expect(ventTerminalChange(bare, levelModelObjects(bare, F1), FURNACE)).toBeNull();
  });

  it('removing it clears the stored terminal', () => {
    const objects = room();
    const placed = applyChanges(objects, [
      ventTerminalChange(objects, levelModelObjects(objects, F1), FURNACE)!,
    ]);
    const removed = ventTerminalChange(placed, levelModelObjects(placed, F1), FURNACE, {
      remove: true,
    });
    expect(
      (applyChanges(placed, [removed!]).get(FURNACE)!.data.attributes as { ventTerminal: unknown })
        .ventTerminal,
    ).toBeNull();
  });

  it('a gas furnace is a row of the M2.0 equipment schedule and prints on M1.0', () => {
    const objects = place(baseObjects(), 'gas_furnace', { x: 100, y: 100 }, 1);
    const stored: StoredObject[] = [...objects].map(([id, v]) => ({
      id,
      type: v.type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data: v.data,
    }));
    const floors = [{ id: F1, name: 'Floor 1' }];
    expect(equipmentRows(stored, floors)).toEqual([['Gas furnace', 'New', 'Floor 1', '22" x 30"']]);
    const sheet = equipmentSheetFor('M2.0', '24x36', stored, floors);
    expect(sheet).toHaveLength(1);
    const words = sheet[0]!.list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));
    expect(words).toContain('Gas furnace');
    const m1 = mechanicalViewportDrawingList(stored, F1, 'proposed');
    expect(
      m1.items
        .filter((i) => i.objectId === uid(1))
        .flatMap((i) => (i.kind === 'text' ? [i.text] : [])),
    ).toEqual(['FURN']);
  });
});

// The same through the editor: the Fixtures tool places a gas furnace, then a gas point clicked inside it links to it.
describe('EZD-655 AC-EZD-655-2 in the editor', () => {
  const PPI = 8 / 3;
  const toScreen = (p: { x: number; y: number }) => ({ x: p.x * PPI, y: -p.y * PPI });
  const ev = (kind: PlanPointerEvent['kind'], x: number, y: number) =>
    ({
      kind,
      model: { x, y },
      screen: toScreen({ x, y }),
      pointerType: 'mouse',
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
    }) as PlanPointerEvent;

  it('a gas point clicked inside a placed gas furnace serves it, and moving the furnace lists it to move', async () => {
    const store = createModelStore({ objects: baseObjects() });
    let receiver: PlanPointerReceiver | null = null;
    const handle: DrawingHandle = {
      getCursor: () => null,
      getPixelsPerInch: () => PPI,
      modelToScreen: toScreen,
      onCameraChange: () => () => {},
      setPointerReceiver: (r) => void (receiver = r),
      setHoverMode: () => {},
      getHoveredWallId: () => null,
      wallAt: () => null,
    };
    const controller = createDrawingController({
      handle,
      store,
      viewer: { appUserId: WHO, canEdit: true },
      onMessage: () => {},
      newId: idSeq(100),
      snapSettings: () => ({ ...DEFAULT_SNAP_SETTINGS, enabled: false }),
    });
    const click = (x: number, y: number) => {
      receiver!(ev('down', x, y));
      receiver!(ev('up', x, y));
    };
    controller.selectTool('fixtures');
    await fixturesModule.load();
    await new Promise((r) => setTimeout(r, 0));
    controller.setFixtureChoice(mechanicalChoice('gas_furnace'));
    click(100, 100);
    controller.setFixtureChoice(utilityChoice('gas'));
    click(105, 95);
    const objects = store.getState().objects;
    expect(objects.get(uid(100))?.type).toBe('hvac');
    const point = objects.get(uid(101));
    expect(point?.type).toBe('utility_point');
    expect((point!.data.attributes as { servesObjectId: string | null }).servesObjectId).toBe(
      uid(100),
    );
    // Moving the furnace 48" (outline then x 137 to 159) lists the gas point left at (105, 95), 32" from it.
    controller.selectTool(null);
    controller.startDrag([uid(100)], { x: 100, y: 100 });
    controller.dragPointer(ev('move', 148, 100));
    controller.dragPointer(ev('up', 148, 100));
    await fixturesModule.load();
    await new Promise((r) => setTimeout(r, 0));
    expect(controller.getUi().utilities).toEqual([
      { fixtureId: uid(100), utilities: [{ pointId: uid(101), kind: 'gas', distance: 32 }] },
    ]);
    controller.dispose?.();
  });
});
