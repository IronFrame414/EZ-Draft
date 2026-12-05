// EZD-620 AC-EZD-620-3: every distinct value in the catalog's needs column (vault/spec/code-rules.json) maps to an
// inspector field; the test lists any that do not. A value whose object cannot be drawn maps to "not drawn: rule not
// checked" (vault/build/assumptions/EZD-620.md Settled row 4). The phase-06 EZD-620 row: per-object values show in
// the inspector "only for objects a rule asks about".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../schema';
import {
  AUTOMATIC_RULE_READS,
  CODE_FIELDS,
  NOT_DRAWN,
  PROJECT_CODE_FIELDS,
  RULE_NEEDS,
  fieldsForRule,
  isObjectPlace,
  objectCodeFields,
} from './index';

type CatalogRule = { id: string; needs: string; type: string };
const catalog = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const fieldKeys = new Set(CODE_FIELDS.map((f) => f.key));

describe('EZD-620 AC-EZD-620-3: needs column → fields', () => {
  const withNeeds = catalog.filter((r) => r.needs.trim() !== '');

  it('the catalog has 277 distinct needs values (Settled row 4)', () => {
    expect(new Set(withNeeds.map((r) => r.needs)).size).toBe(277);
  });

  it('every distinct needs value maps to at least one field, or to not drawn', () => {
    const byNeeds = new Map<string, string[]>();
    for (const r of withNeeds) byNeeds.set(r.needs, [...(byNeeds.get(r.needs) ?? []), r.id]);
    const unmapped: string[] = [];
    for (const [needs, ids] of byNeeds) {
      for (const id of ids) {
        const mapped = RULE_NEEDS[id];
        if (mapped === undefined || (mapped !== NOT_DRAWN && mapped.length === 0)) {
          unmapped.push(`${id}: ${needs}`);
        }
      }
    }
    expect(unmapped).toEqual([]);
  });

  it('every mapped field exists in the field registry', () => {
    const unknown = Object.entries(RULE_NEEDS).flatMap(([id, keys]) =>
      keys === NOT_DRAWN ? [] : keys.filter((k) => !fieldKeys.has(k)).map((k) => `${id}: ${k}`),
    );
    expect(unknown).toEqual([]);
  });

  it('maps only catalog rules that have a needs value', () => {
    const ids = new Set(withNeeds.map((r) => r.id));
    expect(Object.keys(RULE_NEEDS).filter((id) => !ids.has(id))).toEqual([]);
  });

  it('every field is used by some rule (change of use by the trigger column), and keys are unique', () => {
    const used = new Set(Object.values(RULE_NEEDS).flatMap((v) => (v === NOT_DRAWN ? [] : v)));
    // EZD-611b: and the fields Automatic rules read that the needs column does not name (openable area).
    for (const keys of Object.values(AUTOMATIC_RULE_READS)) for (const k of keys) used.add(k);
    // Settled row 3: change of use is the catalog's change-of-use trigger (20 rules), not a needs value.
    expect(catalog.filter((r) => (r as { trigger?: string }).trigger === 'change-of-use').length).toBe(20);
    used.add('change_of_use');
    expect(CODE_FIELDS.map((f) => f.key).filter((k) => !used.has(k))).toEqual([]);
    expect(fieldKeys.size).toBe(CODE_FIELDS.length);
  });

  it('EZD-611b: the fields Automatic rules read belong to Automatic catalog rules with no needs value', () => {
    const byId = new Map(catalog.map((r) => [r.id, r]));
    for (const [id, keys] of Object.entries(AUTOMATIC_RULE_READS)) {
      expect(byId.get(id)?.type, id).toBe('Automatic');
      expect(byId.get(id)?.needs.trim(), id).toBe('');
      expect(keys.filter((k) => !fieldKeys.has(k)), id).toEqual([]);
    }
    expect(fieldsForRule('R3-038').map((f) => f.key)).toContain('openable_area');
  });

  it('every typed field (project or object) has an input; computed and model fields have none', () => {
    for (const f of CODE_FIELDS) {
      const typed = f.place === 'project' || isObjectPlace(f.place);
      expect(f.input !== undefined, f.key).toBe(typed);
    }
  });

  it('the ticket’s project fields are project fields; the climate zone, HVHZ and alteration level are computed', () => {
    const project = PROJECT_CODE_FIELDS.map((f) => f.key);
    for (const key of [
      'county',
      'wind_borne_debris',
      'flood_zone',
      'base_flood_elevation',
      'year_built',
      'sewer_or_septic',
      'renovation_cost',
      'assessed_value',
    ]) {
      expect(project).toContain(key);
    }
    for (const key of ['climate_zone', 'hvhz', 'alteration_level']) {
      expect(CODE_FIELDS.find((f) => f.key === key)?.place).toBe('computed');
    }
  });

  it('the ticket’s example per-object values are inspector fields', () => {
    // phase-06 EZD-620: "fan cfm, tempered glass, IC-rated light, backer type, product approval number".
    expect(fieldsForRule('M-066').map((f) => f.key)).toContain('fan_cfm');
    expect(fieldsForRule('R3-065').map((f) => f.key)).toContain('glazing_type');
    expect(fieldsForRule('NE3-188').map((f) => f.key)).toEqual(['ic_rated']);
    expect(fieldsForRule('P-037').map((f) => f.key)).toEqual(['backer_type']);
    expect(fieldsForRule('RC-037').map((f) => f.key)).toEqual(['product_approval']);
    // EZD-646: the stair is drawn; its nosing projection is the stair's own value.
    expect(fieldsForRule('R3-102').map((f) => f.key)).toEqual(['nosing_projection']);
  });
});

const LEVEL = '00000000-0000-4000-8000-00000000a001';
const at = { x: 0, y: 0 };

function device(kind: string): ModelObject {
  return {
    id: '00000000-0000-4000-8000-00000000c001',
    type: 'device',
    data: { geometry: { point: at }, status: 'new', level: LEVEL, attributes: { kind } },
  } as ModelObject;
}

describe('EZD-620 the inspector Code section shows only fields a rule asks about on that object', () => {
  it('a recessed light gets IC-rated and airtight; a receptacle does not', () => {
    const light = objectCodeFields(device('recessed_light')).map((f) => f.key);
    expect(light).toContain('ic_rated');
    expect(light).toContain('airtight');
    const receptacle = objectCodeFields(device('receptacle_duplex')).map((f) => f.key);
    expect(receptacle).not.toContain('ic_rated');
    expect(receptacle).toContain('gfci_location');
  });

  it('a door gets door fields and a window window fields', () => {
    const opening = (kind: 'door' | 'window') =>
      ({
        id: '00000000-0000-4000-8000-00000000e001',
        type: 'opening',
        data: { status: 'new', level: LEVEL, geometry: { center: at }, attributes: { kind } },
      }) as unknown as ModelObject;
    const door = objectCodeFields(opening('door')).map((f) => f.key);
    const win = objectCodeFields(opening('window')).map((f) => f.key);
    expect(door).toContain('threshold_height_exterior');
    expect(door).toContain('product_approval');
    expect(door).not.toContain('window_type');
    expect(win).toContain('glazing_type');
    expect(win).not.toContain('threshold_height_exterior');
  });

  it('an object no rule asks about gets no fields', () => {
    const text = {
      id: '00000000-0000-4000-8000-00000000f001',
      type: 'text',
      data: { level: LEVEL },
    } as unknown as ModelObject;
    expect(objectCodeFields(text)).toEqual([]);
    expect(objectCodeFields(device('wifi_ap'))).toEqual([]);
  });
});

// EZD-650 (phase-57 EZD-650 "under Code: glazed, design pressure, product approval number, automatic opener"): the
// garage door's code values are its own, so the opening's rated design pressure and product approval are not shown on
// it twice; R3-004 and RC-040 name the garage door's values.
describe('EZD-650 garage door code values', () => {
  const garage = {
    id: '00000000-0000-4000-8000-00000000e650',
    type: 'opening',
    data: { status: 'new', level: LEVEL, geometry: { center: at }, attributes: { kind: 'garage_door' } },
  } as unknown as ModelObject;

  it('a garage door gets only the wall wind zone and required design pressure; a door still gets its own', () => {
    expect(objectCodeFields(garage).map((f) => f.key)).toEqual(['wall_zone', 'required_design_pressure']);
    const door = { ...garage, data: { ...garage.data, attributes: { kind: 'door' } } } as unknown as ModelObject;
    expect(objectCodeFields(door).map((f) => f.key)).toContain('product_approval');
  });

  it('R3-004 and RC-040 read the garage door’s own values', () => {
    expect(RULE_NEEDS['R3-004']).toEqual(['garage_door_glazed', 'impact_rating', 'garage_door_product_approval']);
    expect(RULE_NEEDS['RC-040']).toEqual(['garage_door_design_pressure', 'garage_door_product_approval']);
    for (const key of ['garage_door_glazed', 'garage_door_design_pressure', 'garage_door_product_approval']) {
      expect(CODE_FIELDS.find((f) => f.key === key)?.place).toBe('model');
    }
  });
});
