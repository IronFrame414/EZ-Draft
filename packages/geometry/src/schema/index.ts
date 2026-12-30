// EZD-202 Build step 8 (vault/plans/EZD-202.md section 3 `schema/index.ts`, Decided "Document checks"; 03f
// Objects inside model_json; AC-EZD-202-1, -2, -5): the stored object and model document readers. Every reader
// of `model_object` rows or `model_version.model_json` parses through here.
// EZD-234 Build (Q-0704 03-data-model rows 1-3; AC-EZD-234-3, -4): the phase 10 types, and `fileRefs` for every
// type so the save check reads every source_file id a document holds.
// EZD-233: the `group` type (two or more member ids on one level); a new type, so the version stays.
// EZD-402: the cabinet types (run, box, filler, panel, corner treatment, open shelf, trim); new types, so the
// version stays.
// EZD-411: the `countertop_piece` type (outline and edges); a new type, so the version stays.
// EZD-733: the `tile_layout` type (pattern, tile size, joint, start point on a floor or a wall face); a new type, so
// the version stays.
// EZD-505: the `beam` type (a beam set on one room's ceiling); a new type, so the version stays.
// EZD-510: the `switch_zone` type (a switching zone on one room's ceiling, existing-details.ts); a new type too.
// EZD-513: the `ceiling_shape` (tray, coffer, crown) and `ceiling_tag` types (ceiling-shapes.ts); new types too.
// EZD-511: the `act_grid` type (an acoustical ceiling grid on one room's flat ceiling, act-grid.ts); a new type too.
// EZD-601: the `panel` and `circuit` types (S06 left panel); new types, so the version stays.
// EZD-726: the `sheet_set` type (03b rule 3); a new type, so the version stays. Like a floor it names no level.
// EZD-1009: the `design_option` type (03b rules 3 and 4); a new type, so the version stays. It names no level; each
// add or replace object in its delta is checked against its own type's schema and holds that object's file ids.
// EZD-216: the `dimension` and `text` types (03 Q-0667; dimension.ts, text.ts); new types, so the version stays.
// EZD-232: the `revision_cloud` type (revision-cloud.ts); a new type, so the version stays.
// EZD-811: the `detail_callout` type (detail-callout.ts); a new type, so the version stays.
// EZD-743: the `duct_run` type (duct-run.ts); a new type, so the version stays.
// EZD-620 (phase-06 EZD-620 "every per-object value named in the catalog's needs column ... shown in the inspector
// under a Code section"; code-check/needs-fields.ts): any object may carry `data.code`, its code data values by field
// key. Read here for every type, beside the type's own schema, so no type's file changes; optional, so every stored
// object stays valid and the version stays.
// EZD-801: the `detail` type (detail.ts); a new type, so the version stays. Like a sheet set it names no level; its
// underlay names a source file.
// EZD-644 (Q-0789): the code-rule object types `stair`, `guard`, `ramp`, `loft`, `skylight`, `fireplace`, `pool` and
// `valve`, one file each; new types holding no file ids, so the version stays.
// EZD-3008: a device's optional host (device-host.ts) and sourceCabinetId; optional fields, so the version stays.
// EZD-3011: the `room_line` type (room-line.ts), a non-wall line closing a room in an open plan; a new type, so the
// version stays.
import * as z from 'zod/mini';
import { actGridDataSchema, type ActGridData } from './act-grid';
import { beamDataSchema, type BeamData } from './beam';
import { blockingDataSchema, type BlockingData } from './blocking';
import {
  cabinetBoxDataSchema,
  cabinetCornerDataSchema,
  cabinetFillerDataSchema,
  cabinetPanelDataSchema,
  cabinetRunDataSchema,
  cabinetShelfDataSchema,
  cabinetTrimDataSchema,
  type CabinetBoxData,
  type CabinetCornerData,
  type CabinetFillerData,
  type CabinetPanelData,
  type CabinetRunData,
  type CabinetShelfData,
  type CabinetTrimData,
} from './cabinet';
import { circuitDataSchema, panelDataSchema, type CircuitData, type PanelData } from './electrical';
import { countertopPieceDataSchema, type CountertopPieceData } from './countertop';
import { designOptionDataSchema, type DesignOptionData } from './design-option';
import { DETAIL_UNDERLAY_KINDS, detailDataSchema, detailOnNewSheetNumbers, type DetailData } from './detail';
import { dimensionDataSchema, type DimensionData } from './dimension';
import { ductRunDataSchema, type DuctRunData } from './duct-run';
import { engineerNoteDataSchema, type EngineerNoteData } from './engineer-note';
import {
  accessDataSchema,
  chaseDataSchema,
  deviceDataSchema,
  switchZoneDataSchema,
  hvacDataSchema,
  soffitDataSchema,
  type AccessData,
  type ChaseData,
  type DeviceData,
  type SwitchZoneData,
  type HvacData,
  type SoffitData,
} from './existing-details';
import {
  ceilingShapeDataSchema,
  ceilingTagDataSchema,
  type CeilingShapeData,
  type CeilingTagData,
} from './ceiling-shapes';
import { fixtureDataSchema, type FixtureData } from './fixture';
import { groupDataSchema, type GroupData } from './group';
import { pinDataSchema, type PinData } from './pin';
import { tileLayoutDataSchema, type TileLayoutData } from './tile-layout';
import { tileShowerDataSchema, type TileShowerData } from './tile-shower';
import { utilityPointDataSchema, type UtilityPointData } from './utility-point';
import { floorDataSchema, type FloorData } from './floor';
import { migrateStoredObject } from './migrate';
import { openingDataSchema, type OpeningData } from './opening';
import { revisionCloudDataSchema, type RevisionCloudData } from './revision-cloud';
import { detailCalloutDataSchema, type DetailCalloutData } from './detail-callout';
import { roomDataSchema, type RoomData } from './room';
import { sheetSetDataSchema, withNewSheetNumbers, type SheetSetData } from './sheet-set';
import { textDataSchema, type TextData } from './text';
import { wallDataSchema, type WallData } from './wall';
import { stairDataSchema, type StairData } from './stair';
import { guardDataSchema, type GuardData } from './guard';
import { rampDataSchema, type RampData } from './ramp';
import { loftDataSchema, type LoftData } from './loft';
import { skylightDataSchema, type SkylightData } from './skylight';
import { fireplaceDataSchema, type FireplaceData } from './fireplace';
import { poolDataSchema, type PoolData } from './pool';
import { valveDataSchema, type ValveData } from './valve';
import { roomLineDataSchema, type RoomLineData } from './room-line';

export * from './act-grid';
export * from './beam';
export * from './blocking';
export * from './cabinet';
export * from './ceiling-shapes';
export * from './common';
export * from './countertop';
export * from './design-option';
export * from './detail';
export * from './dimension';
export * from './duct-run';
export * from './electrical';
export * from './engineer-note';
export * from './device-host';
export * from './existing-details';
export * from './fixture';
export * from './floor';
export * from './group';
export * from './pin';
export * from './tile-layout';
export * from './tile-shower';
export * from './utility-point';
export * from './migrate';
export * from './opening';
export * from './revision-cloud';
export * from './detail-callout';
export * from './room';
export * from './sheet-set';
export * from './text';
export * from './wall';
export * from './stair';
export * from './guard';
export * from './ramp';
export * from './loft';
export * from './skylight';
export * from './fireplace';
export * from './pool';
export * from './valve';
export * from './room-line';
export * from './material-slot';

export const OBJECT_TYPES = [
  'floor',
  'wall',
  'opening',
  'room',
  'engineer_note',
  'fixture',
  'utility_point',
  'pin',
  'tile_shower',
  'blocking',
  'hvac',
  'device',
  'access',
  'soffit',
  'chase',
  'group',
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
  'countertop_piece',
  'tile_layout',
  'beam',
  'panel',
  'circuit',
  'sheet_set',
  'design_option',
  'switch_zone',
  'ceiling_shape',
  'ceiling_tag',
  'act_grid',
  'dimension',
  'text',
  'revision_cloud',
  'duct_run',
  'detail',
  'stair',
  'guard',
  'ramp',
  'loft',
  'skylight',
  'fireplace',
  'pool',
  'valve',
  'detail_callout',
  'room_line',
] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export type StoredObject = { id: string; type: string; schema_version: number; data: unknown };

type DataByType = {
  floor: FloorData;
  wall: WallData;
  opening: OpeningData;
  room: RoomData;
  engineer_note: EngineerNoteData;
  fixture: FixtureData;
  utility_point: UtilityPointData;
  pin: PinData;
  tile_shower: TileShowerData;
  blocking: BlockingData;
  hvac: HvacData;
  device: DeviceData;
  access: AccessData;
  soffit: SoffitData;
  chase: ChaseData;
  group: GroupData;
  cabinet_run: CabinetRunData;
  cabinet_box: CabinetBoxData;
  cabinet_filler: CabinetFillerData;
  cabinet_panel: CabinetPanelData;
  cabinet_corner: CabinetCornerData;
  cabinet_shelf: CabinetShelfData;
  cabinet_trim: CabinetTrimData;
  countertop_piece: CountertopPieceData;
  tile_layout: TileLayoutData;
  beam: BeamData;
  panel: PanelData;
  circuit: CircuitData;
  sheet_set: SheetSetData;
  design_option: DesignOptionData;
  switch_zone: SwitchZoneData;
  ceiling_shape: CeilingShapeData;
  ceiling_tag: CeilingTagData;
  act_grid: ActGridData;
  dimension: DimensionData;
  text: TextData;
  revision_cloud: RevisionCloudData;
  duct_run: DuctRunData;
  detail: DetailData;
  stair: StairData;
  guard: GuardData;
  ramp: RampData;
  loft: LoftData;
  skylight: SkylightData;
  fireplace: FireplaceData;
  pool: PoolData;
  valve: ValveData;
  detail_callout: DetailCalloutData;
  room_line: RoomLineData;
};
// EZD-620: a code data value is a yes/no, a number or a short text; keys are code-check/needs-fields.ts field keys.
export const CODE_VALUE_KEY = /^[a-z][a-z0-9_]{0,63}$/;
export const CODE_VALUE_TEXT_MAX = 200;
export const CODE_VALUES_MAX = 100;
export const codeValueSchema = z.union([
  z.boolean(),
  z.number(),
  z.string().check(z.maxLength(CODE_VALUE_TEXT_MAX)),
]);
export type CodeValue = z.infer<typeof codeValueSchema>;
export const codeValuesSchema = z
  .record(z.string().check(z.regex(CODE_VALUE_KEY)), codeValueSchema)
  .check(z.refine((r) => Object.keys(r).length <= CODE_VALUES_MAX));
export type CodeValues = Record<string, CodeValue>;
type WithCode = { code?: CodeValues };

export type ModelObject = {
  [T in ObjectType]: { id: string; type: T; data: DataByType[T] & WithCode };
}[ObjectType];

// The types that sit on no floor: floors themselves, the project's sheet sets (EZD-726), its design options
// (EZD-1009) and its details (EZD-801). Every other object names its floor in `data.level`.
export type LevelObject = Exclude<
  ModelObject,
  { type: 'floor' | 'sheet_set' | 'design_option' | 'detail' }
>;
export const hasLevel = (o: ModelObject): o is LevelObject =>
  o.type !== 'floor' &&
  o.type !== 'sheet_set' &&
  o.type !== 'design_option' &&
  o.type !== 'detail';

export type ObjectIssueCode =
  | 'invalid_document'
  | 'invalid_data'
  | 'unknown_type'
  | 'unknown_schema_version'
  | 'duplicate_id'
  | 'level_not_found'
  | 'override_other_user'
  | 'file_not_found';
export type ObjectIssue = { id: string; issue: ObjectIssueCode };

export type ModelDocument = { objects: ModelObject[] };

const isObjectType = (type: string): type is ObjectType =>
  (OBJECT_TYPES as readonly string[]).includes(type);

// EZD-1009: an add or replace object in a design option's delta is any other type, checked by that type's schema.
// Read lazily, as DATA_SCHEMAS is declared below.
const patchObjectsValid = (d: DesignOptionData): boolean =>
  d.modelDelta.every(
    (p) =>
      p.op === 'remove' ||
      (isObjectType(p.object.type) &&
        p.object.type !== 'design_option' &&
        parseObjectData(p.object.type, p.object.data) !== null),
  );

const DATA_SCHEMAS: { [T in ObjectType]: z.ZodMiniType<DataByType[T]> } = {
  floor: floorDataSchema,
  wall: wallDataSchema,
  opening: openingDataSchema,
  room: roomDataSchema,
  engineer_note: engineerNoteDataSchema,
  fixture: fixtureDataSchema,
  utility_point: utilityPointDataSchema,
  pin: pinDataSchema,
  tile_shower: tileShowerDataSchema,
  blocking: blockingDataSchema,
  hvac: hvacDataSchema,
  device: deviceDataSchema,
  access: accessDataSchema,
  soffit: soffitDataSchema,
  chase: chaseDataSchema,
  group: groupDataSchema,
  cabinet_run: cabinetRunDataSchema,
  cabinet_box: cabinetBoxDataSchema,
  cabinet_filler: cabinetFillerDataSchema,
  cabinet_panel: cabinetPanelDataSchema,
  cabinet_corner: cabinetCornerDataSchema,
  cabinet_shelf: cabinetShelfDataSchema,
  cabinet_trim: cabinetTrimDataSchema,
  countertop_piece: countertopPieceDataSchema,
  tile_layout: tileLayoutDataSchema,
  beam: beamDataSchema,
  panel: panelDataSchema,
  circuit: circuitDataSchema,
  sheet_set: sheetSetDataSchema,
  design_option: designOptionDataSchema.check(z.refine(patchObjectsValid)),
  switch_zone: switchZoneDataSchema,
  ceiling_shape: ceilingShapeDataSchema,
  ceiling_tag: ceilingTagDataSchema,
  act_grid: actGridDataSchema,
  dimension: dimensionDataSchema,
  text: textDataSchema,
  revision_cloud: revisionCloudDataSchema,
  duct_run: ductRunDataSchema,
  detail: detailDataSchema,
  stair: stairDataSchema,
  guard: guardDataSchema,
  ramp: rampDataSchema,
  loft: loftDataSchema,
  skylight: skylightDataSchema,
  fireplace: fireplaceDataSchema,
  pool: poolDataSchema,
  valve: valveDataSchema,
  detail_callout: detailCalloutDataSchema,
  room_line: roomLineDataSchema,
};

// EZD-3075b (audit decision 2; AC-EZD-3075b-1): a sheet set or detail saved with the old sheet numbers (A3.0, E2.0)
// reads on the new ones (A-2, E-2), so its viewports, notes, clouds and placement stay on the matching sheets. The
// stored row is not rewritten; the next save writes the new numbers.
function onNewSheetNumbers(type: ObjectType, data: unknown): unknown {
  if (type === 'sheet_set') return withNewSheetNumbers(data as SheetSetData);
  if (type === 'detail') return detailOnNewSheetNumbers(data as DetailData);
  return data;
}

// EZD-620: the type's own schema reads the data without `code`; `code` is read by codeValuesSchema and put back.
function parseObjectData(type: ObjectType, data: unknown): unknown {
  const parsed = parseObjectFields(type, data);
  return parsed === null ? null : onNewSheetNumbers(type, parsed);
}

function parseObjectFields(type: ObjectType, data: unknown): unknown {
  if (data !== null && typeof data === 'object' && !Array.isArray(data) && 'code' in data) {
    const { code, ...rest } = data as Record<string, unknown>;
    const values = codeValuesSchema.safeParse(code);
    if (!values.success) return null;
    const parsed = DATA_SCHEMAS[type].safeParse(rest);
    return parsed.success ? { ...(parsed.data as object), code: values.data } : null;
  }
  const parsed = DATA_SCHEMAS[type].safeParse(data);
  return parsed.success ? parsed.data : null;
}

// A source_file id held in an object, with the source_file kinds that field accepts. An empty `kinds` refuses
// every id. EZD-215 (Q-0704 row 3): the engineer letter takes its own kind, engineer_letter.
export type FileRef = { fileId: string; kinds: readonly string[] };

const none = (): FileRef[] => [];
const PHOTO_KINDS = ['photo'] as const;
const LETTER_KINDS = ['engineer_letter'] as const;
const PANEL_PHOTO_KINDS = ['panel_photo'] as const;

// Mapped over every type, so a new type cannot be added without saying which file ids it holds.
const FILE_REFS: { [T in ObjectType]: (data: DataByType[T]) => FileRef[] } = {
  floor: none,
  wall: none,
  opening: none,
  room: (d) => d.attributes.photos.map((fileId) => ({ fileId, kinds: PHOTO_KINDS })),
  engineer_note: (d) =>
    d.attributes.fileId === null ? [] : [{ fileId: d.attributes.fileId, kinds: LETTER_KINDS }],
  fixture: none,
  utility_point: none,
  pin: (d) =>
    d.attributes.photoFileId === null
      ? []
      : [{ fileId: d.attributes.photoFileId, kinds: PHOTO_KINDS }],
  tile_shower: none,
  blocking: none,
  hvac: none,
  device: none,
  access: none,
  soffit: none,
  chase: none,
  group: none,
  cabinet_run: none,
  cabinet_box: none,
  cabinet_filler: none,
  cabinet_panel: none,
  cabinet_corner: none,
  cabinet_shelf: none,
  cabinet_trim: none,
  countertop_piece: none,
  tile_layout: none,
  beam: none,
  // EZD-606: the label photo, a panel_photo source_file.
  panel: (d) =>
    d.attributes.labelPhoto === undefined || d.attributes.labelPhoto === null
      ? []
      : [{ fileId: d.attributes.labelPhoto, kinds: PANEL_PHOTO_KINDS }],
  circuit: none,
  sheet_set: none,
  // EZD-1009: the file ids of every add or replace object, so a patch cannot carry an id the save check never reads.
  // Each add or replace object has passed its own type's schema with the option (patchObjectsValid).
  design_option: (d) =>
    d.modelDelta.flatMap((p) => (p.op === 'remove' ? [] : fileRefs(p.object as ModelObject))),
  switch_zone: none,
  ceiling_shape: none,
  ceiling_tag: none,
  act_grid: none,
  dimension: none,
  text: none,
  revision_cloud: none,
  duct_run: none,
  // EZD-801: a photo or PDF underlay's source file.
  detail: (d) =>
    d.underlay === null ? [] : [{ fileId: d.underlay.sourceFileId, kinds: DETAIL_UNDERLAY_KINDS }],
  // EZD-644: the code-rule object types hold no file ids.
  stair: none,
  guard: none,
  ramp: none,
  loft: none,
  skylight: none,
  fireplace: none,
  pool: none,
  valve: none,
  detail_callout: none,
  // EZD-3011: a room line holds no file ids.
  room_line: none,
};

/** EZD-644 (AC-EZD-644-4): the types FILE_REFS covers, for the test that it covers every type in OBJECT_TYPES. */
export const FILE_REFS_TYPES: readonly string[] = Object.keys(FILE_REFS);

export function fileRefs(object: ModelObject): FileRef[] {
  return (FILE_REFS[object.type] as (data: unknown) => FileRef[])(object.data);
}

// Order: version, type, data. An object below the current version is migrated before its data is read.
export function parseStoredObject(
  obj: StoredObject,
): { ok: true; object: ModelObject } | { ok: false; issue: ObjectIssue } {
  const migrated = migrateStoredObject(obj);
  if (migrated === null)
    return { ok: false, issue: { id: obj.id, issue: 'unknown_schema_version' } };
  const type = migrated.type;
  if (!isObjectType(type)) return { ok: false, issue: { id: obj.id, issue: 'unknown_type' } };
  const data = parseObjectData(type, migrated.data);
  if (data === null) return { ok: false, issue: { id: obj.id, issue: 'invalid_data' } };
  return { ok: true, object: { id: obj.id, type, data } as ModelObject };
}

const storedShape = z.strictObject({
  id: z.uuid(),
  type: z.string(),
  schema_version: z.number(),
  data: z.unknown(),
});

const documentShape = z.object({ objects: z.array(z.unknown()) });

export function parseModelDocument(
  json: unknown,
): { ok: true; document: ModelDocument } | { ok: false; issues: ObjectIssue[] } {
  const doc = documentShape.safeParse(json);
  if (!doc.success) return { ok: false, issues: [{ id: '', issue: 'invalid_document' }] };

  const issues: (ObjectIssue | null)[] = [];
  const parsed: (ModelObject | null)[] = [];
  const seen = new Set<string>();
  for (const raw of doc.data.objects) {
    const shape = storedShape.safeParse(raw);
    if (!shape.success) {
      const id = (raw as { id?: unknown } | null)?.id;
      issues.push({ id: typeof id === 'string' ? id : '', issue: 'invalid_data' });
      parsed.push(null);
      continue;
    }
    const obj = shape.data as StoredObject;
    const key = obj.id.toLowerCase();
    const result = parseStoredObject(obj);
    if (!result.ok) issues.push(result.issue);
    else if (seen.has(key)) issues.push({ id: obj.id, issue: 'duplicate_id' });
    else issues.push(null);
    seen.add(key);
    parsed.push(result.ok ? result.object : null);
  }

  const floorIds = new Set(
    parsed.filter((o) => o?.type === 'floor').map((o) => (o as ModelObject).id.toLowerCase()),
  );
  parsed.forEach((o, i) => {
    if (o === null || !hasLevel(o) || issues[i] !== null) return;
    if (!floorIds.has(o.data.level.toLowerCase()))
      issues[i] = { id: o.id, issue: 'level_not_found' };
  });

  const found = issues.filter((x): x is ObjectIssue => x !== null);
  if (found.length > 0) return { ok: false, issues: found };
  return { ok: true, document: { objects: parsed as ModelObject[] } };
}
