// EZD-3014a (2.5D build spec "Storage"; audit decision 8 "Only test data"; AC-EZD-3014a-1): what a seeded model object
// must look like. Seeded projects are stored in the new model shapes, never migrated on load: each object is stored at
// the current schema version and parses there; a hosted opening carries an offset (EZD-3005); a cabinet in a run
// carries a host and an offset (EZD-3006, EZD-3007); a device carries a host, and a wall host its offset and height
// (EZD-3008). Returns one problem string per failure, empty when the object is in the new shape.
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type StoredObject } from '@ezdraft/geometry';

const CABINET_MEMBER_TYPES = new Set([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function seedModelShapeProblems(obj: StoredObject): string[] {
  const problems: string[] = [];
  if (obj.schema_version !== CURRENT_SCHEMA_VERSION) {
    problems.push(`${obj.id}: stored at version ${obj.schema_version}, not ${CURRENT_SCHEMA_VERSION}`);
  }
  if (!parseStoredObject(obj).ok) problems.push(`${obj.id}: does not parse`);
  const data = isRecord(obj.data) ? obj.data : {};
  const geometry = isRecord(data.geometry) ? data.geometry : undefined;

  if (obj.type === 'opening') {
    const hosted = geometry !== undefined && geometry.hostWallId !== null && geometry.hostWallId !== undefined;
    if (hosted && !isNumber(geometry.offset)) problems.push(`${obj.id}: hosted opening has no offset`);
  }

  if (CABINET_MEMBER_TYPES.has(obj.type)) {
    if (geometry === undefined || !isRecord(geometry.host) || !isNumber(geometry.offset)) {
      problems.push(`${obj.id}: cabinet has no host and offset`);
    }
  }

  if (obj.type === 'device') {
    const host = geometry !== undefined && isRecord(geometry.host) ? geometry.host : undefined;
    if (host === undefined) problems.push(`${obj.id}: device has no host`);
    else if (host.kind === 'wall' && (!isNumber(host.offset) || !isNumber(host.height))) {
      problems.push(`${obj.id}: wall device has no offset and height`);
    }
  }

  return problems;
}
