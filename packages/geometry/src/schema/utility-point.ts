// EZD-234 Build (Q-0704 03-data-model row 1 "utility_point"; 09-calculations Q-0704 "Electric utility points take
// 120 or 240 V (09b:35) and positive amps"; AC-EZD-234-3): where an appliance's line arrives. Volts and amps are set
// only for electric (refined as opening.ts); `servesObjectId` names one fixture or is null, and an id that names no
// live fixture reads as no appliance.
// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on"): an electric
// point may name the circuit it is on and its protection, as EZD-601 gave devices; the appliance it serves is on that
// circuit. Both optional and only on an electric point, so every stored object stays valid and the version stays.
// EZD-3034 (2.5D build spec "Model data > Device and fixture" sourceCabinetId "Set when an appliance or cabinet creates
// the item"): the appliance whose placing created the point; absent or null reads as made by hand. Optional on every
// kind, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema } from './common';
import { circuitProtectionSchema } from './electrical';

export const UTILITY_KINDS = ['electric', 'gas', 'water', 'drain'] as const;
export type UtilityKind = (typeof UTILITY_KINDS)[number];
export const UTILITY_VOLTS = [120, 240] as const;

export const utilityPointDataSchema = z
  .strictObject({
    geometry: z.strictObject({ point: pointSchema }),
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject({
      kind: z.enum(UTILITY_KINDS),
      volts: z.nullable(z.union([z.literal(120), z.literal(240)])),
      amps: z.nullable(z.number().check(z.positive())),
      servesObjectId: z.nullable(z.uuid()),
      circuit: z.optional(z.nullable(z.uuid())),
      protection: z.optional(z.nullable(circuitProtectionSchema)),
      sourceCabinetId: z.optional(z.nullable(z.uuid())),
    }),
  })
  .check(
    z.refine((d) => {
      const a = d.attributes;
      return a.kind === 'electric'
        ? a.volts !== null && a.amps !== null
        : a.volts === null && a.amps === null && (a.circuit ?? null) === null && (a.protection ?? null) === null;
    }),
  );
export type UtilityPointData = z.infer<typeof utilityPointDataSchema>;
