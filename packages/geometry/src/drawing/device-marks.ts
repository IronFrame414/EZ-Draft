// EZD-2244 (spec readiness audit 2027-01-02 R5; AC-EZD-2244-1): the plan marks of the device kinds the symbol library
// (symbols.ts) does not draw, moved here from app/src/editor/ceiling/detail-marks.ts so the plan and the symbol key
// draw them with one function each:
// - the detectors and low-voltage devices: a circle of 4" radius with their letters (EZD-229, EZD-507, EZD-602);
// - the EV charger: its 12" x 6" box with EV at its centre (EZD-671), on its wall face on the plan;
// - the disconnect: its 6" x 4" box with one diagonal and DS beside it (EZD-668).
// Model inches, y up, on the 'beyond' pen, the plan's items as before. Pure, no DOM.
import type { DeviceKind, Point } from '../schema';
import { DEVICE_KEY_TEXT, hasDevicePlanSymbol } from './symbol-key';
import { DRAWING_FONTS, measureTextPt } from './text';
import type { DrawingItem, DrawingLayer } from './types';

/** A lettered device's circle radius, model inches (vault/build/assumptions.md EZD-229). */
export const DEVICE_MARK_RADIUS_IN = 4;
/** The disconnect's box, model inches (vault/build/assumptions/EZD-668.md Settled "Disconnect symbol"). */
export const DISCONNECT_BOX_IN = { width: 6, depth: 4 } as const;
export const DISCONNECT_TEXT = 'DS';
/** The EV charger's box: 12" along its wall face, 6" out from it (vault/build/assumptions/EZD-671.md). */
export const EV_BOX_IN = { width: 12, depth: 6 } as const;
export const EV_TEXT = 'EV';
/** The gap between a mark and the text beside it, model inches. */
export const DEVICE_NOTE_GAP_IN = 2;

export type DeviceMarkOptions = {
  layer: DrawingLayer;
  objectId: string;
  textPt: number;
  /** Model inches per point of text; the plan's 0.5 when absent. */
  modelInPerPt?: number;
};

const FONT = 'dm-mono-400' as const;
const textItem = (o: DeviceMarkOptions, text: string, at: Point): DrawingItem => ({
  layer: o.layer,
  objectId: o.objectId,
  kind: 'text',
  text,
  font: FONT,
  sizePt: o.textPt,
  widthPt: measureTextPt(DRAWING_FONTS[FONT], text, o.textPt),
  at,
  rotationDeg: 0,
  align: 'center',
});
const ringItems = (o: DeviceMarkOptions, ring: readonly Point[]): DrawingItem[] =>
  ring.map((from, i) => ({
    layer: o.layer,
    objectId: o.objectId,
    kind: 'line' as const,
    role: 'beyond' as const,
    from,
    to: ring[(i + 1) % ring.length]!,
  }));

/** A lettered device: its circle and its letters at `center`. */
export function letteredDeviceMark(text: string, center: Point, o: DeviceMarkOptions): DrawingItem[] {
  return [
    {
      layer: o.layer,
      objectId: o.objectId,
      kind: 'arc',
      role: 'beyond',
      center,
      radius: DEVICE_MARK_RADIUS_IN,
      startAngle: 0,
      endAngle: 360,
    },
    textItem(o, text, { x: center.x, y: center.y }),
  ];
}

/** The EV charger's box (its four corners in order) with EV at `center`. */
export function evChargerMark(ring: readonly Point[], center: Point, o: DeviceMarkOptions): DrawingItem[] {
  return [...ringItems(o, ring), textItem(o, EV_TEXT, center)];
}

/** The EV charger's box on no wall: 12" along x and 6" along y, centred on the point. */
export function evChargerFreeRing(p: Point): [Point, Point, Point, Point] {
  const hw = EV_BOX_IN.width / 2;
  const hd = EV_BOX_IN.depth / 2;
  return [
    { x: p.x - hw, y: p.y - hd },
    { x: p.x + hw, y: p.y - hd },
    { x: p.x + hw, y: p.y + hd },
    { x: p.x - hw, y: p.y + hd },
  ];
}

/**
 * The disconnect's box centred on `center`, its diagonal, and DS beside it; `textEnd` is how far right of the centre
 * the DS reaches (the plan puts a height note after it).
 */
export function disconnectMark(center: Point, o: DeviceMarkOptions): { items: DrawingItem[]; textEnd: number } {
  const hw = DISCONNECT_BOX_IN.width / 2;
  const hd = DISCONNECT_BOX_IN.depth / 2;
  const ring = [
    { x: center.x - hw, y: center.y - hd },
    { x: center.x + hw, y: center.y - hd },
    { x: center.x + hw, y: center.y + hd },
    { x: center.x - hw, y: center.y + hd },
  ] as const;
  const widthIn = measureTextPt(DRAWING_FONTS[FONT], DISCONNECT_TEXT, o.textPt) * (o.modelInPerPt ?? 0.5);
  const ds = textItem(o, DISCONNECT_TEXT, { x: center.x + hw + DEVICE_NOTE_GAP_IN + widthIn / 2, y: center.y });
  return {
    items: [
      ...ringItems(o, ring),
      { layer: o.layer, objectId: o.objectId, kind: 'line', role: 'beyond', from: ring[0], to: ring[2] },
      ds,
    ],
    textEnd: hw + DEVICE_NOTE_GAP_IN + widthIn,
  };
}

/**
 * The plan mark of a device kind the library does not draw, at `at` (the EV charger as on no wall); [] for a kind the
 * library draws (drawing/symbols.ts planSymbol draws those).
 */
export function deviceMark(kind: DeviceKind, at: Point, o: DeviceMarkOptions): DrawingItem[] {
  if (hasDevicePlanSymbol(kind)) return [];
  if (kind === 'ev_charger') return evChargerMark(evChargerFreeRing(at), at, o);
  if (kind === 'disconnect') return disconnectMark(at, o).items;
  const text = (DEVICE_KEY_TEXT as Partial<Record<DeviceKind, string>>)[kind];
  return text === undefined ? [] : letteredDeviceMark(text, at, o);
}
