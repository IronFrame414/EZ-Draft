// EZD-234 Build (Q-0704 03-data-model row 2; 03f Existing-condition pins Rounds 1-2; phase-02.md EZD-229): the
// existing-detail types under the names later phases extend, so those phases only add enum values.
// - hvac: supply or return register (EZD-512 adds exhaust fan), a rectangle like a fixture.
//   EZD-731 (AC-EZD-731-1; phase-07 EZD-731; vault/research/R-012.md recommendation 5; Q-0763): the mechanical
//   equipment, air handler and condenser, join as kinds; added enum values only, so the version stays.
// - device: the electrical device type (EZD-507, 03f:13); phase 10 has the detectors only (R3-126).
// - access: attic hatch (EZD-507 adds access panel), a rectangle like a fixture.
// - soffit: a polygon; `dropHeight` is measured down from the room's ceiling height.
// - chase: a polygon.
// EZD-507 (S05 Controls "Recessed light", "Ceiling fan", "Smoke or CO detector", "Speaker or low voltage", "Access
// panel", "Fixture type tag edit"; 03f:13 "lights (type tag), fans, detectors, low voltage (... speakers, cameras,
// Wi-Fi APs)"; Q-0704 03-data-model row 2 "EZD-507 adds access_panel"): the ceiling devices join `device` as kinds,
// with the optional fixture type fields (type tag, lumens, color temperature, trim, catalog item); the access panel
// joins `access`. Added enum values and optional fields only, so every stored object stays valid and the version
// stays.
import * as z from 'zod/mini';
import {
  levelSchema,
  objectStatusSchema,
  pointSchema,
  polygonSchema,
  unitVectorSchema,
} from './common';
import { circuitProtectionSchema } from './electrical';
import { deviceHostSchema } from './device-host';
import { isLightDeviceKind, lightMaterialsSchema, soffitMaterialsSchema } from './material-slot';

const rectGeometry = z.strictObject({ center: pointSchema, axis: unitVectorSchema });

// EZD-512 (S05 Controls "HVAC diffuser or return: Places supply diffuser, return or exhaust fan"; Q-0780; vault/build/
// assumptions/EZD-512.md "HVAC kinds, sizes, RCP versus plan"): the exhaust fan joins as a kind, and `mount` says
// whether the item sits in the ceiling (placed on the RCP, drawn there and on A6.0) or on the plan (a floor or wall
// register of the mechanical plan). `mount` is optional and a missing one reads as `plan`, so every stored register
// keeps its meaning (it migrates to `plan`) and the version stays.
// EZD-644 (Q-0789; G-007, G-087, M-098, NE4-076; vault/build/assumptions/EZD-644.md "hvac fuel values"): the
// fuel-burning appliances, heaters, the sauna heater and the standby generator join as kinds, with their code data as
// optional fields, absent reading as not given: `fuel`, `inputBtuh`, `condensing`, `outdoor`, `directVent`, a
// generator's `kw` and `transfer`, and `ventTerminal`, a point on an exterior wall (`hostWallId` null: its wall was
// deleted). Added enum values and optional fields only, so every stored object stays valid and the version stays.
export const HVAC_KINDS = [
  'supply',
  'return',
  'air_handler',
  'condenser',
  'exhaust_fan',
  'gas_furnace',
  'oil_furnace',
  'boiler',
  'gas_wall_furnace',
  'oil_wall_furnace',
  'unvented_gas_heater',
  'gas_unit_heater',
  'infrared_heater',
  'solid_fuel_stove',
  'fireplace_stove',
  'sauna_heater',
  'generator',
] as const;
export type HvacKind = (typeof HVAC_KINDS)[number];
export const HVAC_MOUNTS = ['ceiling', 'plan'] as const;
export type HvacMount = (typeof HVAC_MOUNTS)[number];
/** EZD-512: the HVAC kinds the ceiling's HVAC tool places. */
export const CEILING_HVAC_KINDS = ['supply', 'return', 'exhaust_fan'] as const;
export type CeilingHvacKind = (typeof CEILING_HVAC_KINDS)[number];
export const HVAC_FUELS = [
  'natural_gas',
  'lp',
  'oil',
  'wood',
  'pellet',
  'electric',
  'diesel',
] as const;
export type HvacFuel = (typeof HVAC_FUELS)[number];
const GAS_FUELS = ['natural_gas', 'lp'] as const satisfies readonly HvacFuel[];
/** EZD-644: the fuels a kind takes; a kind not listed takes any fuel. */
export const HVAC_KIND_FUELS: Readonly<Partial<Record<HvacKind, readonly HvacFuel[]>>> = {
  gas_furnace: GAS_FUELS,
  gas_wall_furnace: GAS_FUELS,
  unvented_gas_heater: GAS_FUELS,
  gas_unit_heater: GAS_FUELS,
  sauna_heater: ['electric', 'natural_gas', 'lp'],
  solid_fuel_stove: ['wood', 'pellet'],
  generator: ['natural_gas', 'lp', 'diesel'],
};
export const GENERATOR_TRANSFERS = ['manual', 'automatic'] as const;
export type GeneratorTransfer = (typeof GENERATOR_TRANSFERS)[number];
export const hvacDataSchema = z
  .strictObject({
    geometry: rectGeometry,
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject({
      kind: z.enum(HVAC_KINDS),
      width: z.number().check(z.positive()),
      depth: z.number().check(z.positive()),
      mount: z.optional(z.enum(HVAC_MOUNTS)),
      fuel: z.optional(z.nullable(z.enum(HVAC_FUELS))),
      inputBtuh: z.optional(z.nullable(z.number().check(z.positive()))),
      condensing: z.optional(z.nullable(z.boolean())),
      outdoor: z.optional(z.nullable(z.boolean())),
      directVent: z.optional(z.nullable(z.boolean())),
      kw: z.optional(z.nullable(z.number().check(z.positive()))),
      transfer: z.optional(z.nullable(z.enum(GENERATOR_TRANSFERS))),
      ventTerminal: z.optional(
        z.nullable(z.strictObject({ point: pointSchema, hostWallId: z.nullable(z.uuid()) })),
      ),
    }),
  })
  .check(
    z.refine((d) => {
      const fuel = d.attributes.fuel;
      const allowed = HVAC_KIND_FUELS[d.attributes.kind];
      return fuel === undefined || fuel === null || allowed === undefined || allowed.includes(fuel);
    }),
  );
export type HvacData = z.infer<typeof hvacDataSchema>;

export const DEVICE_KINDS = [
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'recessed_light',
  'ceiling_fan',
  'speaker',
  'camera',
  'wifi_ap',
  // EZD-602 (S06 Controls "Device toolbar: Receptacle ... type (duplex, 240V)", "Switch: Places single, 3-way, dimmer
  // switches", "Low voltage: Places data, TV, doorbell, speakers"; 03f:13; vault/build/assumptions.md EZD-602): the
  // wall devices of the electrical plan, one kind per toolbar choice as EZD-507 split the detectors. Added enum
  // values only, so every stored object stays valid and the version stays.
  'receptacle_duplex',
  'receptacle_240v',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
  'data',
  'tv',
  'doorbell',
  // EZD-665 (Q-0791; vault/build/assumptions/EZD-665.md Settled "EV charger and disconnect as device kinds"): the EV
  // charger and the A/C and appliance disconnect, placed from the S06 device toolbar. Added enum values only.
  'ev_charger',
  'disconnect',
  // EZD-3009 (2.5D build spec "Model data > Device and fixture" type row "Receptacle, GFCI, dedicated, switch, 3-way,
  // dimmer, sconce, recessed, pendant, ceiling fixture, fan, ice maker box"; audit decision "Devices (reversal 3)"
  // "Floor receptacles and similar are floor-hosted types"): the new kinds. Their discipline and the hosts each may
  // take are in electrical/device-kinds.ts. Added enum values only, so the version stays.
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_floor',
  'wall_sconce',
  'pendant',
  'ice_maker_box',
] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

// EZD-665 (Settled "Field lists": NE4-087 to NE4-095, NE4-067): the EV charger's and the disconnect's fields. Every
// one is optional and nullable, absent or null reading as not given; a value on any other kind is refused.
export const EV_CONNECTIONS = ['hardwired', 'receptacle'] as const;
export type EvConnection = (typeof EV_CONNECTIONS)[number];
export const EV_RECEPTACLE_RATINGS = ['125v_15a', '125v_20a', '250v_30a', '250v_50a', 'other'] as const;
export type EvReceptacleRating = (typeof EV_RECEPTACLE_RATINGS)[number];
export const EV_VOLTS = [120, 240] as const;
export const EV_LOAD_MANAGEMENT = ['none', 'ems', 'adjustable_setting'] as const;
export type EvLoadManagement = (typeof EV_LOAD_MANAGEMENT)[number];
export const EV_CHARGER_FIELDS = [
  'connection',
  'receptacleRating',
  'volts',
  'outputAmps',
  'loadManagement',
  'holsterHeight',
  'inUseCover',
] as const;
export const DISCONNECT_FIELDS = ['servesObjectId', 'lockable'] as const;
// EZD-507: the kinds that carry a fixture type (S05 "Fixture type tag edit ... on a light"; board S05Ceiling fixture
// schedule "A 4" can", "F Fan 52""; vault/build/assumptions.md EZD-507).
export const FIXTURE_TYPE_DEVICE_KINDS = [
  'recessed_light',
  'ceiling_fan',
] as const satisfies readonly DeviceKind[];
/** EZD-515: a fan with no blade span set reads as 52" (board S05Ceiling "F Fan 52""). */
export const DEFAULT_FAN_BLADE_SPAN_IN = 52;
export const deviceDataSchema = z.strictObject({
  // EZD-3008 (device-host.ts): an optional host. Absent reads as a free plan point, as before. The point stays on
  // every device so every reader keeps working; EZD-3013 works it out for wall and run-side devices. Optional, so
  // every stored device stays valid and the version stays.
  // EZD-3013 (audit reversal 3; vault/build/assumptions/EZD-3013.md): the point is optional. A wall or run-side
  // device need store none; its plan point is worked out from its host (electrical/device-place.ts devicePlanPoint),
  // and a point stored on one is not read. A floor, ceiling or unhosted device must have one (the refine below).
  geometry: z.strictObject({ point: z.optional(pointSchema), host: z.optional(deviceHostSchema) }),
  status: objectStatusSchema,
  level: levelSchema,
  // EZD-601 (S06 Devices tab "device type, circuit, GFCI/AFCI"; 03f "receptacles (GFCI/AFCI, height, circuit)"):
  // the circuit the device is on and its own protection, both optional so every stored device stays valid and the
  // version stays; absent reads as no circuit and no protection.
  attributes: z.strictObject({
    kind: z.enum(DEVICE_KINDS),
    circuit: z.optional(z.nullable(z.uuid())),
    protection: z.optional(z.nullable(circuitProtectionSchema)),
    // EZD-507: the fixture type; absent reads as not set. Color temperature is in kelvin.
    typeTag: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
    lumens: z.optional(z.nullable(z.int().check(z.positive()))),
    colorTemp: z.optional(z.nullable(z.int().check(z.positive()))),
    trim: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
    catalogItemId: z.optional(z.nullable(z.uuid())),
    // EZD-515 (S05 Validation "Ceiling fan blade clearance"; vault/build/assumptions.md EZD-515): a fan's blade span,
    // tip to tip, in inches; absent reads as DEFAULT_FAN_BLADE_SPAN_IN. Optional, so the version stays.
    bladeSpan: z.optional(z.nullable(z.number().check(z.positive()))),
    // EZD-603 (S06 Controls "Device height note toggle ... Shows a height note (e.g. "MW +66"") on the plan for that
    // device. | Off by default."; R24 #36; 03f:13 "receptacles (GFCI/AFCI, height, circuit)"; vault/build/assumptions.md
    // EZD-603): the per-device note toggle (absent reads as off), the note's optional label ("MW") and the device's
    // height above the floor in inches (to its center). All optional, so every stored device stays valid and the
    // version stays.
    heightNote: z.optional(z.boolean()),
    heightLabel: z.optional(
      z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(16))),
    ),
    height: z.optional(z.nullable(z.number().check(z.positive()))),
    // EZD-605 (S06 Controls "Device toolbar: Switch leg | Draw a switch leg from switch to fixtures (dashed)"; S05
    // Controls "Switching zones ... Zones sync to switch legs on the electrical plan"; vault/build/assumptions.md
    // EZD-605): on a switch, the switching zone it controls. Its switch leg runs to the lights inside that zone, worked
    // out from the outline, so a zone edit is a leg edit. Absent or null: no leg. Optional, so the version stays.
    zone: z.optional(z.nullable(z.uuid())),
    // EZD-665: EV charger only. Output amps and holster height (inches above the floor) are positive numbers.
    connection: z.optional(z.nullable(z.enum(EV_CONNECTIONS))),
    receptacleRating: z.optional(z.nullable(z.enum(EV_RECEPTACLE_RATINGS))),
    volts: z.optional(z.nullable(z.union([z.literal(120), z.literal(240)]))),
    outputAmps: z.optional(z.nullable(z.number().check(z.positive()))),
    loadManagement: z.optional(z.nullable(z.enum(EV_LOAD_MANAGEMENT))),
    holsterHeight: z.optional(z.nullable(z.number().check(z.positive()))),
    inUseCover: z.optional(z.nullable(z.boolean())),
    // EZD-665: disconnect only. The one object it serves; an id that names no object reads as serving nothing
    // (disconnectServes), as a utility point's does.
    servesObjectId: z.optional(z.nullable(z.uuid())),
    lockable: z.optional(z.nullable(z.boolean())),
    // EZD-3008 (2.5D build spec Device table "sourceCabinetId | id or empty | Set when an appliance or cabinet creates
    // the item"): absent or null reads as made by hand. Optional, so the version stays.
    sourceCabinetId: z.optional(z.nullable(z.uuid())),
    // EZD-3121 (material-slot.ts): a light's body slot; refused on a device that is not a light (the refine below).
    materials: lightMaterialsSchema,
  }),
}).check(
  z.refine((d) => {
    const a = d.attributes as Record<string, unknown>;
    const given = (k: string) => a[k] !== undefined && a[k] !== null;
    if (d.attributes.kind !== 'ev_charger' && EV_CHARGER_FIELDS.some(given)) return false;
    if (d.attributes.kind !== 'disconnect' && DISCONNECT_FIELDS.some(given)) return false;
    if (d.attributes.materials !== undefined && !isLightDeviceKind(d.attributes.kind)) return false;
    // EZD-3008: a hosted device may not also carry attributes.height; a wall or run-side device's height is its
    // host's, and a floor or ceiling device has none.
    if (d.geometry.host !== undefined && given('height')) return false;
    // EZD-3013: a floor, ceiling or unhosted device keeps a free plan point, so it must have one.
    const host = d.geometry.host?.kind;
    if (host !== 'wall' && host !== 'run_side' && d.geometry.point === undefined) return false;
    return true;
  }),
);
export type DeviceData = z.infer<typeof deviceDataSchema>;

/**
 * EZD-665: the object a disconnect serves, or null when it is not a disconnect, names nothing, or names an id that is
 * no object in `objects` (ids compared without case, as the code check's sameId).
 */
export function disconnectServes<T extends { id: string }>(
  device: Pick<DeviceData, 'attributes'>,
  objects: readonly T[],
): T | null {
  const id = device.attributes.kind === 'disconnect' ? device.attributes.servesObjectId : null;
  if (id === undefined || id === null) return null;
  const wanted = id.toLowerCase();
  return objects.find((o) => o.id.toLowerCase() === wanted) ?? null;
}

export const ACCESS_KINDS = ['attic_hatch', 'access_panel'] as const;
export type AccessKind = (typeof ACCESS_KINDS)[number];
export const accessDataSchema = z.strictObject({
  geometry: rectGeometry,
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    kind: z.enum(ACCESS_KINDS),
    width: z.number().check(z.positive()),
    depth: z.number().check(z.positive()),
  }),
});
export type AccessData = z.infer<typeof accessDataSchema>;

export const soffitDataSchema = z.strictObject({
  geometry: z.strictObject({ boundary: polygonSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  // EZD-3121 (material-slot.ts): the soffit's face slot.
  attributes: z.strictObject({
    dropHeight: z.number().check(z.positive()),
    materials: soffitMaterialsSchema,
  }),
});
export type SoffitData = z.infer<typeof soffitDataSchema>;

export const chaseDataSchema = z.strictObject({
  geometry: z.strictObject({ boundary: polygonSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({}),
});
export type ChaseData = z.infer<typeof chaseDataSchema>;

// EZD-510 (S05 Controls "Switching zones | Left panel, Lighting | Draws switching zones and dimmers on the RCP (dashed
// accent lines)"; S05 Data shown "Switching zones and dimmers"; vault/build/assumptions.md EZD-510 "Zone data"): a
// switching zone is a closed outline drawn by clicks on one room's ceiling, with a dimmer or not. The lights inside it
// are worked out from the outline, never stored (EZD-605 syncs them to switch legs). A new type, so the version stays.
export const switchZoneDataSchema = z.strictObject({
  geometry: z.strictObject({ roomId: z.uuid(), boundary: polygonSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({ dimmer: z.boolean() }),
});
export type SwitchZoneData = z.infer<typeof switchZoneDataSchema>;

/** EZD-512: whether an hvac object sits in the ceiling: mounted `ceiling` and a diffuser, return or exhaust fan. */
export function isCeilingHvac(data: unknown): boolean {
  const a = (data as { attributes?: { kind?: unknown; mount?: unknown } } | null)?.attributes;
  return (
    a?.mount === 'ceiling' &&
    typeof a.kind === 'string' &&
    (CEILING_HVAC_KINDS as readonly string[]).includes(a.kind)
  );
}
