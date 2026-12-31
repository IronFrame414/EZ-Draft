// EZD-3046 (2.5D build spec "Generated views > Elevations": "Shows ... devices at true height"; behavior test 6, the
// west wall's switch and receptacle at the same offset show at true positions; AC-EZD-3046-1 to -3;
// vault/build/assumptions/EZD-3046.md): the devices drawn on one wall face's elevation.
// - A device hosted on this wall and side (EZD-3008) draws its elevation symbol (EZD-3030, through its kind's symbol
//   id) centred at x = the face frame's x of its offset (EZD-3016: the offset, or inside length - offset on a mirrored
//   face) and y = its stored height to centre. Stacked devices are not offset in an elevation: each is at its own
//   point. Floor, ceiling, run-side and unhosted devices are on no wall face.
// - A shower head or handle hosted on this wall (fixture.ts hostWallId) on this side draws at its own height
//   (attributes.height, else WALL_FIXTURE_HEIGHTS_IN), at the offset of its centre along the wall.
// - Items carry the object's status as their drawing layer, so a demo device draws in the demo style; `layer` is the
//   model layer the device falls on (modelLayerOf: its discipline, EZD-3009, or Demo for a demo device).
// Pure, no DOM.
import {
  elevationSymbol,
  SYMBOL_RADIUS_IN,
  type SymbolId,
  type SymbolOptions,
} from '../drawing/symbols';
import { measureTextPt, DRAWING_FONTS } from '../drawing/text';
import type { DrawingItem } from '../drawing/types';
import type { ModelLayer } from '../drawing/model-layers';
import { deviceDiscipline } from '../electrical/device-kinds';
import { FIXTURE_LETTERS } from '../fixtures/fixture-symbol';
import type { DeviceKind, DeviceRunSide, ModelObject, Point } from '../schema';
import { isWallFixtureKind, WALL_FIXTURE_HEIGHTS_IN } from '../schema/fixture';
import { offsetOfPoint, wallInsideNormal } from '../walls/frame';
import type { WallObject } from '../walls/wall';
import type { ElevationFace } from './faces';

/** The symbol id each device kind draws with: the plan's (app editor/ceiling/detail-marks.ts DEVICE_SYMBOL). */
export const DEVICE_KIND_SYMBOL: Readonly<Partial<Record<DeviceKind, SymbolId>>> = {
  receptacle_duplex: 'receptacle',
  receptacle_gfci: 'receptacle_gfci',
  receptacle_dedicated: 'receptacle_dedicated',
  receptacle_240v: 'receptacle_240v',
  receptacle_floor: 'receptacle_floor',
  switch_single: 'switch',
  switch_3way: 'switch_3way',
  switch_dimmer: 'switch_dimmer',
  wall_sconce: 'wall_sconce',
  recessed_light: 'recessed_light',
  pendant: 'pendant',
  ceiling_fan: 'ceiling_fan',
  ice_maker_box: 'ice_maker_box',
};

export type FaceDevice = {
  readonly objectId: string;
  readonly objectType: 'device' | 'fixture';
  /** The model layer it is drawn under. */
  readonly layer: ModelLayer;
  /** The symbol's centre in elevation inches: x left to right for the viewer, y up from the floor. */
  readonly center: Point;
  readonly items: DrawingItem[];
};

type FaceRef = Pick<ElevationFace, 'wallId' | 'side' | 'frame'>;
type Device = Extract<ModelObject, { type: 'device' }>;
type Fixture = Extract<ModelObject, { type: 'fixture' }>;

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// The letters of a wall fixture's circle sit at this size (the 09h sheet text minimum, as the symbol library's).
const FIXTURE_TEXT_PT = 6.75;

// A shower head or handle: the plan's lettered circle (SH, V), as the symbol key draws them.
function wallFixtureMark(
  kind: 'shower_head' | 'shower_handle',
  at: Point,
  opts: Required<Pick<SymbolOptions, 'layer' | 'objectId'>>,
): DrawingItem[] {
  const t = FIXTURE_LETTERS[kind]!;
  return [
    {
      ...opts,
      kind: 'arc',
      role: 'beyond',
      center: at,
      radius: SYMBOL_RADIUS_IN,
      startAngle: 0,
      endAngle: 360,
    },
    {
      ...opts,
      kind: 'text',
      text: t,
      font: 'dm-mono-400',
      sizePt: FIXTURE_TEXT_PT,
      widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], t, FIXTURE_TEXT_PT),
      at,
      rotationDeg: 0,
      align: 'center',
    },
  ];
}

/** The side of the wall a point lies on: the face whose inside normal points toward it (null on the line). */
function sideOf(wall: WallObject, p: Point): FaceRef['side'] | null {
  const n = wallInsideNormal(wall, 'left');
  if (n === null) return null;
  const s = wall.data.geometry.start;
  const d = (p.x - s.x) * n.x + (p.y - s.y) * n.y;
  return d > 0 ? 'left' : d < 0 ? 'right' : null;
}

/** The devices and wall fixtures drawn on `face`'s elevation, in model order. */
export function faceDevices(objects: readonly ModelObject[], face: FaceRef): FaceDevice[] {
  const x = (offset: number) => face.frame.offset + face.frame.along * offset;
  const out: FaceDevice[] = [];
  for (const o of objects) {
    if (o.type === 'device') {
      const host = (o as Device).data.geometry.host;
      if (host?.kind !== 'wall' || host.side !== face.side || !sameId(host.wallId, face.wallId))
        continue;
      const { kind } = o.data.attributes;
      const symbolId = DEVICE_KIND_SYMBOL[kind];
      if (symbolId === undefined) continue;
      const center = { x: x(host.offset), y: host.height };
      const status = o.data.status;
      out.push({
        objectId: o.id,
        objectType: 'device',
        layer: status === 'demo' ? 'demo' : deviceDiscipline(kind),
        center,
        items: elevationSymbol(symbolId, center, { layer: status, objectId: o.id }),
      });
    } else if (o.type === 'fixture') {
      const f = o as Fixture;
      const { kind } = f.data.attributes;
      const hostId = f.data.geometry.hostWallId;
      if (!isWallFixtureKind(kind) || hostId === undefined || hostId === null) continue;
      if (!sameId(hostId, face.wallId)) continue;
      const wall = objects.find((w): w is WallObject => w.type === 'wall' && sameId(w.id, hostId));
      if (wall === undefined || sideOf(wall, f.data.geometry.center) !== face.side) continue;
      const center = {
        x: x(offsetOfPoint(wall, f.data.geometry.center)),
        y: f.data.attributes.height ?? WALL_FIXTURE_HEIGHTS_IN[kind],
      };
      const status = f.data.status;
      out.push({
        objectId: f.id,
        objectType: 'fixture',
        layer: status === 'demo' ? 'demo' : 'plumbing',
        center,
        items: wallFixtureMark(kind, center, { layer: status, objectId: f.id }),
      });
    }
  }
  return out;
}

/**
 * EZD-3054 (decision "Spec Q9"; AC-EZD-3054-2): the devices drawn on one side of an island or peninsula run: each
 * device hosted on that run and side (EZD-3008 run_side host) draws its elevation symbol centred at x = the side's
 * cabinetStart + its offset (the offset is measured from the viewer's left end of the cabinets, run-side-elevation.ts)
 * and y = its stored height to centre, as faceDevices draws a wall's. Devices on the run's other sides, on walls, on
 * the floor or ceiling are not drawn here.
 */
export function runSideDevices(
  objects: readonly ModelObject[],
  side: { readonly runId: string; readonly side: DeviceRunSide; readonly cabinetStart: number },
): FaceDevice[] {
  const out: FaceDevice[] = [];
  for (const o of objects) {
    if (o.type !== 'device') continue;
    const host = (o as Device).data.geometry.host;
    if (host?.kind !== 'run_side' || host.side !== side.side || !sameId(host.runId, side.runId)) continue;
    const { kind } = o.data.attributes;
    const symbolId = DEVICE_KIND_SYMBOL[kind];
    if (symbolId === undefined) continue;
    const center = { x: side.cabinetStart + host.offset, y: host.height };
    const status = o.data.status;
    out.push({
      objectId: o.id,
      objectType: 'device',
      layer: status === 'demo' ? 'demo' : deviceDiscipline(kind),
      center,
      items: elevationSymbol(symbolId, center, { layer: status, objectId: o.id }),
    });
  }
  return out;
}
