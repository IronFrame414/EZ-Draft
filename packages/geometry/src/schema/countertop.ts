// EZD-411 (03c countertop_piece, countertop_edge; 03f "Countertop pieces, seams, cutouts"; 09f Countertop rules;
// S04b Data shown; AC-EZD-411-1; vault/build/assumptions.md EZD-411): one countertop piece is one object in the
// model. Its outline is the top as cut, overhangs included (board S04b: island cabinets 73 1/2 x 24 make a
// 76 1/2 x 37 1/2 top). Its edges are held inside the piece, one per outline side: edge i runs from outline[i] to
// outline[(i + 1) % n], so 03c's piece_id and segment are the piece and the edge's place in the list. Lengths are
// decimal inches and are never rounded (03g).
import * as z from 'zod/mini';
import {
  levelSchema,
  objectStatusSchema,
  pointSchema,
  polygonSchema,
  unitVectorSchema,
} from './common';
import { counterMaterialsSchema } from './material-slot';

// A piece is a handful of sides; the cap keeps one stored object bounded (as group.ts).
export const COUNTERTOP_OUTLINE_MAX = 200;
export const COUNTERTOP_NAME_MAX = 80;

// 03c countertop_edge kind. A wall edge stands against a wall and takes backsplash; every other kind is an exposed
// edge, where the edge profile applies (09f; S04b "Edge profile ... Applied to exposed edges only").
export const COUNTERTOP_EDGE_KINDS = ['exposed', 'wall', 'seating', 'flush'] as const;
export type CountertopEdgeKind = (typeof COUNTERTOP_EDGE_KINDS)[number];

// Pieces are lettered A, B, C ... (03c "label (A/B…)"); past Z the letters double (AA, AB ...).
export const COUNTERTOP_LABEL_PATTERN = /^[A-Z]{1,2}$/;

// EZD-413 (S04b "Seam ... seam drawn red dashed", footer "pieces, seams"; vault/build/assumptions.md EZD-413): an
// edge made by a seam carries the seam's id; both pieces either side of the seam hold the same id, so a seam counts
// and draws once. A seam edge is a joint: kind wall, no overhang, no splash, no profile.
export const COUNTERTOP_CUTOUT_KINDS = ['sink', 'cooktop'] as const;
export type CountertopCutoutKind = (typeof COUNTERTOP_CUTOUT_KINDS)[number];
export const COUNTERTOP_CUTOUTS_MAX = 20;

// `overhang` is how far the edge stands past the cabinet face below it (0 for flush and wall edges);
// `backsplashHeight` is set only on a wall edge (null there means no splash); `profileId` is the edge profile
// picked from the library, never on a wall edge.
export const countertopEdgeSchema = z
  .strictObject({
    kind: z.enum(COUNTERTOP_EDGE_KINDS),
    overhang: z.number().check(z.gte(0)),
    backsplashHeight: z.nullable(z.number().check(z.gte(0))),
    profileId: z.nullable(z.uuid()),
    seamId: z.optional(z.uuid()),
  })
  .check(
    z.refine((e) => e.kind === 'wall' || e.backsplashHeight === null),
    z.refine((e) => e.kind !== 'wall' || e.profileId === null),
    z.refine((e) => e.seamId === undefined || (e.kind === 'wall' && e.backsplashHeight === null)),
  );
export type CountertopEdge = z.infer<typeof countertopEdgeSchema>;

// EZD-413 (03f "Countertop pieces, seams, cutouts (sink, cooktop)"; S04b "Cutout | Place a sink or cooktop cutout";
// vault/build/assumptions.md EZD-413): a rectangular hole in the top. `center` is its middle; `axis` the unit
// direction its width runs along, its depth square to it. `fixtureId` is the sink or cooktop it was placed over
// (null when placed on a bare top); EZD-1602 reads that fixture's catalog cutout size.
export const countertopCutoutSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(COUNTERTOP_CUTOUT_KINDS),
  center: pointSchema,
  axis: unitVectorSchema,
  width: z.number().check(z.positive()),
  depth: z.number().check(z.positive()),
  fixtureId: z.nullable(z.uuid()),
});
export type CountertopCutout = z.infer<typeof countertopCutoutSchema>;

// EZD-416 (S04b Material tab "behind-range splash"; vault/build/assumptions.md EZD-416).
export const COUNTERTOP_BEHIND_RANGE = ['splash', 'full_height'] as const;
export type CountertopBehindRange = (typeof COUNTERTOP_BEHIND_RANGE)[number];

// EZD-415: the deepest seating overhang past the company limit, the steel brackets it needs and the spacing they
// were counted at (both null while Defaults → Countertops Bracket spacing is Not set).
export const countertopSupportSchema = z
  .strictObject({
    overhang: z.number().check(z.positive()),
    brackets: z.nullable(z.int().check(z.positive(), z.lte(10000))),
    spacing: z.nullable(z.number().check(z.positive())),
  })
  .check(z.refine((s) => (s.brackets === null) === (s.spacing === null)));
export type CountertopSupportData = z.infer<typeof countertopSupportSchema>;

export const countertopPieceDataSchema = z
  .strictObject({
    geometry: z.strictObject({
      outline: polygonSchema.check(z.maxLength(COUNTERTOP_OUTLINE_MAX)),
    }),
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject({
      label: z.string().check(z.regex(COUNTERTOP_LABEL_PATTERN)),
      name: z.string().check(z.trim(), z.maxLength(COUNTERTOP_NAME_MAX)),
      materialItemId: z.nullable(z.uuid()),
      thickness: z.number().check(z.positive()),
      edges: z.array(countertopEdgeSchema).check(z.maxLength(COUNTERTOP_OUTLINE_MAX)),
      // EZD-413: absent on pieces saved before cutouts existed; read as none.
      cutouts: z.optional(
        z.array(countertopCutoutSchema).check(z.maxLength(COUNTERTOP_CUTOUTS_MAX)),
      ),
      // EZD-416 (S04b "Behind range row | Edit behind-range splash"): the splash behind the range, the backsplash
      // height or full height. Absent on pieces saved before it; read as the backsplash height.
      behindRange: z.optional(z.enum(COUNTERTOP_BEHIND_RANGE)),
      // EZD-415 (S04b Support notice; phase-04 EZD-415 "stores a support requirement on the piece"): the seating
      // support the top needs, written with each overhang change (countertops/support.ts). Absent or null = none.
      // EZD-814 makes the detail and its brackets from it.
      support: z.optional(z.nullable(countertopSupportSchema)),
      // EZD-814 (S04b Support notice "Open detail"; vault/build/assumptions/EZD-814.md Settled "Which detail the support
      // brackets go to"): the project detail holding the top's steel brackets, made when the top first needs support.
      // Absent or null = none yet.
      supportDetailId: z.optional(z.nullable(z.uuid())),
      // EZD-3121 (material-slot.ts): the counter slot; empty reads materialItemId.
      materials: counterMaterialsSchema,
    }),
  })
  .check(
    z.refine((d) => d.attributes.edges.length === d.geometry.outline.length),
    z.refine((d) => d.geometry.outline.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))),
  );
export type CountertopPieceData = z.infer<typeof countertopPieceDataSchema>;
