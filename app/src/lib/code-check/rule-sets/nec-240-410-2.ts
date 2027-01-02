// EZD-635 slot · Code rules: NEC Art. 240-410 (2 of 4) (code: NEC; part: Art. 240-410 (2 of 4)). Made empty by EZD-2061; EZD-635
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-240-410-2/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-240-410-2.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
//
// EZD-635 (phase-06 EZD-635; 09c Code check engine, Code rules catalog; R26 R34; vault/build/assumptions/EZD-635.md):
// NEC catalog rules NE3-057 to NE3-107 (vault/spec/code-rules.json): 5 Automatic and 13 Needs data rules, each with its
// test and the numbers of the catalog's check text, and 33 Reminders, each shown once, on the first object its
// applies_to text names. One rule per id, registered for both editions (section_now for the 8th, section_next for the
// 9th). Every rule starts not yet verified (R19; Q-0001). The catalog is never imported at run time (CLAUDE.md rule
// 11): the metadata below is copied from it, and nec-240-410-2.test.ts compares the two.
//
// Built the way EZD-611b built Chapter 3 (whose helpers this file reuses): a value not set is never a pass and is named
// in the words of its field, on the object that holds it. A Needs data rule asks only objects in the new work (and,
// for a value held by a room or wall, that room or wall, once). Box fill is one result per box, NE3-067's (Settled
// row 1): NE3-068 to NE3-072 are its parts and never report on their own. Reminders whose trigger is not in the model
// are registered and never run (../not-checked/nec-240-410-2.ts).
import {
  cabinetFootprints,
  type CodeRule,
  type ModelObject,
  type Point,
  type RuleContext,
  type RuleSet,
  type RuleTrigger,
  type RuleType,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { RULES as GEOMETRY_RULES } from '@ezdraft/geometry/code-check/rules/nec-240-410-2';
import type { CodeEdition } from '../../code-edition/editions';
import {
  NEVER,
  NEVER_TESTED,
  PASS,
  fail,
  ix,
  located,
  missing,
  missingAt,
  once,
  type Outcome,
  type RuleBody,
} from '../fbc-residential-ch3-rules';
import {
  codeNumber,
  codeText,
  codeYesNo,
  isDemo,
  isNew,
  kindOf,
  leftNormal,
  roomTypeOf,
  type ModelIndex,
  type RoomObject,
  type WallObject,
} from '../model-index';
import { defineRuleSetSlot, slotRuleSets } from './slot';

export const NEC_CODE = 'NEC';

const SUMMARY_ROMEX = 'https://expertce.com/learn-articles/navigating-nec-article-334-romex/';
const SUMMARY_ECM_NM = 'https://www.ecmweb.com/national-electrical-code/violations/article/20903931/stumped-by-the-code-requirements-for-installation-of-type-nm-cable';
const SUMMARY_ECM_SWITCHES = 'https://ecmweb.com/national-electrical-code/code-basics/article/21265031/nec-requirements-for-switches';
const SUMMARY_2023_CH3 = 'https://discountpdh.com/wp-content/themes/discountpdh/pdf-course/summary-of-nec-code-changes-2023-chapter-3-and-4.pdf';
const ST_PAUL = 'https://www.stpaul.gov/sites/default/files/2023-06/DSI.Bldg_Electrical_Checklist%20Dwelling%20Unit%20Rough%20In.pdf';
const LEVITON = 'https://captaincode2020.leviton.com/node/247';
const OHIO_2023 = 'https://www.tradesmance.com/ohio-electrical-continuing-education/oh-2023-nec-changes-part-2-course';
const CODE_FORUM = 'https://www.thebuildingcodeforum.com/forum/threads/understanding-nec-article-334-for-nm-nonmetallic-sheathed-cable.36366';

type Meta = { type: RuleType; trigger: RuleTrigger; now: string; next: string; url: string | null };
const m = (type: RuleType, url: string | null, now: string, next: string = now): Meta => ({
  type,
  trigger: 'new_work',
  now,
  next,
  url,
});
const A: RuleType = 'automatic';
const N: RuleType = 'needs_data';
const R: RuleType = 'reminder';

// Copied from the catalog (type, trigger, section_now, section_next, url; an empty url is null). Every rule in the
// range is new-work.
export const NEC_240_410_2_META: Readonly<Record<string, Meta>> = {
  'NE3-057': m(N, SUMMARY_ROMEX, '310.15(C)(1)'),
  'NE3-058': m(A, SUMMARY_ECM_NM, '310.16; 110.14(C)'),
  'NE3-059': m(N, null, '312.2'),
  'NE3-060': m(R, null, '312.3, 312.4'),
  'NE3-061': m(R, null, '312.5(C)'),
  'NE3-062': m(R, SUMMARY_ECM_SWITCHES, '312.8'),
  'NE3-063': m(R, SUMMARY_2023_CH3, '312.10'),
  'NE3-064': m(R, null, '314.3, 314.4'),
  'NE3-065': m(R, SUMMARY_2023_CH3, '314.5'),
  'NE3-066': m(N, null, '314.15'),
  'NE3-067': m(N, ST_PAUL, '314.16(A)'),
  'NE3-068': m(A, null, '314.16(B)'),
  'NE3-069': m(N, null, '314.16(B)(1)'),
  'NE3-070': m(N, null, '314.16(B)(2),(3)'),
  'NE3-071': m(N, null, '314.16(B)(4)'),
  'NE3-072': m(N, SUMMARY_2023_CH3, '314.16(B)(5)'),
  'NE3-073': m(R, ST_PAUL, '314.17(C)', '314.17'),
  'NE3-074': m(N, SUMMARY_ECM_SWITCHES, '314.20'),
  'NE3-075': m(R, SUMMARY_ECM_SWITCHES, '314.21'),
  'NE3-076': m(R, null, '314.22'),
  'NE3-077': m(R, ST_PAUL, '314.23'),
  'NE3-078': m(R, null, '314.24'),
  'NE3-079': m(R, null, '314.25'),
  'NE3-080': m(N, ST_PAUL, '314.27(A)'),
  'NE3-081': m(A, ST_PAUL, '314.27(B)'),
  'NE3-082': m(A, LEVITON, '314.27(C)'),
  'NE3-083': m(R, null, '314.27(D)'),
  'NE3-084': m(R, OHIO_2023, '314.27(E)'),
  'NE3-085': m(R, null, '314.28'),
  'NE3-086': m(N, ST_PAUL, '314.29'),
  'NE3-087': m(R, null, '320.30, 320.40'),
  'NE3-088': m(R, null, '330.30'),
  'NE3-089': m(R, CODE_FORUM, '334.10'),
  'NE3-090': m(N, SUMMARY_ROMEX, '334.12'),
  'NE3-091': m(R, ST_PAUL, '334.15(A),(B)'),
  'NE3-092': m(R, SUMMARY_ROMEX, '334.15(C)'),
  'NE3-093': m(R, SUMMARY_ROMEX, '334.17'),
  'NE3-094': m(N, SUMMARY_ECM_NM, '334.23'),
  'NE3-095': m(R, SUMMARY_ROMEX, '334.24'),
  'NE3-096': m(R, ST_PAUL, '334.30'),
  'NE3-097': m(R, SUMMARY_ROMEX, '334.30(A),(B)'),
  'NE3-098': m(R, null, '334.40(B)'),
  'NE3-099': m(A, SUMMARY_ROMEX, '334.80'),
  'NE3-100': m(R, SUMMARY_ECM_NM, '334.80'),
  'NE3-101': m(R, CODE_FORUM, '334.104, 334.108, 334.112'),
  'NE3-102': m(R, null, '338.10(B)'),
  'NE3-103': m(R, null, '338.24'),
  'NE3-104': m(R, null, '348.20(A), 348.30'),
  'NE3-105': m(R, null, '348.60; 250.118'),
  'NE3-106': m(R, null, '350.30'),
  'NE3-107': m(R, null, '356.30'),
};

// The values a rule names when it cannot check: the inspector's own field words (en catalog office.code_object.field.*
// and office.electrical.circuit.wire_label), so the user finds the field by its name.
export const NEC_240_410_2_NEED = {
  bundled: 'Current-carrying conductors bundled',
  wire: 'Wire',
  location: 'Location',
  boxMaterial: 'Box material',
  boxVolume: 'Box volume',
  boxConductors: 'Conductors in box',
  boxDevices: 'Devices in box',
  boxClamps: 'Box has internal clamps',
  boxGrounds: 'Ground wires in box',
  finishAtDevice: 'Finish at device',
  addedFinish: 'Added finish thickness',
  luminaireWeight: 'Luminaire weight',
  fanRatedBox: 'Fan-rated box',
  roomType: 'Room type',
  abandonedBox: 'Abandoned or relocated box',
  wiringMethod: 'Wiring method',
  masonryWall: 'Masonry wall',
  atticAccess: 'Attic access type',
  // Not a field: the volumes the catalog does not give (assumptions EZD-635 Open rows).
  metalBoxVolume: 'Metal box volume (Table 314.16(A))',
  ampacity: 'Wire ampacity (Table 310.16)',
  boxAllowance: 'Volume allowance per conductor (Table 314.16(B))',
} as const;
const NEED = NEC_240_410_2_NEED;

// Numbers from the catalog's check text.
export const NEC_240_410_2_NUMBERS = {
  // NE3-057: more than three current-carrying conductors: 4-6 = 80 %, 7-9 = 70 %, 10-20 = 50 %.
  bundledFree: 3,
  adjustment: [
    { upTo: 6, percent: 80 },
    { upTo: 9, percent: 70 },
    { upTo: 20, percent: 50 },
  ],
  // NE3-058: copper ampacity at 60 C / 75 C; circuits 100 A or less use the 60 C column.
  ampacity60: { '14': 15, '12': 20, '10': 30, '8': 40, '6': 55, '4': 70, '2': 95 } as Record<string, number>,
  ampacity75: { '14': 20, '12': 25, '10': 35, '8': 50, '6': 65, '4': 85, '2': 115 } as Record<string, number>,
  sixtyColumnMaxAmps: 100,
  // NE3-099: NM ampacity limited to the 60 C column.
  nm60: { '14': 15, '12': 20, '10': 30, '8': 40, '6': 55 } as Record<string, number>,
  // NE3-068: volume allowance per conductor, cubic inches (18 and 16 AWG are not circuit wire sizes here).
  allowance: { '14': 2.0, '12': 2.25, '10': 2.5, '8': 3.0, '6': 5.0 } as Record<string, number>,
  // NE3-071: 2 allowances per device yoke; NE3-070: 1 for internal clamps; NE3-072: up to four grounds 1, each more 1/4.
  perDevice: 2,
  clamps: 1,
  groundsInOne: 4,
  perExtraGround: 0.25,
  // NE3-074: setback in noncombustible finish no more than 1/4 in.; combustible finish flush (0).
  noncombustibleSetback: 0.25,
  // NE3-080: ceiling luminaire boxes support 50 lb.
  ceilingBoxLb: 50,
  // NE3-085: pull boxes for conductors 4 AWG and larger.
  pullBoxWires: ['4', '3', '2', '1', '1/0', '2/0', '3/0', '4/0'],
  // NE3-094: guard strips within 6 ft of a scuttle; within 7 ft of the attic floor otherwise.
  scuttleFt: 6,
  atticFloorFt: 7,
} as const;
const NUM = NEC_240_410_2_NUMBERS;

const lower = (id: string) => id.toLowerCase();
const tol = 1e-9;

type Circuit = Extract<ModelObject, { type: 'circuit' }>;
type Device = Extract<ModelObject, { type: 'device' }>;

// ---------------------------------------------------------------------------------------------------------------
// What the rules read off the model.

// The device kinds that sit in an outlet or device box (fields/helpers.ts BOX).
const BOX_KINDS = [
  'recessed_light',
  'ceiling_fan',
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'receptacle_duplex',
  'receptacle_240v',
  // EZD-2243 (vault/build/assumptions/EZD-2243.md): the dedicated receptacle an appliance creates sits in a wall box
  // and the floor receptacle in a floor box, so the box rules (NE3-064 to 079) read both; the setback at the finish
  // (NE3-074) reads the wall-hosted dedicated one; a floor-hosted receptacle is a floor receptacle (NE3-081).
  'receptacle_dedicated',
  'receptacle_floor',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
];
const RECEPTACLE_KINDS = ['receptacle_duplex', 'receptacle_240v'];
const WALL_DEVICE_KINDS = [...RECEPTACLE_KINDS, 'receptacle_dedicated', 'switch_single', 'switch_3way', 'switch_dimmer'];
// Q-0762: Kitchen, Living (living, family, dining, den) and Bedroom are the habitable rooms of NE3-082.
const FAN_ROOM_TYPES = ['kitchen', 'living', 'bedroom'];

const isDevice = (o: ModelObject): o is Device => o.type === 'device';
const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isBox = (o: ModelObject): o is Device => isDevice(o) && BOX_KINDS.includes(kindOf(o) ?? '');
const isNewBox = (o: ModelObject): o is Device => isBox(o) && isNew(o);
const isNewCircuit = (o: ModelObject): o is Circuit => isCircuit(o) && isNew(o);
const isNewPanel = (o: ModelObject) => o.type === 'panel' && isNew(o);

const wiringMethod = (c: ModelObject) => codeText(c, 'wiring_method');
const isNm = (c: ModelObject) => wiringMethod(c) === 'nm_cable';
const isNewNmCircuit = (o: ModelObject) => isNewCircuit(o) && isNm(o);
const wireOf = (c: Circuit) => c.data.attributes.wire;
const isCopper = (c: Circuit) => (c.data.attributes.material ?? 'copper') === 'copper';

const circuitOf = (d: Device, index: ModelIndex): Circuit | undefined => {
  const id = d.data.attributes.circuit;
  if (id === undefined || id === null) return undefined;
  return index.model.objects.find((o): o is Circuit => isCircuit(o) && lower(o.id) === lower(id));
};
const devicesOn = (c: Circuit, index: ModelIndex): Device[] =>
  index.model.objects.filter(
    (o): o is Device =>
      isDevice(o) && !isDemo(o) && o.data.attributes.circuit != null && lower(o.data.attributes.circuit) === lower(c.id),
  );

// A device sits in a wall when its point lies within the wall's thickness of its centerline (plus 1 in. of reach, as
// R3-016 counts boxes in a wall) along the wall's length, on the same floor.
const WALL_REACH_IN = 1;
// EZD-3013: a device's plan point is worked out from its host (devicePlanPoint); a device with none is in no wall.
const placeOf = (d: Device, index: ModelIndex): Point | null => devicePlanPoint(d, index.model.objects);
function wallsAt(p: Point | null, level: string, index: ModelIndex): WallObject[] {
  const out: WallObject[] = [];
  if (p === null) return out;
  for (const w of index.model.objects) {
    if (w.type !== 'wall' || isDemo(w) || lower(w.data.level) !== lower(level)) continue;
    const n = leftNormal(w);
    if (n === null) continue;
    const { start, end } = w.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    const t = w.data.attributes.thickness;
    const side = w.data.attributes.thicknessSide;
    const leftBy = side === 'right' ? 0 : side === 'left' ? t : t / 2;
    const c = leftBy - t / 2;
    const cs = { x: start.x + n.x * c, y: start.y + n.y * c };
    const along = ((p.x - cs.x) * (end.x - start.x) + (p.y - cs.y) * (end.y - start.y)) / len;
    const across = (p.x - cs.x) * n.x + (p.y - cs.y) * n.y;
    if (along < -tol || along > len + tol || Math.abs(across) > t / 2 + WALL_REACH_IN) continue;
    out.push(w);
  }
  return out;
}
const hasStudLayer = (w: WallObject) => w.data.attributes.layers.some((l) => l.material === 'stud');

const roomOfType = (rooms: readonly RoomObject[]) => rooms.find((r) => roomTypeOf(r) !== null && roomTypeOf(r) !== 'other');

// A device's or panel's location class: its own, else the room it is in; a Porch or lanai room not typed is damp.
function locationOf(o: ModelObject, index: ModelIndex): { value: string | undefined; room: RoomObject | undefined } {
  const own = codeText(o, 'location_class');
  const room = index.roomsOf(o)[0];
  if (own !== undefined) return { value: own, room };
  const typed = room === undefined ? undefined : codeText(room, 'location_class');
  // EZD-670 (Q-0791; assumptions EZD-670 Settled "Porch or lanai location"): with no Location typed, a Porch or lanai
  // room is damp (as the geometry deviceLocation).
  const porch = index.roomsOf(o).some((r) => roomTypeOf(r) === 'porch_lanai');
  return { value: typed ?? (porch ? 'damp' : undefined), room };
}

// Distance from a point to a polygon: 0 inside it.
function pointInPolygon(p: Point, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Point;
    const b = ring[j] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const s = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + s * dx), p.y - (a.y + s * dy));
}
function distanceToPolygon(p: Point, ring: readonly Point[]): number {
  if (pointInPolygon(p, ring)) return 0;
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, distanceToSegment(p, ring[i] as Point, ring[(i + 1) % ring.length] as Point));
  return d;
}

// NE3-086 (Settled row 3): a New cabinet box or countertop now covers a device's point: the point lies in its plan
// outline, or within the wall's reach behind it (a cabinet's back edge sits at the wall face, the box in the wall).
const COVER_REACH_IN = 6;
function coveredByNewWork(p: Point | null, level: string, index: ModelIndex): boolean {
  if (p === null) return false;
  const objects = index.model.objects;
  for (const o of objects) {
    if (o.type !== 'countertop_piece' || !isNew(o) || lower(o.data.level) !== lower(level)) continue;
    if (distanceToPolygon(p, o.data.geometry.outline) <= COVER_REACH_IN) return true;
  }
  const newIds = new Set(objects.filter((o) => o.type === 'cabinet_box' && isNew(o)).map((o) => lower(o.id)));
  if (newIds.size === 0) return false;
  for (const f of cabinetFootprints(objects, level)) {
    if (newIds.has(lower(f.id)) && distanceToPolygon(p, f.outline) <= COVER_REACH_IN) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Automatic and Needs data tests.

// NE3-057: a new circuit's current-carrying conductors bundled or in one raceway; more than three need adjusting.
function bundling(o: ModelObject): Outcome {
  const count = codeNumber(o, 'bundled_conductors');
  if (count === undefined) return missing(NEED.bundled);
  if (count <= NUM.bundledFree) return PASS;
  const step = NUM.adjustment.find((s) => count <= s.upTo);
  return step === undefined ? fail({ conductors: count }) : fail({ conductors: count, percent: step.percent });
}

// NE3-058: wire size against the breaker, 60 C column for circuits 100 A or less, 75 C above. NM circuits are NE3-099's.
function ampacity(o: ModelObject): Outcome {
  const c = o as Circuit;
  const wire = wireOf(c);
  if (wire === undefined) return missing(NEED.wire);
  const breaker = c.data.attributes.breaker;
  const table = breaker <= NUM.sixtyColumnMaxAmps ? NUM.ampacity60 : NUM.ampacity75;
  const amps = isCopper(c) ? table[wire] : undefined;
  if (amps === undefined) return missing(NEED.ampacity);
  return breaker <= amps ? PASS : fail({ wire, breaker, ampacity: amps });
}

// NE3-099: an NM circuit's breaker against the 60 C column.
function nmAmpacity(o: ModelObject): Outcome {
  const c = o as Circuit;
  const wire = wireOf(c);
  if (wire === undefined) return missing(NEED.wire);
  const amps = isCopper(c) ? NUM.nm60[wire] : undefined;
  if (amps === undefined) return missing(NEED.ampacity);
  const breaker = c.data.attributes.breaker;
  return breaker <= amps ? PASS : fail({ wire, breaker, ampacity: amps });
}

// NE3-059 and NE3-066: a new panel or box in a damp or wet location must be listed and set for it. The location is the
// object's own, else its room's (asked on the room, once, when the object is in a room).
const dampOrWet = (o: ModelObject, ctx: RuleContext): Outcome => {
  const { value, room } = locationOf(o, ix(ctx));
  if (value === undefined) return missingAt(NEED.location, room);
  return value === 'dry' ? PASS : fail({ location: value });
};

// NE3-067 to NE3-072 (Settled row 1): box volume against the 314.16(B) fill, one result per box.
function boxFill(o: ModelObject, ctx: RuleContext): Outcome {
  const d = o as Device;
  const material = codeText(d, 'box_material');
  if (material === undefined) return missing(NEED.boxMaterial);
  if (material === 'metal') return missing(NEED.metalBoxVolume);
  const volume = codeNumber(d, 'box_volume');
  if (volume === undefined) return missing(NEED.boxVolume);
  const conductors = codeNumber(d, 'box_conductors');
  if (conductors === undefined) return missing(NEED.boxConductors);
  const clamps = codeYesNo(d, 'box_clamps');
  if (clamps === undefined) return missing(NEED.boxClamps);
  const devices = codeNumber(d, 'box_devices');
  if (devices === undefined) return missing(NEED.boxDevices);
  const grounds = codeNumber(d, 'box_grounds');
  if (grounds === undefined) return missing(NEED.boxGrounds);
  const circuit = circuitOf(d, ix(ctx));
  const wire = circuit === undefined ? undefined : wireOf(circuit);
  if (wire === undefined) return missingAt(NEED.wire, circuit);
  const each = NUM.allowance[wire];
  if (each === undefined) return missing(NEED.boxAllowance);
  const groundAllowances = grounds <= 0 ? 0 : 1 + NUM.perExtraGround * Math.max(0, grounds - NUM.groundsInOne);
  const allowances = conductors + (clamps ? NUM.clamps : 0) + NUM.perDevice * devices + groundAllowances;
  const fill = Math.round(allowances * each * 10000) / 10000;
  return volume + tol >= fill ? PASS : fail({ volume, fill });
}

// NE3-074: a box set back in the finish: no more than 1/4 in. in noncombustible finish, flush in combustible finish.
// The setback is the finish added over the box.
function boxSetback(o: ModelObject): Outcome {
  const finish = codeText(o, 'finish_at_device');
  if (finish === undefined) return missing(NEED.finishAtDevice);
  const added = codeNumber(o, 'added_finish_thickness');
  if (added === undefined) return missing(NEED.addedFinish);
  const allowed = finish === 'combustible' ? 0 : NUM.noncombustibleSetback;
  return added <= allowed + tol ? PASS : fail({ measured: added, required: allowed });
}

// NE3-080: a ceiling luminaire over 50 lb needs support independent of the box (or a box listed for its weight).
function luminaireWeight(o: ModelObject): Outcome {
  const lb = codeNumber(o, 'luminaire_weight');
  if (lb === undefined) return missing(NEED.luminaireWeight);
  return lb <= NUM.ceilingBoxLb ? PASS : fail({ weight: lb, limit: NUM.ceilingBoxLb });
}

// NE3-081 (Settled row 2): a receptacle whose point lies on no wall line is a floor receptacle: listed floor box.
// EZD-2243: and the floor receptacle type (EZD-3009), wherever its point is.
const isFloorReceptacle = (o: ModelObject, ctx: RuleContext) =>
  (isDevice(o) && kindOf(o) === 'receptacle_floor') ||
  (isDevice(o) &&
  RECEPTACLE_KINDS.includes(kindOf(o) ?? '') &&
  // EZD-3013: a wall or run-side host is never a floor box.
  o.data.geometry.host?.kind !== 'wall' &&
  o.data.geometry.host?.kind !== 'run_side' &&
  wallsAt(placeOf(o, ix(ctx)), o.data.level, ix(ctx)).length === 0);

// NE3-082 (Settled row 2): a new ceiling light in a Kitchen, Living or Bedroom room needs a fan-rated box. The room
// with no type is asked for its type.
function fanRatedApplies(o: ModelObject): boolean {
  return isDevice(o) && kindOf(o) === 'recessed_light' && isNew(o);
}
function fanRated(o: ModelObject, ctx: RuleContext): Outcome {
  const rooms = ix(ctx).roomsOf(o);
  if (rooms.length === 0) return PASS;
  const typed = roomOfType(rooms);
  if (typed === undefined) return missingAt(NEED.roomType, rooms[0]);
  if (!FAN_ROOM_TYPES.includes(roomTypeOf(typed) ?? '')) return PASS;
  // NE4-029's field when it is set on the light, else the light's own (fields/nec-240-410-2.ts).
  const rated = codeYesNo(o, 'fan_rated_box') ?? codeYesNo(o, 'light_fan_rated_box');
  if (rated === undefined) return missing(NEED.fanRatedBox);
  return rated ? PASS : fail();
}

// NE3-086 (Settled row 3): a Demo device asks whether its box was removed or left accessible with a blank cover. The
// engine gives a demolished object no result, so the answer is listed on the room the device was in, once.
const demoBoxesIn = (room: RoomObject, index: ModelIndex): Device[] =>
  index.model.objects.filter(
    (o): o is Device => isBox(o) && isDemo(o) && index.roomsOf(o).some((r) => lower(r.id) === lower(room.id)),
  );
function abandonedApplies(o: ModelObject, ctx: RuleContext): boolean {
  return o.type === 'room' && demoBoxesIn(o, ix(ctx)).length > 0;
}
function abandoned(o: ModelObject, ctx: RuleContext): Outcome {
  const index = ix(ctx);
  const boxes = demoBoxesIn(o as RoomObject, index);
  let buried = 0;
  for (const d of boxes) {
    const answer = codeText(d, 'abandoned_box');
    if (answer === undefined) return missing(NEED.abandonedBox);
    if (answer === 'blank_cover' && coveredByNewWork(placeOf(d, index), d.data.level, index)) buried += 1;
  }
  return buried === 0 ? PASS : fail({ boxes: buried });
}

// NE3-090: NM cable is not run in a damp or wet location nor embedded in masonry. A new NM circuit's devices: one in a
// damp or wet location (its own or its room's), or in a masonry wall with no framed (furred) cavity, warns. A wall the
// devices sit in that is not marked masonry or not is asked, once.
function nmProhibited(o: ModelObject, ctx: RuleContext): Outcome {
  const method = wiringMethod(o);
  if (method === undefined) return missing(NEED.wiringMethod);
  if (method !== 'nm_cable') return PASS;
  const index = ix(ctx);
  for (const d of devicesOn(o as Circuit, index)) {
    const { value } = locationOf(d, index);
    if (value === 'damp' || value === 'wet') return fail({ location: value });
  }
  for (const d of devicesOn(o as Circuit, index)) {
    for (const w of wallsAt(placeOf(d, index), d.data.level, index)) {
      if (hasStudLayer(w)) continue;
      const masonry = codeYesNo(w, 'masonry_wall');
      if (masonry === undefined) return missingAt(NEED.masonryWall, w);
      if (masonry) return fail({ masonry: true });
    }
  }
  return PASS;
}

// NE3-094: with new NM wiring, an attic hatch's access decides where guard strips go: within 6 ft of a scuttle, or
// across the tops of the framing within 7 ft of the attic floor where there is a permanent stair or ladder.
const hasNewNm = (ctx: RuleContext) => ctx.model.objects.some(isNewNmCircuit);
function atticGuards(o: ModelObject): Outcome {
  const access = codeText(o, 'attic_access_type');
  if (access === undefined) return missing(NEED.atticAccess);
  return access === 'scuttle' ? fail({ access, guard_ft: NUM.scuttleFt }) : fail({ access, guard_ft: NUM.atticFloorFt });
}

// ---------------------------------------------------------------------------------------------------------------
// The rules.

const isNewWallDevice = (o: ModelObject) => isDevice(o) && isNew(o) && WALL_DEVICE_KINDS.includes(kindOf(o) ?? '');
const hasFinishValues = (o: ModelObject) =>
  isDevice(o) && WALL_DEVICE_KINDS.includes(kindOf(o) ?? '') &&
  (codeText(o, 'finish_at_device') !== undefined || codeNumber(o, 'added_finish_thickness') !== undefined);

const BODIES: Readonly<Record<string, RuleBody>> = {
  'NE3-057': { appliesTo: ['circuit'], when: isNewCircuit, test: bundling },
  'NE3-058': { appliesTo: ['circuit'], when: (o) => isCircuit(o) && !isNm(o), test: ampacity },
  'NE3-059': located('NE3-059', ['panel', 'room'], isNewPanel, dampOrWet),
  'NE3-060': once('NE3-060', ['panel'], isNewPanel),
  'NE3-061': once('NE3-061', ['panel', 'circuit'], (o) => isNewPanel(o) || isNewCircuit(o)),
  'NE3-062': once('NE3-062', ['panel'], isNewPanel),
  'NE3-063': once('NE3-063', ['panel'], isNewPanel),
  'NE3-064': once('NE3-064', ['device'], isNewBox),
  'NE3-065': once('NE3-065', ['device'], isNewBox),
  'NE3-066': located('NE3-066', ['device', 'room'], isNewBox, dampOrWet),
  'NE3-067': located('NE3-067', ['device', 'circuit'], isNewBox, boxFill),
  // Parts of NE3-067's fill (Settled row 1): never report on their own.
  'NE3-068': NEVER_TESTED,
  'NE3-069': NEVER_TESTED,
  'NE3-070': NEVER_TESTED,
  'NE3-071': NEVER_TESTED,
  'NE3-072': NEVER_TESTED,
  'NE3-073': once('NE3-073', ['device'], (o) => isNewBox(o) && codeText(o, 'box_material') !== 'metal'),
  'NE3-074': { appliesTo: ['device'], when: (o) => isNewWallDevice(o) || hasFinishValues(o), test: boxSetback },
  'NE3-075': once('NE3-075', ['device'], isNewBox),
  'NE3-076': NEVER,
  'NE3-077': once('NE3-077', ['device'], isNewBox),
  'NE3-078': once('NE3-078', ['device'], isNewBox),
  'NE3-079': once('NE3-079', ['device'], isNewBox),
  'NE3-080': { appliesTo: ['device'], when: (o) => isDevice(o) && kindOf(o) === 'recessed_light' && isNew(o), test: luminaireWeight },
  'NE3-081': { appliesTo: ['device'], when: isFloorReceptacle, test: () => fail() },
  'NE3-082': located('NE3-082', ['device', 'room'], fanRatedApplies, fanRated),
  'NE3-083': NEVER,
  'NE3-084': NEVER,
  'NE3-085': once(
    'NE3-085',
    ['circuit'],
    (o) => isNewCircuit(o) && (NUM.pullBoxWires as readonly string[]).includes(wireOf(o) ?? ''),
  ),
  'NE3-086': located('NE3-086', ['room'], abandonedApplies, abandoned),
  'NE3-087': NEVER,
  'NE3-088': once('NE3-088', ['circuit'], (o) => isNewCircuit(o) && wiringMethod(o) === 'mc_cable'),
  'NE3-089': once('NE3-089', ['circuit'], isNewNmCircuit),
  'NE3-090': located('NE3-090', ['circuit', 'wall'], isNewCircuit, nmProhibited),
  'NE3-091': once(
    'NE3-091',
    ['device'],
    (o, index) => isNewBox(o) && index.roomsOf(o).some((r) => roomTypeOf(r) === 'garage'),
  ),
  'NE3-092': NEVER,
  'NE3-093': once('NE3-093', ['circuit'], isNewNmCircuit),
  'NE3-094': { appliesTo: ['access'], when: (o, ctx) => kindOf(o) === 'attic_hatch' && hasNewNm(ctx), test: atticGuards },
  'NE3-095': once('NE3-095', ['circuit'], isNewNmCircuit),
  'NE3-096': once('NE3-096', ['circuit'], isNewNmCircuit),
  'NE3-097': once('NE3-097', ['circuit'], isNewNmCircuit),
  'NE3-098': NEVER,
  'NE3-099': { appliesTo: ['circuit'], when: (o) => isCircuit(o) && isNm(o), test: nmAmpacity },
  'NE3-100': once(
    'NE3-100',
    ['circuit'],
    (o, index) => isNewNmCircuit(o) && index.model.objects.filter(isNewNmCircuit).length >= 2,
  ),
  'NE3-101': once('NE3-101', ['circuit'], isNewNmCircuit),
  'NE3-102': once('NE3-102', ['panel'], (o) => isNewPanel(o) && o.type === 'panel' && o.data.attributes.parentPanel !== null),
  'NE3-103': once('NE3-103', ['panel'], (o) => isNewPanel(o) && o.type === 'panel' && o.data.attributes.parentPanel !== null),
  'NE3-104': NEVER,
  'NE3-105': NEVER,
  'NE3-106': once(
    'NE3-106',
    ['hvac', 'fixture'],
    (o) =>
      isNew(o) && ((o.type === 'hvac' && kindOf(o) === 'condenser') || (o.type === 'fixture' && kindOf(o) === 'water_heater')),
  ),
  'NE3-107': NEVER,
};

export const NEC_240_410_2_RULES: readonly CodeRule[] = Object.entries(NEC_240_410_2_META).map(([id, meta]) => ({
  id,
  code: NEC_CODE,
  type: meta.type,
  trigger: meta.trigger,
  sections: { fbc8_nec2020: meta.now, fbc9_nec2023: meta.next },
  url: meta.url,
  ...(BODIES[id] as RuleBody),
}));

export const slot = defineRuleSetSlot({
  ticket: 'EZD-635',
  code: 'NEC',
  part: 'Art. 240-410 (2 of 4)',
  ruleSets: (editions: readonly CodeEdition[]): RuleSet[] =>
    slotRuleSets(editions, [...GEOMETRY_RULES, ...NEC_240_410_2_RULES]),
});
