// EZD-743 (AC-EZD-743-1, -2; Q-0780 "Duct runs are drawn with EZD-743"; R-012 recommendation 5; vault/build/assumptions
// EZD-743 Settled "Duct run data, drawing and wording"): one duct run on the Mechanical layer.
// - `geometry.points`: the run's corners in order, model inches, two or more (straight segments between them).
// - `attributes.kind`: a supply or a return run.
// - `attributes.size`: a round duct's diameter, or a rectangular duct's width x height, in inches.
// - `attributes.startId`, `attributes.endId`: the hvac object (equipment or register) at each end, or null for an end
//   on none. An end follows its hvac object when that moves (`ductRunFollow`).
// No sizing or air-flow check (Q-0780). A new type, so the schema version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema, type Point } from './common';

export const DUCT_RUN_KINDS = ['supply', 'return'] as const;
export type DuctRunKind = (typeof DUCT_RUN_KINDS)[number];

export const DUCT_SHAPES = ['round', 'rectangular'] as const;
export type DuctShape = (typeof DUCT_SHAPES)[number];

const positive = z.number().check(z.positive());

export const ductSizeSchema = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('round'), diameter: positive }),
  z.strictObject({ shape: z.literal('rectangular'), width: positive, height: positive }),
]);
export type DuctSize = z.infer<typeof ductSizeSchema>;

export const ductRunDataSchema = z.strictObject({
  geometry: z.strictObject({ points: z.array(pointSchema).check(z.minLength(2)) }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    kind: z.enum(DUCT_RUN_KINDS),
    size: ductSizeSchema,
    startId: z.nullable(z.uuid()),
    endId: z.nullable(z.uuid()),
  }),
});
export type DuctRunData = z.infer<typeof ductRunDataSchema>;

/** The width the run is drawn at on plan: a round duct's diameter, a rectangular duct's width. */
export const ductPlanWidth = (size: DuctSize): number =>
  size.shape === 'round' ? size.diameter : size.width;

const inches = (n: number): string => `${Number(n.toFixed(2))}"`;

/** The size label: `8"Ø` for a round duct, `14"x8"` for a rectangular one (vault/build/assumptions EZD-743). */
export const ductSizeLabel = (size: DuctSize): string =>
  size.shape === 'round' ? `${inches(size.diameter)}Ø` : `${inches(size.width)}x${inches(size.height)}`;

/**
 * The runs whose ends follow moved hvac objects. `moved` maps a lower-cased hvac id to how far its centre moved; each
 * run with its start or end on a moved object gets that end point shifted by the same amount. Runs in `skip`
 * (lower-cased ids, e.g. runs moved themselves) and runs with no moved end are left out.
 */
export function ductRunFollow<T extends { id: string; data: DuctRunData }>(
  runs: readonly T[],
  moved: ReadonlyMap<string, Point>,
  skip: ReadonlySet<string> = new Set(),
): T[] {
  const out: T[] = [];
  for (const run of runs) {
    if (skip.has(run.id.toLowerCase())) continue;
    const a = run.data.attributes;
    const ds = a.startId === null ? undefined : moved.get(a.startId.toLowerCase());
    const de = a.endId === null ? undefined : moved.get(a.endId.toLowerCase());
    if (ds === undefined && de === undefined) continue;
    const pts = run.data.geometry.points.map((p) => ({ x: p.x, y: p.y }));
    const last = pts.length - 1;
    if (ds !== undefined) pts[0] = { x: pts[0]!.x + ds.x, y: pts[0]!.y + ds.y };
    if (de !== undefined) pts[last] = { x: pts[last]!.x + de.x, y: pts[last]!.y + de.y };
    out.push({ ...run, data: { ...run.data, geometry: { ...run.data.geometry, points: pts } } });
  }
  return out;
}
