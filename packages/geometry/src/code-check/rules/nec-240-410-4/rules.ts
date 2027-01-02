// EZD-637 (phase-06 EZD-637 "Catalog rules NE3-154 to NE3-198 ... 9 Automatic and 10 Needs data rules, each a check
// function registered for its code and edition with the test and numbers in the catalog's check text; 26 Reminder
// rules, each with the trigger that makes it appear"; 09c Code check engine, Code rules catalog; R26 R34;
// AC-EZD-637-1..4; vault/build/assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; vault/build/assumptions/
// EZD-637.md): NEC Art. 240-410 rules NE3-154 to NE3-198: tamper-resistant receptacles, panelboards and luminaires.
// Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, the link from its url column. The catalog itself is never imported at run time
// (CLAUDE.md rule 11): ./nec-240-410-4.test.ts compares this table with it. NE3-160 and NE3-197 are new in 2023, so
// they are registered for the 9th Edition only (EZD-630 row "Edition sentinels").
//
// Reminder triggers (EZD-630 row "Reminder triggers for NEC"; once = on the first New object in model order; a panel
// in the work = a New panel or one with a New circuit on it):
//   NE3-154: once, a New receptacle in a damp or wet location.   NE3-155: once, a New receptacle.
//   NE3-157, 159, 165, 166: each panel in the work.             NE3-158: each subpanel in the work.
//   NE3-160 (9th): each panel on the Like-for-like panel replacement case (a new interior in the old enclosure).
//   NE3-163: each panel in the work placed on a wall facing outdoors.
//   NE3-168: each New panel, and each panel on the Like-for-like or Service upgrade case.
//   NE3-169, 174, 179, 182, 183: once, a New light.
//   NE3-184: each New light typed Pendant or Cord-connected.     NE3-186: once, a New light in a damp or wet location.
//   NE3-187, 191, 192: once, a New light not typed Surface (the light kind is a recessed light).
//   NE3-195: each New light typed Track.
//   NE3-198: each panel with a New load in its load calculation, a New panel, or the Service upgrade case.
// Not checked (registered, never run, listed in the closing line; app/src/lib/code-check/not-checked/
// nec-240-410-4.ts): NE3-173 (roof decking is not drawn, as NE3-043), NE3-185 (end-to-end under-cabinet and strip
// lights are not drawn), NE3-193 (track rating and load: needs-fields.ts maps it to not drawn), NE3-196 (decorative
// lighting strings are not drawn) and NE3-197 (9th; a reused or salvaged light is not marked in the model).
import { deviceMountHeight } from '../../../electrical/device-place';
import { fixtureOutline } from '../../../fixtures/fixtures';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, ObjectType, Point } from '../../../schema';
import { ceilingHeightAt } from '../../../scene3d/ceiling-mesh';
import type { CodeRule, RuleContext, RuleOutcome, RuleSet, RuleType } from '../../engine';
import { panelFrame, roomCeilingSurface, type Panel } from '../nec-100-230-1/panel';
import { isMainPanel, isSubpanel, panelInWork } from '../nec-100-230-4/rules';
import { upperBoxFootprintsOver } from '../fbc-mechanical-2/geometry';
import {
  circuitOf,
  codeValue,
  deviceLocation,
  devicePoint,
  deviceRooms,
  distanceToEdge,
  isDeviceOf,
  isNew,
  isReceptacle,
  live,
  nearest,
  numberOf,
  roomFixtures,
  sameId,
  sameLevel,
  strictlyInside,
  textOf,
  tol,
  tubShowerOutlines,
  yesNo,
  type Circuit,
  type Device,
  type Room,
  untypedIs15or20,
} from '../nec-240-410-3/nec';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text of each rule).

export const NEC_240_410_4_NUMBERS = {
  // NE3-156: receptacles more than 5-1/2 ft above the floor are not held to tamper-resistant.
  trExemptAbove: 66,
  // NE3-171, NE3-194: the zone reaches 3 ft horizontally from the tub rim or shower threshold.
  tubZone: 36,
  // NE3-177: 12 in. for surface enclosed incandescent or LED; 6 in. for surface fluorescent and for recessed.
  closetSurfaceClear: 12,
  closetOtherClear: 6,
  // NE3-178: the storage space reaches 24 in. from the walls up to 6 ft, then 12 in. up to the ceiling.
  storageLowDepth: 24,
  storageLowTop: 72,
  storageHighDepth: 12,
  // NE3-180: over 6 lb may not hang from a lampholder screw shell.
  screwShellMaxLb: 6,
  // NE3-194: not less than 5 ft above the finished floor.
  trackMinHeight: 60,
} as const;
const N = NEC_240_410_4_NUMBERS;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.code_project.field.attic_present, office.electrical.existing.*, office.device.blade_span).
export const NEC_240_410_4_NEED = {
  bus_rating: 'Bus rating',
  fed_from_circuit: 'Fed from circuit',
  main_breaker: 'Main breaker',
  spaces: 'Spaces',
  back_fed: 'Back-fed main or source breaker',
  panel_role: 'Panel role',
  luminaire_type: 'Luminaire type',
  mounting: 'Mounting',
  lamp_type: 'Lamp type',
  luminaire_rating: 'Luminaire rating',
  luminaire_weight: 'Luminaire weight',
  ic_rated: 'IC-rated',
  attic_present: 'Attic at least 30 in. high over 30 sq ft',
  blade_span: 'Blade span',
  ceiling_height: 'Ceiling height',
} as const;
type NeedKey = keyof typeof NEC_240_410_4_NEED;
const missing = (key: NeedKey): RuleOutcome => ({ status: 'missing', need: NEC_240_410_4_NEED[key] });
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const round = (n: number) => Math.round(n * 10000) / 10000;

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = { type: RuleType; now: string; next: string; url: string | null };
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const ECM_RECEPTACLES =
  'https://www.ecmweb.com/national-electrical-code/code-basics/article/55379610/nec-requirements-for-receptacles';
const NECA_2023 =
  'https://www.electricalassociation.com/common/Uploaded%20files/PowerPoints/2023%20NEC%20UPDATE%20PART%203%20PowerPoint.pdf';
const ST_PAUL =
  'https://www.stpaul.gov/sites/default/files/2023-06/DSI.Bldg_Electrical_Checklist%20Dwelling%20Unit%20Rough%20In.pdf';
const EXAM_410 = 'https://open-exam-prep.com/study-guides/mn-electrician/ch14-general-equipment/luminaires-lighting-systems';
const IAEI_18 = 'https://iaeimagazine.org/standards/significant-changes-to-the-2023-nec-by-cmp-18/';
const m = (type: RuleType, now: string, next: string, url: string | null): Meta => ({ type, now, next, url });

export const NEC_240_410_4_META: Readonly<Record<string, Meta>> = {
  'NE3-154': m(R, '406.9(E)', '406.9(E)', null),
  'NE3-155': m(R, '406.11', '406.11', ECM_RECEPTACLES),
  'NE3-156': m(A, '406.12', '406.12', ECM_RECEPTACLES),
  'NE3-157': m(R, '408.4(A)', '408.4(A)', NECA_2023),
  'NE3-158': m(R, '408.4(B)', '408.4(B)', NECA_2023),
  'NE3-159': m(R, '408.7', '408.7', ST_PAUL),
  'NE3-160': m(R, '408.9', '408.9', NECA_2023),
  'NE3-161': m(A, '408.36', '408.36', null),
  'NE3-162': m(D, '408.36(D)', '408.36(D)', null),
  'NE3-163': m(R, '408.37', '408.37', null),
  'NE3-164': m(D, '408.40', '408.40', null),
  'NE3-165': m(R, '408.41', '408.41', null),
  'NE3-166': m(R, '408.43', '408.43', NECA_2023),
  'NE3-167': m(A, '408.54', '408.54', null),
  'NE3-168': m(R, '408.8', '408.2', NECA_2023),
  'NE3-169': m(R, '410.6', '410.6', ST_PAUL),
  'NE3-170': m(D, '410.10(A)', '410.10(A)', EXAM_410),
  'NE3-171': m(A, '410.10(D)', '410.10(D)(1)', NECA_2023),
  'NE3-172': m(D, '410.10(D)', '410.10(D)(2)', EXAM_410),
  'NE3-173': m(R, '410.10(F)', '410.10(F)', IAEI_18),
  'NE3-174': m(R, '410.11', '410.11', null),
  'NE3-175': m(D, '410.16(A)', '410.16(A)', EXAM_410),
  'NE3-176': m(A, '410.16(B)', '410.16(B)', EXAM_410),
  'NE3-177': m(A, '410.16(C)', '410.16(C)', NECA_2023),
  'NE3-178': m(A, '410.2', 'Art. 100 (Clothes Closet Storage Space)', EXAM_410),
  'NE3-179': m(R, '410.20-410.24', '410.20-410.24', null),
  'NE3-180': m(D, '410.30(A), 410.36(A)', '410.30(A), 410.36(A)', EXAM_410),
  'NE3-181': m(D, '410.36(B)', '410.36(B)', EXAM_410),
  'NE3-182': m(R, '410.42, 410.44, 410.46', '410.42, 410.44, 410.46', null),
  'NE3-183': m(R, '410.50, 410.90', '410.50, 410.90', null),
  'NE3-184': m(R, '410.62', '410.62', EXAM_410),
  'NE3-185': m(R, '410.64, 410.68', '410.64, 410.68', EXAM_410),
  'NE3-186': m(R, '410.96', '410.96', null),
  'NE3-187': m(R, '410.115(A),(C)', '410.115(A),(C)', null),
  'NE3-188': m(D, '410.116(A)(1)', '410.116(A)(1)', EXAM_410),
  'NE3-189': m(D, '410.116(A)(2)', '410.116(A)(2)', null),
  'NE3-190': m(A, '410.116(B)', '410.116(B)', ST_PAUL),
  'NE3-191': m(R, '410.117', '410.117', EXAM_410),
  'NE3-192': m(R, '410.118', '410.118', null),
  'NE3-193': m(D, '410.151(A),(B)', '410.151(A),(B)', EXAM_410),
  'NE3-194': m(A, '410.151(C)', '410.151(C)', EXAM_410),
  'NE3-195': m(R, '410.154', '410.154', EXAM_410),
  'NE3-196': m(R, '410.160', '410.160', null),
  'NE3-197': m(R, '410.2', '410.2', NECA_2023),
  'NE3-198': m(R, '220 Parts III-IV; 220.83, 220.87', '220 Parts III-IV; 220.83, 220.87', null),
};

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

type Spec = {
  id: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
  severity?: 'note';
};

function rule(s: Spec): CodeRule {
  const meta = NEC_240_410_4_META[s.id]!;
  const r: CodeRule = {
    id: s.id,
    code: 'NEC',
    type: meta.type,
    trigger: 'new_work',
    sections: { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  if (s.severity) r.severity = s.severity;
  return r;
}

// Per-model cache of the "first triggering object" of each once-per-project reminder.
const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
function firstOf(key: string, pred: (o: ModelObject, model: ModelDocument) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    if (!byKey.has(key)) byKey.set(key, ctx.model.objects.find((x) => pred(x, ctx.model))?.id ?? null);
    const id = byKey.get(key);
    return id !== null && id !== undefined && sameId(id, o.id);
  };
}

const DEVICE: readonly ObjectType[] = ['device'];
const PANEL: readonly ObjectType[] = ['panel'];

// A reminder once, on the first New object `pred` picks.
const once = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, model: ModelDocument) => boolean) =>
  rule({ id, appliesTo, when: firstOf(id, (o, m) => live(o) && isNew(o) && pred(o, m)) });

// A reminder on each object `pred` picks.
const each = (id: string, appliesTo: readonly ObjectType[], pred: (o: ModelObject, ctx: RuleContext) => boolean) =>
  rule({ id, appliesTo, when: pred });

// A rule whose object or trigger the model does not hold: registered, never run, listed as not checked.
const notChecked = (id: string, test?: CodeRule['test']) => rule(test ? { id, appliesTo: [], test } : { id, appliesTo: [] });

// ---------------------------------------------------------------------------------------------------------------
// Lights (EZD-630 Settled "Values the Automatic rules read": Luminaire type and Mounting on a light; until set they
// behave as Needs data). The light kind is the recessed light (EZD-507 board "A 4" can"); the fan is the ceiling fan.

const isLight = isDeviceOf(new Set(['recessed_light']));
const isFan = isDeviceOf(new Set(['ceiling_fan']));
const newLight = (o: ModelObject): o is Device => isLight(o) && isNew(o);
const luminaireType = (o: ModelObject) => textOf(codeValue(o, 'luminaire_type'));
const mounting = (o: ModelObject) => textOf(codeValue(o, 'mounting'));
const lampType = (o: ModelObject) => textOf(codeValue(o, 'lamp_type'));
const typed = (...types: string[]) => (o: ModelObject) => types.includes(luminaireType(o) ?? '');
const notSurface = (o: ModelObject) => mounting(o) !== 'surface';

/** The room's ceiling height over a point; null when the room's ceiling has no known height. */
function ceilingOver(model: ModelDocument, room: Room, p: Point): number | null {
  const s = roomCeilingSurface(model, room);
  return s === null ? null : ceilingHeightAt(s, p);
}

// ---------------------------------------------------------------------------------------------------------------
// The tub and shower zone (EZD-630 Settled "Tub and shower zone"): 36 in. horizontally from the outline of a tub,
// prefab shower or tile shower whose center lies in a room holding the object, the space over it included; the 8 ft
// top is taken at the ceiling, so any ceiling light or fan in the room is under it.

const TUB_SHOWER: ReadonlySet<string> = new Set(['tub', 'shower_prefab']);
function tubShowersInRoomsOf(model: ModelDocument, d: Device): Point[][] {
  const out: Point[][] = [];
  const seen = new Set<string>();
  for (const room of deviceRooms(model, d)) {
    for (const o of roomFixtures(model, room)) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      if (o.type === 'tile_shower') out.push([...o.data.geometry.footprint]);
      else if (o.type === 'fixture' && TUB_SHOWER.has(o.data.attributes.kind)) out.push(fixtureOutline(o.data));
    }
  }
  return out;
}

// NE3-171 (Settled "NE3-171, 172, 190, 194 luminaires"): a Pendant, Track or Cord-connected light in the zone, or a
// ceiling fan whose blade circle (center plus half its Blade span) reaches into it. The room is looked at first, so a
// light or fan in a room with no tub or shower passes whether or not its value is set.
const HANGING = ['pendant', 'track', 'cord_connected'];
function hangingInTubZone(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const outlines = tubShowersInRoomsOf(ctx.model, d);
  if (outlines.length === 0) return pass;
  const p = devicePoint(ctx.model, d);
  if (p === null) return pass;
  if (isFan(d)) {
    const span = d.data.attributes.bladeSpan;
    if (typeof span !== 'number') return missing('blade_span');
    return nearest(p, outlines) - span / 2 <= N.tubZone + tol ? fail({ measure: 'tub_zone', kind: 'ceiling_fan' }) : pass;
  }
  if (nearest(p, outlines) > N.tubZone + tol) return pass;
  const type = luminaireType(d);
  if (type === null) return missing('luminaire_type');
  return HANGING.includes(type) ? fail({ measure: 'tub_zone', luminaire_type: type }) : pass;
}

// NE3-170: a light in a damp or wet location (EZD-630 Settled "Outdoor, damp and wet locations": outdoors is wet)
// is marked for it; a wet-rated light may be used in a damp location.
function ratedForLocation(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const where = deviceLocation(ctx.model, o as Device);
  const rating = textOf(codeValue(o, 'luminaire_rating'));
  if (rating === null) return missing('luminaire_rating');
  const ok = where === 'wet' ? rating === 'wet' : rating === 'damp' || rating === 'wet';
  return ok ? pass : fail({ measure: 'luminaire_rating', location: where ?? 'dry', luminaire_rating: rating });
}
const inDampOrWet = (o: ModelObject, ctx: RuleContext) => {
  const where = deviceLocation(ctx.model, o as Device);
  return where === 'damp' || where === 'wet';
};

// NE3-172: a light inside a tub, prefab shower or tile shower outline is marked damp or wet.
const insideTubOrShower = (o: ModelObject, ctx: RuleContext) => {
  if (!isLight(o)) return false;
  const p = devicePoint(ctx.model, o as Device);
  return p !== null && tubShowerOutlines(ctx.model, o).some((ol) => strictlyInside(p, ol));
};
function dampOrWetRated(o: ModelObject): RuleOutcome {
  const rating = textOf(codeValue(o, 'luminaire_rating'));
  if (rating === null) return missing('luminaire_rating');
  return rating === 'dry' ? fail({ measure: 'luminaire_rating', location: 'tub_or_shower', luminaire_rating: rating }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Closets (EZD-630 Settled "Rooms the NEC names": a Closet or storage room is a clothes closet for NE3-175 to 178;
// EZD-637 Settled "NE3-175 to 178 closet lights").

/** The closet rooms a light is in. */
const closetsOf = (model: ModelDocument, d: Device): Room[] =>
  deviceRooms(model, d).filter((r) => r.data.attributes.roomType === 'closet');
const inCloset = (o: ModelObject, ctx: RuleContext) => isLight(o) && closetsOf(ctx.model, o as Device).length > 0;

// A door's center is on its wall's center line, half the wall's thickness out from the room face; a room edge holds
// the door when the center lies within this of the edge.
const DOOR_REACH_IN = 8;

/** The room's edges as wall faces, less the ones holding a door (the storage space is along the others). */
function storageEdges(model: ModelDocument, room: Room): [Point, Point][] {
  const b = room.data.geometry.boundary;
  const edges = b.map((a, i) => [a, b[(i + 1) % b.length]!] as [Point, Point]);
  const doors = model.objects.filter(
    (o): o is Extract<ModelObject, { type: 'opening' }> =>
      o.type === 'opening' && live(o) && sameLevel(o, room) && o.data.attributes.kind === 'door',
  );
  return edges.filter(([a, c]) => !doors.some((d) => distanceToEdge(d.data.geometry.center, [a, c]) <= DOOR_REACH_IN + tol));
}

/**
 * NE3-178: the clearance from a light at the ceiling to the closet's storage space: the 24 in. band along every wall
 * but the door's, from the floor to 72 in., and the 12 in. band above it to the ceiling. Null when the ceiling height
 * is not known.
 */
function storageClearance(model: ModelDocument, room: Room, p: Point): number | null {
  const h = ceilingOver(model, room, p);
  if (h === null) return null;
  const edges = storageEdges(model, room);
  if (edges.length === 0) return Infinity;
  const toWall = Math.min(...edges.map((e) => distanceToEdge(p, e)));
  const high = h >= N.storageLowTop ? Math.max(0, toWall - N.storageHighDepth) : Infinity;
  const low = Math.hypot(Math.max(0, toWall - N.storageLowDepth), Math.max(0, h - N.storageLowTop));
  return Math.min(high, low);
}

/** The smallest storage clearance over the closets holding the light; null when a ceiling height is not known. */
function closetClearance(model: ModelDocument, d: Device): number | null {
  let least = Infinity;
  const p = devicePoint(model, d);
  if (p === null) return least;
  for (const room of closetsOf(model, d)) {
    const c = storageClearance(model, room, p);
    if (c === null) return null;
    least = Math.min(least, c);
  }
  return least;
}

// NE3-175: permitted in a closet, surface or recessed: an Enclosed light (incandescent, halogen or LED, completely
// enclosed source), or a fluorescent (CFL) one. A Pendant, Track or Cord-connected light is neither, whatever its lamp.
// NE3-176 also warns on open lamps and pendants (its Settled row); the two are not grouped (assumptions EZD-637).
function closetPermitted(o: ModelObject): RuleOutcome {
  const type = luminaireType(o);
  if (type === null) return missing('luminaire_type');
  if (HANGING.includes(type)) return fail({ measure: 'closet_type', luminaire_type: type });
  const lamp = lampType(o);
  if (lamp === null) return missing('lamp_type');
  if (type === 'enclosed' || lamp === 'cfl') return pass;
  return fail({ measure: 'closet_type', luminaire_type: type, lamp_type: lamp });
}
// NE3-176 (Settled): an Open lamp or Pendant light in a closet warns.
function closetProhibited(o: ModelObject): RuleOutcome {
  const type = luminaireType(o);
  if (type === null) return missing('luminaire_type');
  return type === 'open_lamp' || type === 'pendant' ? fail({ measure: 'closet_type', luminaire_type: type }) : pass;
}
// NE3-177 (Settled): 12 in. for a surface enclosed incandescent or LED light; 6 in. for surface fluorescent and for
// recessed. Mounting not set gives cannot-check "Mounting"; a surface light without a Lamp type, "Lamp type".
function closetClearanceTest(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const mount = mounting(o);
  if (mount === null) return missing('mounting');
  let required: number = N.closetOtherClear;
  if (mount === 'surface') {
    const lamp = lampType(o);
    if (lamp === null) return missing('lamp_type');
    if (lamp !== 'cfl') required = N.closetSurfaceClear;
  }
  const c = closetClearance(ctx.model, o as Device);
  if (c === null) return missing('ceiling_height');
  return c + tol >= required ? pass : fail({ measure: 'closet_clearance', measured: round(c), required });
}
// NE3-178 (assumptions EZD-637): an information note when the light lies in the storage space itself.
function inStorageSpace(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = closetClearance(ctx.model, o as Device);
  if (c === null) return missing('ceiling_height');
  return c <= tol ? fail({ measure: 'storage_space' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Recessed lights and insulation (EZD-630 Settled: IC-rated is EN-016's needs field; a ceiling under an attic is a
// top-floor room's when RC-079's Attic present is yes, row 1743).

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};
// A floor is the top floor when no floor of the model is above it (floor `order`); a level with no floor object (a
// one-storey model) is the top floor.
function isTopFloor(model: ModelDocument, o: ModelObject): boolean {
  const level = levelOf(o);
  const f = model.objects.find((x) => x.type === 'floor' && level !== null && sameId(x.id, level));
  if (f === undefined || f.type !== 'floor') return true;
  const own = f.data.order;
  return !model.objects.some((x) => x.type === 'floor' && x.data.order > own);
}
const atticPresent = (ctx: RuleContext): boolean | null => {
  const v = ctx.project.attic_present;
  return typeof v === 'boolean' ? v : null;
};
const newRecessed = (o: ModelObject) => newLight(o) && notSurface(o) && !typed('pendant', 'track', 'cord_connected')(o);

// NE3-188: a non-IC recessed light keeps its recessed parts 1/2 in. from combustibles: a Checklist item when IC-rated
// is no.
function nonIcClearance(o: ModelObject): RuleOutcome {
  if (mounting(o) === null) return missing('mounting');
  const ic = yesNo(o, 'ic_rated');
  if (ic === null) return missing('ic_rated');
  return ic ? pass : fail({ measure: 'non_ic_clearance' });
}
// NE3-189 and NE3-190: a recessed light under an attic (insulation above it) is IC-rated. Both are listed when both
// fail: the EZD-630 grouping row does not name the pair (assumptions EZD-637).
function underAttic(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const attic = atticPresent(ctx);
  if (attic === null) return missing('attic_present');
  if (!attic || !isTopFloor(ctx.model, o)) return pass;
  if (mounting(o) === null) return missing('mounting');
  const ic = yesNo(o, 'ic_rated');
  if (ic === null) return missing('ic_rated');
  return ic ? pass : fail({ measure: 'ic_rated', ic_rated: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Track lights (NE3-194, Settled): below 60 in., in the tub zone, or in a damp or wet location warns. A light not typed
// Track is not asked (assumptions EZD-637). Its height is its own, else the ceiling's over it.
function trackPlace(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const p = devicePoint(ctx.model, d);
  const where = deviceLocation(ctx.model, d);
  if (where === 'damp' || where === 'wet') return fail({ measure: 'track_location', location: where });
  const outlines = tubShowersInRoomsOf(ctx.model, d);
  if (p !== null && outlines.length > 0 && nearest(p, outlines) <= N.tubZone + tol) return fail({ measure: 'tub_zone' });
  let h = numberOf(deviceMountHeight(d));
  if (h === null && p !== null) {
    for (const room of deviceRooms(ctx.model, d)) {
      const c = ceilingOver(ctx.model, room, p);
      if (c !== null) h = h === null ? c : Math.min(h, c);
    }
  }
  if (h === null) return missing('ceiling_height');
  return h + tol >= N.trackMinHeight ? pass : fail({ measure: 'track_height', measured: h, required: N.trackMinHeight });
}

// ---------------------------------------------------------------------------------------------------------------
// Receptacles (NE3-156; EZD-630 Settled "Tamper-resistant and weather-resistant on a New receptacle"): only a typed
// no fails, unless an exception of the check text applies: more than 5-1/2 ft above the floor, a receptacle on a
// dedicated circuit (the dedicated space of an appliance not easily moved), or a non-grounding replacement (Replacement
// yes on a circuit with Equipment ground no). Part of a luminaire or appliance is not drawn.

const AMPS: Readonly<Record<string, number>> = { a15: 15, a20: 20, a30: 30, a50: 50 };
const receptacleAmps = (d: Device): number | null => {
  const v = textOf(codeValue(d, 'receptacle_amps'));
  return v === null ? null : (AMPS[v] ?? null);
};
// A 15 or 20 A receptacle: a duplex not typed above 20 A, or a 240 V one typed 15 or 20 A.
// EZD-2243: with no rating typed, nec.ts untypedIs15or20 (the duplex, the floor receptacle, a 125 V dedicated one on a
// circuit of 20 A or less).
const is15or20 = (d: Device, model: ModelDocument) => {
  const a = receptacleAmps(d);
  return a === null ? untypedIs15or20(model, d) : a <= 20;
};
// EZD-667 (Q-0791; vault/build/assumptions/EZD-667.md Settled "NE3-156 dedicated space"): a receptacle whose point
// lies inside a wall cabinet box over an Over the range or Built-in microwave is in the dedicated space of an appliance
// not easily moved. The box reaches 3 in. behind the run into its wall (NE4-028's bay reach), where a receptacle on the
// wall behind the cabinet is drawn.
const MICROWAVE_CABINET_MOUNTS: ReadonlySet<string> = new Set(['over_range', 'built_in']);
const CABINET_BACK_REACH_IN = 3;
function inMicrowaveCabinet(model: ModelDocument, d: Device): boolean {
  const level = (d.data as { level?: unknown }).level;
  if (typeof level !== 'string') return false;
  const p = devicePoint(model, d);
  if (p === null) return false;
  return model.objects.some(
    (f) =>
      f.type === 'fixture' &&
      live(f) &&
      sameLevel(f, d) &&
      f.data.attributes.kind === 'microwave' &&
      MICROWAVE_CABINET_MOUNTS.has(f.data.attributes.mount ?? '') &&
      upperBoxFootprintsOver(fixtureOutline(f.data), level, model.objects, CABINET_BACK_REACH_IN).some((fp) =>
        pointInRing(p, fp),
      ),
  );
}
function tamperResistant(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  if (yesNo(d, 'tamper_resistant') !== false) return pass;
  const h = deviceMountHeight(d);
  if (typeof h === 'number' && h > N.trExemptAbove + tol) return pass;
  const c: Circuit | null = circuitOf(ctx.model, d);
  if (c?.data.attributes.dedicated === true) return pass;
  if (inMicrowaveCabinet(ctx.model, d)) return pass;
  if (yesNo(d, 'replacement') === true && c !== null && yesNo(c, 'equipment_ground') === false) return pass;
  return fail({ measure: 'tamper_resistant', tamper_resistant: false });
}

// ---------------------------------------------------------------------------------------------------------------
// Panels.

const lower = (s: string) => s.toLowerCase();

/** The circuit a subpanel's Fed from circuit names: by name on its parent panel, by space there, else by name. */
export function feederCircuit(model: ModelDocument, p: Panel): Circuit | null {
  const typedName = textOf(codeValue(p, 'fed_from_circuit'));
  if (typedName === null) return null;
  const t = lower(typedName.trim());
  const parent = p.data.attributes.parentPanel;
  const circuits = model.objects.filter((o): o is Circuit => o.type === 'circuit' && live(o));
  const onParent = circuits.filter((c) => parent !== null && sameId(c.data.attributes.panel, parent));
  const byName = (list: Circuit[]) =>
    list.find((c) => c.data.attributes.name.trim() !== '' && lower(c.data.attributes.name.trim()) === t);
  return (
    byName(onParent) ??
    (/^\d+$/.test(t) ? onParent.find((c) => c.data.attributes.space === Number(t)) : undefined) ??
    byName(circuits) ??
    null
  );
}

// NE3-161 (Settled): a subpanel whose Bus rating is less than its Fed from circuit's breaker warns, and so does a main
// panel whose Bus rating is less than its main breaker.
function busProtected(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const bus = numberOf(codeValue(p, 'bus_rating'));
  if (bus === null) return missing('bus_rating');
  let breaker: number;
  if (p.data.attributes.parentPanel !== null) {
    const c = feederCircuit(ctx.model, p);
    if (c === null) return missing('fed_from_circuit');
    breaker = c.data.attributes.breaker;
  } else {
    const main = p.data.attributes.mainBreaker;
    if (main === null) return missing('main_breaker');
    breaker = main;
  }
  return bus + tol >= breaker ? pass : fail({ measure: 'bus_rating', bus, breaker });
}

// NE3-162: a back-fed main or source breaker needs a hold-down kit: a Checklist item when Back-fed is yes.
function backFed(o: ModelObject): RuleOutcome {
  const v = yesNo(o, 'back_fed');
  if (v === null) return missing('back_fed');
  return v ? fail({ measure: 'hold_down' }) : pass;
}

// NE3-164: neutrals and grounds share a bar only at the service disconnect. The role is read as NE3-016 reads it
// (typed Panel role; else a subpanel is one, and a main panel is service equipment unless an outdoor emergency
// disconnect stands ahead of it). A subpanel gives the separate-bars Checklist item until Neutral isolated is yes.
function panelRole(p: Panel, ctx: RuleContext): 'service' | 'subpanel' | null {
  const role = textOf(codeValue(p, 'panel_role'));
  if (role === 'service' || role === 'subpanel') return role;
  if (isSubpanel(p)) return 'subpanel';
  const ed = ctx.project.emergency_disconnect;
  if (ed === 'none') return 'service';
  if (ed === 'outdoor_main_breaker' || ed === 'outdoor_disconnect_switch') return 'subpanel';
  return null;
}
function separateBars(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const role = panelRole(o as Panel, ctx);
  if (role === null) return missing('panel_role');
  if (role === 'service') return pass;
  return yesNo(o, 'neutral_isolated') === true ? pass : fail({ measure: 'separate_bars' });
}

// NE3-167 (Settled): spaces used (EZD-601's footer count: one per 1-pole circuit, two per 2-pole) over the panel's
// Spaces warns. Tandem breakers are not modeled.
function spacesUsed(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const spaces = p.data.attributes.spaces;
  if (spaces === null) return missing('spaces');
  const used = ctx.model.objects
    .filter((c): c is Circuit => c.type === 'circuit' && live(c) && sameId(c.data.attributes.panel, p.id))
    .reduce((sum, c) => sum + c.data.attributes.poles, 0);
  return used <= spaces ? pass : fail({ measure: 'spaces', used, spaces });
}

const inWork = (o: ModelObject, ctx: RuleContext) => panelInWork(ctx.model, o);
const caseOf = (p: Panel) => p.data.attributes.loadCalc?.case;
const isPanelLive = (o: ModelObject): o is Panel => o.type === 'panel' && live(o);
const loadCalcWork = (o: ModelObject) =>
  isPanelLive(o) &&
  (isNew(o) || (o.data.attributes.loadCalc?.loads ?? []).some((l) => l.existing === false) || caseOf(o) === 'service_upgrade');
const outdoorPanel = (o: ModelObject, ctx: RuleContext) => {
  if (!panelInWork(ctx.model, o)) return false;
  const frame = panelFrame(ctx.model, o);
  return frame !== null && frame.room === null && !ctx.model.objects.some(
    (r) => r.type === 'room' && live(r) && sameLevel(r, o) && pointInRing(o.data.geometry.point, r.data.geometry.boundary),
  );
};

// ---------------------------------------------------------------------------------------------------------------
// The rules, in catalog order.

const RULES_ALL: readonly CodeRule[] = [
  once('NE3-154', DEVICE, (o, m) => isReceptacle(o) && deviceLocation(m, o) !== 'dry'),
  once('NE3-155', DEVICE, isReceptacle),
  rule({
    id: 'NE3-156',
    appliesTo: DEVICE,
    when: (o, ctx) => isReceptacle(o) && isNew(o) && is15or20(o, ctx.model),
    test: tamperResistant,
  }),
  each('NE3-157', PANEL, inWork),
  each('NE3-158', PANEL, (o, ctx) => isSubpanel(o) && inWork(o, ctx)),
  each('NE3-159', PANEL, inWork),
  each('NE3-160', PANEL, (o) => isPanelLive(o) && caseOf(o) === 'like_for_like'),
  rule({ id: 'NE3-161', appliesTo: PANEL, when: inWork, test: busProtected }),
  rule({ id: 'NE3-162', appliesTo: PANEL, when: inWork, test: backFed }),
  each('NE3-163', PANEL, outdoorPanel),
  rule({ id: 'NE3-164', appliesTo: PANEL, when: inWork, test: separateBars }),
  each('NE3-165', PANEL, inWork),
  each('NE3-166', PANEL, inWork),
  rule({ id: 'NE3-167', appliesTo: PANEL, when: inWork, test: spacesUsed }),
  each(
    'NE3-168',
    PANEL,
    (o) => isPanelLive(o) && (isNew(o) || (isMainPanel(o) && (caseOf(o) === 'like_for_like' || caseOf(o) === 'service_upgrade'))),
  ),
  once('NE3-169', DEVICE, isLight),
  rule({
    id: 'NE3-170',
    appliesTo: DEVICE,
    when: (o, ctx) => newLight(o) && inDampOrWet(o, ctx),
    test: ratedForLocation,
  }),
  rule({
    id: 'NE3-171',
    appliesTo: DEVICE,
    // Existing lights and fans too: a New tub set under an Existing pendant is the remodel case (as NE3-153).
    when: (o) => (isLight(o) || isFan(o)) && live(o),
    test: hangingInTubZone,
  }),
  rule({ id: 'NE3-172', appliesTo: DEVICE, when: (o, ctx) => live(o) && insideTubOrShower(o, ctx), test: dampOrWetRated }),
  notChecked('NE3-173'),
  once('NE3-174', DEVICE, isLight),
  rule({
    id: 'NE3-175',
    appliesTo: DEVICE,
    when: (o, ctx) => newLight(o) && inCloset(o, ctx),
    test: closetPermitted,
  }),
  rule({ id: 'NE3-176', appliesTo: DEVICE, when: (o, ctx) => newLight(o) && inCloset(o, ctx), test: closetProhibited }),
  rule({ id: 'NE3-177', appliesTo: DEVICE, when: (o, ctx) => newLight(o) && inCloset(o, ctx), test: closetClearanceTest }),
  rule({
    id: 'NE3-178',
    appliesTo: DEVICE,
    when: (o, ctx) => newLight(o) && inCloset(o, ctx),
    test: inStorageSpace,
    // The storage space is the definition NE3-177 measures to; its result is an information note.
    severity: 'note',
  }),
  once('NE3-179', DEVICE, isLight),
  rule({
    id: 'NE3-180',
    appliesTo: DEVICE,
    when: newLight,
    // 410.30(A): over 6 lb may not hang from a lampholder screw shell (a Checklist item: support it from the box or
    // the structure). The 50 lb box limit of 314.27 is NE3-080's.
    test: (o) => {
      const lb = numberOf(codeValue(o, 'luminaire_weight'));
      if (lb === null) return missing('luminaire_weight');
      return lb > N.screwShellMaxLb + tol ? fail({ measure: 'screw_shell', weight: lb, limit: N.screwShellMaxLb }) : pass;
    },
  }),
  rule({
    id: 'NE3-181',
    appliesTo: DEVICE,
    when: newLight,
    // Its needs value is the drawing's ACT grid (as NE3-047): a light in a room with an ACT grid gives the fastening
    // Checklist item; it has no cannot-check case.
    test: (o, ctx) => (inActGrid(ctx.model, o as Device) ? fail({ measure: 'act_fastening' }) : pass),
  }),
  once('NE3-182', DEVICE, isLight),
  once('NE3-183', DEVICE, isLight),
  each('NE3-184', DEVICE, (o) => newLight(o) && typed('pendant', 'cord_connected')(o)),
  notChecked('NE3-185'),
  once('NE3-186', DEVICE, (o, m) => isLight(o) && deviceLocation(m, o) !== 'dry'),
  once('NE3-187', DEVICE, (o) => isLight(o) && notSurface(o)),
  rule({ id: 'NE3-188', appliesTo: DEVICE, when: newRecessed, test: nonIcClearance }),
  rule({
    id: 'NE3-189',
    appliesTo: DEVICE,
    when: newRecessed,
    test: underAttic,
  }),
  rule({ id: 'NE3-190', appliesTo: DEVICE, when: newRecessed, test: underAttic }),
  once('NE3-191', DEVICE, (o) => isLight(o) && notSurface(o)),
  once('NE3-192', DEVICE, (o) => isLight(o) && notSurface(o)),
  notChecked('NE3-193', () => missing('luminaire_type')),
  rule({ id: 'NE3-194', appliesTo: DEVICE, when: (o) => newLight(o) && typed('track')(o), test: trackPlace }),
  each('NE3-195', DEVICE, (o) => newLight(o) && typed('track')(o)),
  notChecked('NE3-196'),
  notChecked('NE3-197'),
  each('NE3-198', PANEL, loadCalcWork),
];

function inActGrid(model: ModelDocument, d: Device): boolean {
  const ids = new Set(
    model.objects
      .filter((o): o is Extract<ModelObject, { type: 'act_grid' }> => o.type === 'act_grid' && live(o))
      .map((g) => lower(g.data.geometry.roomId)),
  );
  return deviceRooms(model, d).some((r) => ids.has(lower(r.id)));
}

/** New in the 2023 NEC: registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE3-160', 'NE3-197']);

/** Registered, never run: the model cannot draw their object or trigger (listed in the closing "not checked" line). */
export const NOT_CHECKED_IDS: readonly string[] = ['NE3-173', 'NE3-185', 'NE3-193', 'NE3-196', 'NE3-197'];

/** Every rule NE3-154 to NE3-198, as registered for the 9th Edition. */
export const NEC_240_410_4_RULES: readonly CodeRule[] = RULES_ALL;

/** The rules of one edition: the 8th leaves out the 2023-only ids. */
export const necRules240410Part4 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/** The NEC rule set NE3-154 to NE3-198 for each edition given. */
export function necRuleSets240410Part4(editions: readonly string[]): RuleSet[] {
  return editions.map((edition) => ({ code: 'NEC', edition, rules: necRules240410Part4(edition) }));
}
