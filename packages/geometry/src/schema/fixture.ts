// EZD-234 Build (Q-0704 03-data-model row 1 "fixture"; 03f Fixtures and appliances; S03 Fixtures; AC-EZD-234-2):
// a plumbing fixture or appliance placed from the Fixtures panel. `center` is the middle of its outline; `axis` is
// the unit direction its width runs along, and its depth runs to the left of `axis` (the front faces the other way).
// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -4, -5; vault/build/assumptions/EZD-2044.md): two wall fixtures, the
// shower head and the shower handle, each placed on its own on a wall. `geometry.hostWallId` names the wall it hangs
// on (null: its wall was deleted, flagged "Not on a wall" as an opening is) and `attributes.height` its mounting
// height above the floor in inches (absent: WALL_FIXTURE_HEIGHTS_IN). Both are optional and the other kinds never
// carry a host, so every stored fixture stays valid and unchanged and the version stays.
// EZD-644 (Q-0789; P-066; vault/build/assumptions/EZD-644.md): the floor drain joins as a kind, with its code data as
// optional fields, absent reading as not given: `outletSize` (inches), `removableStrainer` and `trapSealProtection`.
// An added enum value and optional fields only, so the version stays.
// EZD-1602 (S09 Controls "Product card drag"; 03-data-model.md#Q-0704; vault/build/assumptions/EZD-1602.md): a
// fixture or appliance placed from the catalog links its item in `catalogItemId` (null: none). An optional field,
// absent reading as null, so every stored fixture stays valid and the version stays (migrate.ts rule; as EZD-644).
// EZD-665 (Q-0791; vault/build/assumptions/EZD-665.md Settled "Schema step for phase 58", "Field lists"): the microwave
// and the wall oven join as kinds, with `mount` (microwave only) and `connection` (microwave and wall oven only),
// absent or null reading as not given. A value on any other kind is refused. Added enum values and optional fields
// only, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema, unitVectorSchema } from './common';
import { fixtureMaterialsSchema } from './material-slot';

export const FIXTURE_KINDS = [
  'toilet',
  'lavatory',
  'tub',
  'shower_prefab',
  'sink',
  'cooktop',
  'range',
  'hood',
  'refrigerator',
  'dishwasher',
  'disposal',
  'washer',
  'dryer',
  'water_heater',
  'shower_head',
  'shower_handle',
  'floor_drain',
  'microwave',
  'wall_oven',
] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];

// EZD-2044: the kinds that hang on a wall, and their starting mounting heights in inches above the floor.
export const WALL_FIXTURE_KINDS = ['shower_head', 'shower_handle'] as const;
export type WallFixtureKind = (typeof WALL_FIXTURE_KINDS)[number];
export const WALL_FIXTURE_HEIGHTS_IN: Readonly<Record<WallFixtureKind, number>> = {
  shower_head: 80,
  shower_handle: 48,
};
export const isWallFixtureKind = (kind: string): kind is WallFixtureKind =>
  (WALL_FIXTURE_KINDS as readonly string[]).includes(kind);

export const TRAP_SEAL_PROTECTIONS = ['trap_primer', 'barrier_device', 'none'] as const;
export type TrapSealProtection = (typeof TRAP_SEAL_PROTECTIONS)[number];

// EZD-665: how a microwave is mounted, and how a microwave or wall oven is wired.
export const MICROWAVE_MOUNTS = ['over_range', 'countertop', 'built_in', 'drawer'] as const;
export type MicrowaveMount = (typeof MICROWAVE_MOUNTS)[number];
export const APPLIANCE_CONNECTIONS = ['hardwired', 'cord'] as const;
export type ApplianceConnection = (typeof APPLIANCE_CONNECTIONS)[number];
export const CONNECTION_FIXTURE_KINDS = ['microwave', 'wall_oven'] as const satisfies readonly FixtureKind[];

const given = (v: unknown): boolean => v !== undefined && v !== null;

export const fixtureDataSchema = z
  .strictObject({
    geometry: z.strictObject({
      center: pointSchema,
      axis: unitVectorSchema,
      hostWallId: z.optional(z.nullable(z.uuid())),
    }),
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject({
      kind: z.enum(FIXTURE_KINDS),
      width: z.number().check(z.positive()),
      depth: z.number().check(z.positive()),
      height: z.optional(z.number().check(z.positive())),
      outletSize: z.optional(z.nullable(z.number().check(z.positive()))),
      removableStrainer: z.optional(z.nullable(z.boolean())),
      trapSealProtection: z.optional(z.nullable(z.enum(TRAP_SEAL_PROTECTIONS))),
      catalogItemId: z.optional(z.nullable(z.uuid())),
      mount: z.optional(z.nullable(z.enum(MICROWAVE_MOUNTS))),
      connection: z.optional(z.nullable(z.enum(APPLIANCE_CONNECTIONS))),
      // EZD-3121 (material-slot.ts): the body slot of a fixture or appliance.
      materials: fixtureMaterialsSchema,
    }),
  })
  .check(
    z.refine((d) => {
      const wall = isWallFixtureKind(d.attributes.kind);
      // A wall fixture always names its host (null when flagged); the other kinds have neither field.
      return wall
        ? d.geometry.hostWallId !== undefined
        : d.geometry.hostWallId === undefined && d.attributes.height === undefined;
    }),
    // EZD-665: a mount only on a microwave, a connection only on a microwave or wall oven.
    z.refine((d) => {
      const kind = d.attributes.kind;
      if (given(d.attributes.mount) && kind !== 'microwave') return false;
      const wired = (CONNECTION_FIXTURE_KINDS as readonly string[]).includes(kind);
      return wired || !given(d.attributes.connection);
    }),
  );
export type FixtureData = z.infer<typeof fixtureDataSchema>;
