// EZD-644 (Q-0789; 03f; vault/build/assumptions/EZD-644.md "Fields of the new types"; P-009, P-098): a valve,
// regulator or backflow device, a point on the Plumbing layer. `serves` is what a backflow device protects (potable
// or irrigation); every other kind has none, as an opening that is not a door has no swing. A new type, so the
// version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema } from './common';

export const VALVE_KINDS = [
  'rpz',
  'double_check',
  'pvb',
  'avb',
  'mixing',
  'gas_regulator',
  'backwater',
  'aav',
] as const;
export type ValveKind = (typeof VALVE_KINDS)[number];
export const BACKFLOW_VALVE_KINDS = [
  'rpz',
  'double_check',
  'pvb',
  'avb',
] as const satisfies readonly ValveKind[];
export const VALVE_SERVES = ['potable', 'irrigation'] as const;
export type ValveServes = (typeof VALVE_SERVES)[number];
export const isBackflowValveKind = (kind: string): boolean =>
  (BACKFLOW_VALVE_KINDS as readonly string[]).includes(kind);

export const valveDataSchema = z
  .strictObject({
    geometry: z.strictObject({ point: pointSchema }),
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject({
      kind: z.enum(VALVE_KINDS),
      serves: z.nullable(z.enum(VALVE_SERVES)),
    }),
  })
  .check(
    z.refine((d) => isBackflowValveKind(d.attributes.kind) === (d.attributes.serves !== null)),
  );
export type ValveData = z.infer<typeof valveDataSchema>;
