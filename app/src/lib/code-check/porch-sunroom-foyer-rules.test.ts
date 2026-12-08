// EZD-670 (Q-0791; phase-58 EZD-670; vault/build/assumptions/EZD-670.md Settled "R3-006, EB-034 and R3-047" and
// "Wording for Josh to confirm"): the FBC rules that read Porch or lanai and Sunroom rooms, and the Rooms tab's room
// types and Sunroom category. Expected values come from the catalog's check text (vault/spec/code-rules.json): R3-047
// "a roofed porch whose longer side is at least 65 percent open", "a sunroom ... with more than 40 percent of its walls
// open" (8th Edition; the 9th allows it, EZD-611c). Room A is (0,0)-(120,120) with walls 1-4 (wall 1 along y = 0, its
// thickness below, y < 0); the porch or sunroom lies below wall 1, its top edge on the wall's outside face.
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  createRuleRegistry,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { codeFieldsFor } from '../../editor/inspector/CodeSection';
import { sunroomCategoryChange } from '../../editor/layers/RoomFields';
import { roomAttributeChange } from '../../editor/layers/rooms';
import type { Objects } from '../../editor/model/patches';
import { CODE_RULE_SETS, appRuleRegistry } from './registry';
import { fbcResidentialCh3bRuleSets } from './fbc-residential-ch3b-rules';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
type Values = Record<string, unknown>;

const rect = (w: number, d: number, x = 0, y = 0): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const ROOM_A = uid(100);
const ROOM_P = uid(101);
const W1 = uid(1);
const WIN = uid(200);

const walls = (status = 'existing') =>
  chain(1, rect(120, 120), 'right').map((w) => ({ ...w, data: { ...w.data, status } }) as ModelObject);
const T = (walls()[0] as Extract<ModelObject, { type: 'wall' }>).data.attributes.thickness;

function room(id: string, ring: Point[], roomType: string, status = 'existing', extra: Values = {}): ModelObject {
  const r = roomObj(id, ring, 'Room');
  return { ...r, data: { ...r.data, status, attributes: { ...r.data.attributes, roomType, ...extra } } } as ModelObject;
}
const bedroom = () => room(ROOM_A, rect(120, 120), 'bedroom');
const outside = (type: string, extra: Values = {}) => room(ROOM_P, rect(120, 96, 0, -T - 96), type, 'existing', extra);

function windowA(o: { status?: string; code?: Values } = {}): ModelObject {
  return {
    id: WIN,
    type: 'opening',
    data: {
      geometry: { center: { x: 60, y: -2 }, hostWallId: W1, axis: null },
      status: o.status ?? 'new',
      level: F1,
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
      ...(o.code ? { code: o.code } : {}),
    },
  } as unknown as ModelObject;
}

const all = appRuleRegistry(CODE_RULE_SETS);
const ch3b = createRuleRegistry(fbcResidentialCh3bRuleSets(CODE_EDITIONS));
function run(objects: ModelObject[], edition = FBC9, registry = all, project: Values = {}): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (rs: CheckResult[], id: string) => rs.filter((r) => r.ruleId === id);

describe('EZD-670 R3-006 and EB-034: a Porch or lanai or Sunroom room enclosed with a New wall or opening', () => {
  for (const type of ['porch_lanai', 'sunroom']) {
    it(`${type}: a New window into it brings both Reminders on the room; an Existing one does not`, () => {
      const enclosed = run([...walls(), bedroom(), outside(type), windowA()]);
      for (const id of ['R3-006', 'EB-034'])
        expect(of(enclosed, id), id).toEqual([expect.objectContaining({ status: 'reminder', objectId: ROOM_P })]);
      const asIs = run([...walls(), bedroom(), outside(type), windowA({ status: 'existing' })]);
      for (const id of ['R3-006', 'EB-034']) expect(of(asIs, id), id).toEqual([]);
    });
  }

  it('a New wall along a Sunroom brings them; a New wall along a Bedroom alone does not', () => {
    expect(of(run([...walls('new'), outside('sunroom')]), 'R3-006')).toEqual([
      expect.objectContaining({ objectId: ROOM_P }),
    ]);
    expect(of(run([...walls('new'), bedroom()]), 'R3-006')).toEqual([]);
    expect(of(run([...walls('new'), bedroom()]), 'EB-034')).toEqual([]);
  });
});

describe('EZD-670 R3-047: what a window faces is read from a Porch or lanai or Sunroom room along its wall', () => {
  const model = (type: string, code?: Values) => [...walls(), bedroom(), outside(type), windowA(code ? { code } : {})];

  it('a window onto a Porch or lanai room is a roofed porch: 65 percent open passes, 64 fails, not given asks', () => {
    expect(of(run(model('porch_lanai', { porch_open_percent: 65 }), FBC9, ch3b), 'R3-047')).toEqual([]);
    expect(of(run(model('porch_lanai', { porch_open_percent: 64 }), FBC9, ch3b), 'R3-047')).toEqual([
      expect.objectContaining({ status: 'fail', objectId: WIN }),
    ]);
    expect(of(run(model('porch_lanai'), FBC9, ch3b), 'R3-047')[0]?.status).toBe('cannot_check');
  });

  it('a window onto a Sunroom room: the 9th Edition allows it; the 8th needs more than 40 percent open', () => {
    expect(of(run(model('sunroom'), FBC9, ch3b), 'R3-047')).toEqual([]);
    expect(of(run(model('sunroom', { porch_open_percent: 41 }), FBC8, ch3b), 'R3-047')).toEqual([]);
    expect(of(run(model('sunroom', { porch_open_percent: 40 }), FBC8, ch3b), 'R3-047')[0]?.status).toBe('fail');
  });

  it('the typed Window faces still decides where no such room is drawn', () => {
    const objects = [...walls(), bedroom(), windowA({ code: { window_faces: 'enclosed_porch' } })];
    expect(of(run(objects, FBC9, ch3b), 'R3-047')[0]?.status).toBe('fail');
  });
});

describe('EZD-670 Rooms tab: the three room types and the Sunroom category save on the room', () => {
  const objectsOf = (o: ModelObject): Objects =>
    new Map([[o.id, { type: o.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: o.data as unknown as Record<string, unknown> }]]);

  it('Porch or lanai, Sunroom and Foyer are each set as the room type', () => {
    for (const type of ['porch_lanai', 'sunroom', 'foyer']) {
      const change = roomAttributeChange(objectsOf(bedroom()), ROOM_A, 'roomType', type);
      expect((change?.value?.data as { attributes: { roomType: string } }).attributes.roomType, type).toBe(type);
    }
  });

  it('the Sunroom category is the room’s own value (I to V), cleared with Not set; anything else is refused', () => {
    const sun = objectsOf(outside('sunroom'));
    const set = sunroomCategoryChange(sun, ROOM_P, 'ii');
    expect((set?.value?.data as { attributes: Values }).attributes.sunroomCategory).toBe('ii');
    expect(sunroomCategoryChange(sun, ROOM_P, 'vi')).toBeNull();
    const withCat = objectsOf(outside('sunroom', { sunroomCategory: 'ii' }));
    expect(sunroomCategoryChange(withCat, ROOM_P, 'ii')).toBeNull();
    expect((sunroomCategoryChange(withCat, ROOM_P, null)?.value?.data as { attributes: Values }).attributes.sunroomCategory).toBeNull();
  });

  it('no room shows Sunroom category among its typed Code values (the Rooms tab shows it on a Sunroom only)', () => {
    for (const type of ['sunroom', 'living', 'porch_lanai']) {
      const keys = codeFieldsFor(objectsOf(outside(type)), ROOM_P).map((f) => f.key);
      expect(keys, type).not.toContain('sunroom_category');
    }
  });
});

// NE3-059 and NE3-066 (catalog: a panel or box in a damp or wet location): room A alone, typed Porch or lanai or Living.
describe('EZD-670 NE3-059 and NE3-066: a New panel or box in a Porch or lanai room is in a damp location', () => {
  const PANEL = uid(400);
  const BOX = uid(600);
  const panel = (): ModelObject =>
    ({
      id: PANEL,
      type: 'panel',
      data: {
        geometry: { point: { x: 60, y: 2 } },
        status: 'new',
        level: F1,
        attributes: { name: 'Panel', parentPanel: null, serviceSize: null, mainBreaker: null, spaces: null },
      },
    }) as unknown as ModelObject;
  const box = (): ModelObject =>
    ({
      id: BOX,
      type: 'device',
      data: { geometry: { point: { x: 60, y: 60 } }, status: 'new', level: F1, attributes: { kind: 'receptacle_duplex', circuit: null } },
    }) as unknown as ModelObject;
  const model = (type: string, extra: Values = {}) => [
    ...walls(),
    room(ROOM_A, rect(120, 120), type),
    panel(),
    box(),
  ].map((o) => (o.id === ROOM_A && Object.keys(extra).length > 0 ? ({ ...o, data: { ...o.data, code: extra } } as ModelObject) : o));

  it('with no Location typed both warn with location damp', () => {
    const rs = run(model('porch_lanai'));
    expect(of(rs, 'NE3-059')).toEqual([expect.objectContaining({ status: 'fail', objectId: PANEL, values: { location: 'damp' } })]);
    expect(of(rs, 'NE3-066')).toEqual([expect.objectContaining({ status: 'fail', objectId: BOX, values: { location: 'damp' } })]);
  });

  it('a Location typed on the porch still wins; in a Living room the Location is still asked', () => {
    const dry = run(model('porch_lanai', { location_class: 'dry' }));
    expect(of(dry, 'NE3-059')).toEqual([]);
    expect(of(dry, 'NE3-066')).toEqual([]);
    const living = run(model('living'));
    expect(of(living, 'NE3-059')[0]).toMatchObject({ status: 'cannot_check', need: 'Location' });
    expect(of(living, 'NE3-066')[0]).toMatchObject({ status: 'cannot_check', need: 'Location' });
  });
});
