// EZD-3121 AC-EZD-3121-1 (2.5D build spec "Surfaces that take a selection"; ticket slot keys "room floor, ceiling,
// each soffit face and tray face ..., trim base, casing and crown; cabinet box, fronts (doors and drawer fronts), end
// panels, hardware; counter; fixture, appliance and light body"; "all fields are optional so no stored model
// changes"): each type parses with its own slot keys and is refused with another type's key or an unknown key; every
// committed sample still parses and the schema version stays 9. The bases are the committed v9.json objects.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import v9 from './samples/v9.json';
import {
  CURRENT_SCHEMA_VERSION,
  parseModelDocument,
  parseStoredObject,
  withMaterialSlot,
  type StoredObject,
} from './index';

const SAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples');
const V9 = (v9 as unknown as { objects: StoredObject[] }).objects;
const SEL = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';
type Rec = Record<string, unknown>;

function base(type: string, kind?: string): StoredObject {
  const o = V9.find(
    (x) => x.type === type && (kind === undefined || (x.data as { attributes: Rec }).attributes.kind === kind),
  );
  if (o === undefined) throw new Error(`v9.json has no ${type} ${kind ?? ''}`);
  return structuredClone(o);
}
function withMaterials(o: StoredObject, materials: Rec): StoredObject {
  const c = structuredClone(o);
  (c.data as { attributes: Rec }).attributes.materials = materials;
  return c;
}
const ok = (o: StoredObject) => parseStoredObject(o).ok;
const all = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, { selectionId: SEL }]));

// [label, base object, its own keys, a key of another type]
const CASES: readonly [string, () => StoredObject, readonly string[], string][] = [
  ['room', () => base('room'), ['floor', 'ceiling', 'trim_base', 'trim_casing', 'trim_crown'], 'box'],
  ['soffit', () => base('soffit'), ['soffit_face'], 'tray_face'],
  ['tray', () => base('ceiling_shape', 'tray'), ['tray_face'], 'soffit_face'],
  ['cabinet box', () => base('cabinet_box'), ['box', 'fronts', 'end_panels', 'hardware'], 'counter'],
  ['cabinet run (counter)', () => base('cabinet_run'), ['counter'], 'floor'],
  ['countertop piece', () => base('countertop_piece'), ['counter'], 'fronts'],
  ['fixture', () => base('fixture', 'range'), ['body'], 'floor'],
  ['appliance', () => base('fixture', 'microwave'), ['body'], 'hardware'],
  ['light', () => base('device', 'pendant'), ['body'], 'ceiling'],
];

describe('EZD-3121 AC-EZD-3121-1 material slots in the schema', () => {
  it.each(CASES)('%s parses with its own slot keys and refuses others', (_label, make, keys, foreign) => {
    const o = make();
    expect(ok(o)).toBe(true);
    expect(ok(withMaterials(o, {}))).toBe(true);
    expect(ok(withMaterials(o, all(keys)))).toBe(true);
    for (const k of keys) expect(ok(withMaterials(o, { [k]: { selectionId: SEL } }))).toBe(true);
    const parsed = parseStoredObject(withMaterials(o, all(keys)));
    expect(parsed.ok && (parsed.object.data as { attributes: Rec }).attributes.materials).toEqual(all(keys));
    expect(ok(withMaterials(o, { [foreign]: { selectionId: SEL } }))).toBe(false);
    // Every key of every other type that is not one of this type's own is refused.
    const others = new Set(CASES.flatMap(([, , k]) => k).filter((k) => !keys.includes(k)));
    for (const k of others) expect(ok(withMaterials(o, { [k]: { selectionId: SEL } })), k).toBe(false);
    expect(ok(withMaterials(o, { wallpaper: { selectionId: SEL } }))).toBe(false);
    // The slot value is { selectionId: uuid } or absent.
    expect(ok(withMaterials(o, { [keys[0]!]: { selectionId: 'not-a-uuid' } }))).toBe(false);
    expect(ok(withMaterials(o, { [keys[0]!]: { selectionId: SEL, color: 'red' } }))).toBe(false);
    expect(ok(withMaterials(o, { [keys[0]!]: null }))).toBe(false);
  });

  it('a light slot is refused on a device that is not a light, and a tray slot on a shape that is not a tray', () => {
    expect(ok(withMaterials(base('device', 'receptacle_gfci'), { body: { selectionId: SEL } }))).toBe(false);
    const coffer = base('ceiling_shape', 'tray');
    (coffer.data as { attributes: Rec }).attributes.kind = 'coffer';
    expect(ok(coffer)).toBe(true);
    expect(ok(withMaterials(coffer, { tray_face: { selectionId: SEL } }))).toBe(false);
  });

  it('walls take no slot here (their faces get zones in EZD-3122)', () => {
    expect(ok(withMaterials(base('wall'), { floor: { selectionId: SEL } }))).toBe(false);
  });

  it('every committed sample of every schema version still parses, and the version stays 9', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
    const files = readdirSync(SAMPLES).filter((f) => /^v\d+\.json$/.test(f));
    for (let n = 1; n <= 9; n += 1) expect(files).toContain(`v${n}.json`);
    for (const f of files) {
      const doc = JSON.parse(readFileSync(path.join(SAMPLES, f), 'utf8')) as unknown;
      expect(parseModelDocument(doc).ok, f).toBe(true);
    }
  });

  it('setting and clearing a slot: clearing the last slot leaves the data as it was before', () => {
    const room = base('room');
    const data = room.data as { attributes: Rec };
    const set = withMaterialSlot(data, 'floor', SEL);
    expect(set.attributes.materials).toEqual({ floor: { selectionId: SEL } });
    expect(data.attributes.materials).toBeUndefined();
    const two = withMaterialSlot(set, 'ceiling', SEL);
    expect(withMaterialSlot(two, 'ceiling', null)).toEqual(set);
    expect(withMaterialSlot(set, 'floor', null)).toEqual(data);
  });
});
