// EZD-3085 (2.5D build spec "Sheets and export > Every sheet carries": "Note on sheets with offset symbols: "Symbols at
// the same spot are offset, with a leader to the true location.""; "Generated views > Working plan": "Stacked symbols
// are offset with leaders, the same as on sheets"; behavior test 6; AC-EZD-3085-1 to -4;
// vault/build/assumptions/EZD-3085.md): the drawn places of one drawing's wall-hosted devices. The devices a drawing
// shows are grouped by host wall and face and spaced 10" apart by the EZD-3084 rule (stacked-symbols.ts); each moved
// device is given to the drawing as a copy at its drawn offset, so its symbol, height note, circuit tag and switch leg
// follow it, and gets a leader from its true place. The input objects are never changed, so the model keeps its
// offsets. Elevations read the stored offsets and are not stacked.
import type { ModelObject, Point, StoredObject } from '../schema';
import { pointAtOffset, wallInsideRange, type WallFaceSide } from '../walls/frame';
import { wallLength, type WallObject } from '../walls/wall';
import { modelLayerOf, type ModelLayer } from './model-layers';
import { sheetLayerRow, type SheetKind } from './sheet-layers';
import { stackedSymbolOffsets } from './stacked-symbols';
import type { DrawingItem, DrawingLayer, StackedSymbol } from './types';

/** The spec's sheet note, printed once on a sheet that has at least one moved symbol. */
export const STACKED_SYMBOLS_NOTE = 'Symbols at the same spot are offset, with a leader to the true location.';

type Device = Extract<ModelObject, { type: 'device' }>;
type WallHost = Extract<NonNullable<Device['data']['geometry']['host']>, { kind: 'wall' }>;

export type StackedWallSymbols<T> = {
  /** The objects, each moved device replaced by a copy at its drawn offset; every other object as given. */
  readonly objects: T[];
  /** One leader line per moved device, on its status layer and id. */
  readonly leaders: DrawingItem[];
  /** The moved devices: id, drawn place and true place, in wall then offset order. */
  readonly moved: StackedSymbol[];
};

const wallHostOf = (o: { type: string; data: unknown }): WallHost | null => {
  if (o.type !== 'device') return null;
  const host = (o as Device).data.geometry?.host;
  return host?.kind === 'wall' ? host : null;
};

/**
 * Spaces the wall-hosted devices that `shown` accepts: per host wall and face, sorted by offset, 10" between drawn
 * centres (stackedSymbolOffsets, the face's inside end as offsets from the wall's start). Devices `shown` refuses do
 * not take part and are kept as given. Walls are read from `objects`; a device whose wall is not there is kept.
 */
export function stackWallSymbols<T extends { id: string; type: string; data: unknown }>(
  objects: readonly T[],
  shown: (o: T) => boolean,
): StackedWallSymbols<T> {
  const walls = objects.filter((o) => o.type === 'wall') as unknown as WallObject[];
  const wallById = new Map(walls.map((w) => [w.id.toLowerCase(), w]));
  const groups = new Map<string, { wall: WallObject; side: WallFaceSide; devices: { o: T; host: WallHost }[] }>();
  for (const o of objects) {
    const host = wallHostOf(o);
    if (host === null || !shown(o)) continue;
    const wall = wallById.get(host.wallId.toLowerCase());
    if (wall === undefined) continue;
    const key = `${wall.id.toLowerCase()}|${host.side}`;
    let g = groups.get(key);
    if (g === undefined) groups.set(key, (g = { wall, side: host.side, devices: [] }));
    g.devices.push({ o, host });
  }
  const copies = new Map<T, T>();
  const leaders: DrawingItem[] = [];
  const moved: StackedSymbol[] = [];
  for (const { wall, side, devices } of groups.values()) {
    if (devices.length < 2) continue;
    const end = wallInsideRange(wall, side, walls)?.[1] ?? wallLength(wall.data.geometry);
    const byId = new Map(devices.map((d) => [d.o.id, d]));
    const placed = stackedSymbolOffsets(
      devices.map((d) => ({ id: d.o.id, offset: d.host.offset })),
      end,
    );
    for (const p of placed) {
      if (p.leader === null) continue;
      const d = byId.get(p.id)!;
      const data = d.o.data as Device['data'];
      copies.set(d.o, {
        ...d.o,
        data: { ...data, geometry: { ...data.geometry, host: { ...d.host, offset: p.drawnOffset } } },
      });
      const trueAt: Point = pointAtOffset(wall, p.offset, side);
      const at: Point = pointAtOffset(wall, p.drawnOffset, side);
      leaders.push({
        kind: 'line',
        role: 'beyond',
        layer: data.status as DrawingLayer,
        objectId: d.o.id,
        from: trueAt,
        to: at,
      });
      moved.push({ id: d.o.id, at, trueAt });
    }
  }
  return {
    objects: copies.size === 0 ? [...objects] : objects.map((o) => copies.get(o) ?? o),
    leaders,
    moved,
  };
}

/**
 * Whether sheet `kind` prints an object: its model layer (a Demo object's is `demo`) is one of the row's visible
 * layers (sheet-layers.ts), so only the symbols a sheet shows are stacked together. `custom` is a Custom sheet's layers.
 */
export function sheetShowsObject(
  kind: SheetKind,
  custom: readonly ModelLayer[] = [],
): (object: { id: string; type: string; data: unknown }) => boolean {
  const visible = new Set(sheetLayerRow(kind, custom).visible);
  return (object) => {
    const layer = modelLayerOf({ ...object, schema_version: 0 } as StoredObject, []);
    return layer !== null && visible.has(layer);
  };
}
