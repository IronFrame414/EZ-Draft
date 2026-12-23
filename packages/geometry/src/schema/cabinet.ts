// EZD-402 (03f Objects inside model_json "Cabinets as individual boxes"; S04 Data shown; AC-EZD-402-1;
// vault/build/assumptions.md EZD-402): the cabinet objects. A run is the ordered list of what stands along one wall
// in two rows, base and upper; each box, filler, panel, corner treatment and open shelf is its own object and its
// place in the run is its place in that list. Trim (toe kick, light rail, crown, valance) runs along a run's row.
// Lengths are decimal inches and are never rounded (03g); widths outside the 3" steps are custom boxes (S04
// Validation, Round 3).
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema, unitVectorSchema } from './common';
import { cabinetBoxMaterialsSchema, counterMaterialsSchema } from './material-slot';

// A run is small; the cap keeps one stored object bounded (as group.ts).
export const CABINET_RUN_ROW_MAX = 200;
export const CABINET_CODE_MAX = 32;
export const CABINET_RUN_NAME_MAX = 80;
export const CABINET_FINISH_MAX = 120;

// S04 Data shown "type (base, wall, tall, vanity, sink base, drawer base, corner/blind, appliance panel)".
export const CABINET_BOX_TYPES = [
  'base',
  'wall',
  'tall',
  'vanity',
  'sink_base',
  'drawer_base',
  'corner_blind',
  'appliance_panel',
] as const;
export type CabinetBoxType = (typeof CABINET_BOX_TYPES)[number];

// S04 Face > Layout ("False drawer + 2 doors; 2 doors; Drawer + 2 doors", options depend on box type) plus the
// one-door, drawer-stack, open and panel faces the library rows need (assumptions.md EZD-402).
export const CABINET_FACE_LAYOUTS = [
  'door_1',
  'doors_2',
  'drawer_door_1',
  'drawer_doors_2',
  'false_drawer_door_1',
  'false_drawer_doors_2',
  'drawers_2',
  'drawers_3',
  'drawers_4',
  'open',
  'panel',
] as const;
export type CabinetFaceLayout = (typeof CABINET_FACE_LAYOUTS)[number];

// S04 Face > Hinges: Left / Pair / Right; a face with no door has none.
export const CABINET_HINGE_SIDES = ['left', 'pair', 'right', 'none'] as const;
export type CabinetHingeSide = (typeof CABINET_HINGE_SIDES)[number];

// S04 Face > Finished ends: None / Left / Right / Both.
export const CABINET_FINISHED_ENDS = ['none', 'left', 'right', 'both'] as const;
export type CabinetFinishedEnds = (typeof CABINET_FINISHED_ENDS)[number];

export const CABINET_PANEL_KINDS = ['end', 'decorative'] as const;
export type CabinetPanelKind = (typeof CABINET_PANEL_KINDS)[number];

export const CABINET_TRIM_KINDS = ['toe_kick', 'light_rail', 'crown', 'valance'] as const;
export type CabinetTrimKind = (typeof CABINET_TRIM_KINDS)[number];

export const CABINET_CORNER_KINDS = [
  'lazy_susan',
  'diagonal',
  'corner_filler',
  'dead_corner',
] as const;
export type CabinetCornerKind = (typeof CABINET_CORNER_KINDS)[number];

export const CABINET_ROWS = ['base', 'upper'] as const;
export type CabinetRow = (typeof CABINET_ROWS)[number];

const length = z.number().check(z.positive());
const codeSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(CABINET_CODE_MAX));
const catalogItemIdSchema = z.nullable(z.uuid());
const finishSchema = z.nullable(z.string().check(z.maxLength(CABINET_FINISH_MAX)));
const size = { width: length, depth: length, height: length };

// EZD-3006 (2.5D build spec "Model data > Cabinet": host, offset, group, heightOverride, counter; audit decision 8
// "Only test data"): a run member may carry its own place, a host and an offset. A wall host names the wall and the
// face it stands on, 'left' or 'right' walking the wall from start to end (as ElevationSide), so a wall between two
// rooms carries cabinets on both faces; a run host is an island or peninsula run. `offset` is inches from the wall's
// start along its inside-face line to the member's near edge. Optional under version 9: a member with no geometry
// stands in its run's list as before (run start, axis and order).
export const CABINET_HOST_SIDES = ['left', 'right'] as const;
export type CabinetHostSide = (typeof CABINET_HOST_SIDES)[number];

export const cabinetHostSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('wall'), wallId: z.uuid(), side: z.enum(CABINET_HOST_SIDES) }),
  z.strictObject({ kind: z.literal('run'), runId: z.uuid() }),
]);
export type CabinetHost = z.infer<typeof cabinetHostSchema>;

// EZD-3007 (2.5D build spec "Model data > Island or peninsula run"; AC-EZD-3007-3; assumptions/EZD-3007.md): a member
// hosted on a run may carry its own plan place: `position` is the centre of its footprint in plan, `rotation` the
// degrees counter-clockwise from +x that its width runs along, its front on that direction's left (a run's front side).
// Optional under version 9; a wall-hosted member's place comes from its wall and offset, so both are refused there.
export const CABINET_ROTATION_MAX = 360;

export const cabinetMemberGeometrySchema = z
  .strictObject({
    host: cabinetHostSchema,
    offset: z.number().check(z.gte(0)),
    position: z.optional(pointSchema),
    rotation: z.optional(z.number().check(z.gte(0), z.lt(CABINET_ROTATION_MAX))),
  })
  .check(
    z.refine(
      (g) => g.host.kind !== 'wall' || (g.position === undefined && g.rotation === undefined),
    ),
  );
export type CabinetMemberGeometry = z.infer<typeof cabinetMemberGeometrySchema>;

const member = <A extends z.core.$ZodLooseShape>(attributes: A) =>
  z.strictObject({
    geometry: z.optional(cabinetMemberGeometrySchema),
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject(attributes),
  });

// EZD-3006 (spec "Model data > Cabinet" group "From the catalog"): which row family a box belongs to. Absent reads
// 'base' in a run's base row and 'wall' in its upper row (cabinets/hosting.ts cabinetGroup).
export const CABINET_GROUPS = ['base', 'wall', 'tall', 'appliance'] as const;
export type CabinetGroup = (typeof CABINET_GROUPS)[number];

export const cabinetBoxDataSchema = member({
  code: codeSchema,
  boxType: z.enum(CABINET_BOX_TYPES),
  ...size,
  faceLayout: z.enum(CABINET_FACE_LAYOUTS),
  hingeSide: z.enum(CABINET_HINGE_SIDES),
  finishedEnds: z.enum(CABINET_FINISHED_ENDS),
  catalogItemId: catalogItemIdSchema,
  finish: finishSchema,
  // EZD-3006: optional under version 9. `counter`: the box carries countertop. `heightOverride`: a base box's own
  // height instead of the wall's, a wall box's own top instead of the wall's; null or absent uses the wall's.
  group: z.optional(z.enum(CABINET_GROUPS)),
  counter: z.optional(z.boolean()),
  heightOverride: z.optional(z.nullable(length)),
  // EZD-3121 (material-slot.ts): the box, fronts (doors and drawer fronts), end panels and hardware slots.
  materials: cabinetBoxMaterialsSchema,
});
export type CabinetBoxData = z.infer<typeof cabinetBoxDataSchema>;

// A filler's scribe allowance is how much of its width may be cut off to fit the wall (S04 "Carries a scribe
// allowance"); it cannot be more than the filler is wide.
export const cabinetFillerDataSchema = member({
  code: codeSchema,
  ...size,
  scribe: z.number().check(z.gte(0)),
  catalogItemId: catalogItemIdSchema,
  finish: finishSchema,
}).check(z.refine((d) => d.attributes.scribe <= d.attributes.width));
export type CabinetFillerData = z.infer<typeof cabinetFillerDataSchema>;

export const cabinetPanelDataSchema = member({
  kind: z.enum(CABINET_PANEL_KINDS),
  code: codeSchema,
  ...size,
  catalogItemId: catalogItemIdSchema,
  finish: finishSchema,
});
export type CabinetPanelData = z.infer<typeof cabinetPanelDataSchema>;

export const cabinetCornerDataSchema = member({
  kind: z.enum(CABINET_CORNER_KINDS),
  code: codeSchema,
  ...size,
  catalogItemId: catalogItemIdSchema,
  finish: finishSchema,
});
export type CabinetCornerData = z.infer<typeof cabinetCornerDataSchema>;

export const cabinetShelfDataSchema = member({
  code: codeSchema,
  ...size,
  shelfCount: z.int().check(z.gte(1), z.lte(20)),
  catalogItemId: catalogItemIdSchema,
  finish: finishSchema,
});
export type CabinetShelfData = z.infer<typeof cabinetShelfDataSchema>;

// Trim runs the full length of one row of its run; `height` is the trim's own face height.
export const cabinetTrimDataSchema = z.strictObject({
  geometry: z.strictObject({ runId: z.uuid(), row: z.enum(CABINET_ROWS) }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    kind: z.enum(CABINET_TRIM_KINDS),
    height: length,
    catalogItemId: catalogItemIdSchema,
    finish: finishSchema,
  }),
});
export type CabinetTrimData = z.infer<typeof cabinetTrimDataSchema>;

const rowSchema = z.array(z.uuid()).check(z.maxLength(CABINET_RUN_ROW_MAX));

// EZD-3007 (2.5D build spec "Model data > Island or peninsula run"; audit "Island and peninsula runs with base height,
// overhang, attached wall"; AC-EZD-3007-1/-2): what a run is. Absent reads 'island' when the run has no host wall,
// else 'wall' (cabinets/hosting.ts cabinetRunKind). `baseHeight` is inches to the top of the run's base boxes; absent
// reads the project's island_base_height. `overhang` is the counter overhang past the boxes on each side in inches,
// in the run's frame (front is the axis's left); absent reads 0 on every side. `attachedWallId` is the wall a
// peninsula's end meets, and only a peninsula carries one. All optional under version 9.
export const CABINET_RUN_KINDS = ['wall', 'island', 'peninsula'] as const;
export type CabinetRunKind = (typeof CABINET_RUN_KINDS)[number];

const overhangSide = z.number().check(z.gte(0));
export const cabinetRunOverhangSchema = z.strictObject({
  front: overhangSide,
  back: overhangSide,
  left: overhangSide,
  right: overhangSide,
});
export type CabinetRunOverhang = z.infer<typeof cabinetRunOverhangSchema>;

// The kind a run reads as: its own, or 'island' off every wall and 'wall' on one.
export const effectiveCabinetRunKind = (
  kind: CabinetRunKind | undefined,
  hostWallId: string | null,
): CabinetRunKind => kind ?? (hostWallId === null ? 'island' : 'wall');

// `start` is the run's left end at the wall face; the run goes along `axis`. A run off every wall has no host.
// An id appears at most once across both rows.
export const cabinetRunDataSchema = z
  .strictObject({
    geometry: z.strictObject({
      hostWallId: z.nullable(z.uuid()),
      start: pointSchema,
      axis: unitVectorSchema,
    }),
    level: levelSchema,
    attributes: z.strictObject({
      name: z.string().check(z.trim(), z.minLength(1), z.maxLength(CABINET_RUN_NAME_MAX)),
      base: rowSchema,
      upper: rowSchema,
      kind: z.optional(z.enum(CABINET_RUN_KINDS)),
      baseHeight: z.optional(length),
      overhang: z.optional(cabinetRunOverhangSchema),
      attachedWallId: z.optional(z.uuid()),
      // EZD-3121 (material-slot.ts): the counter slot of the counter runs over this run's boxes.
      materials: counterMaterialsSchema,
    }),
  })
  .check(
    z.refine((d) => {
      const ids = [...d.attributes.base, ...d.attributes.upper].map((id) => id.toLowerCase());
      return new Set(ids).size === ids.length;
    }),
    z.refine(
      (d) =>
        d.attributes.attachedWallId === undefined ||
        effectiveCabinetRunKind(d.attributes.kind, d.geometry.hostWallId) === 'peninsula',
    ),
  );
export type CabinetRunData = z.infer<typeof cabinetRunDataSchema>;
