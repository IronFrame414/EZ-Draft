// EZD-726 the `sheet_set` type (03b Architecture rule 3: a sheet set is a model object; 03d sheet_set: kind permit /
// client, sheet_ids, size "permit 24x36; client 11x17 or 24x36", key_placement "every sheet / cover only",
// submittal_profile_id, last_issued_version_id; 03b rule 5).
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, OBJECT_TYPES, parseModelDocument, parseStoredObject } from './index';

const FLOOR = '11111111-1111-4111-8111-111111111111';
const SET = '22222222-2222-4222-8222-222222222222';
const SHEET_A = '33333333-3333-4333-8333-333333333333';
const SHEET_B = '44444444-4444-4444-8444-444444444444';

const permit = () => ({
  kind: 'permit',
  sheetIds: [] as string[],
  size: '24x36',
  keyPlacement: 'every_sheet',
  submittalProfileId: null as string | null,
  lastIssuedVersionId: null as string | null,
});
const ok = (data: Record<string, unknown>) =>
  parseStoredObject({ id: SET, type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data }).ok;

describe('EZD-726 sheet_set schema', () => {
  it('is a model object type', () => {
    expect(OBJECT_TYPES).toContain('sheet_set');
    expect(ok(permit())).toBe(true);
  });

  // EZD-3088a lifts the forced 24x36 on permit sets (audit decision 4); either kind takes letter, 11x17 or 24x36.
  it('the permit and the client set are each 8.5x11, 11x17 or 24x36', () => {
    expect(ok({ ...permit(), size: '11x17' })).toBe(true);
    expect(ok({ ...permit(), kind: 'client', size: '11x17' })).toBe(true);
    expect(ok({ ...permit(), kind: 'client', size: '24x36' })).toBe(true);
    expect(ok({ ...permit(), kind: 'client', size: '8.5x11' })).toBe(true);
    expect(ok({ ...permit(), kind: 'field' })).toBe(false);
  });

  it('the key goes on every sheet or on the cover only', () => {
    expect(ok({ ...permit(), keyPlacement: 'cover_only' })).toBe(true);
    expect(ok({ ...permit(), keyPlacement: 'none' })).toBe(false);
  });

  it('holds its sheet ids once each, a profile link and the last issued version', () => {
    expect(ok({ ...permit(), sheetIds: [SHEET_A, SHEET_B] })).toBe(true);
    expect(ok({ ...permit(), sheetIds: [SHEET_A, SHEET_A.toUpperCase()] })).toBe(false);
    expect(ok({ ...permit(), sheetIds: ['A1.0'] })).toBe(false);
    expect(ok({ ...permit(), submittalProfileId: SHEET_A, lastIssuedVersionId: SHEET_B })).toBe(true);
    expect(ok({ ...permit(), submittalProfileId: 'x' })).toBe(false);
    expect(ok({ ...permit(), level: FLOOR })).toBe(false);
  });

  it('a set names no floor, so a document with a floor and a set is whole', () => {
    const doc = {
      objects: [
        { id: FLOOR, type: 'floor', schema_version: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } },
        { id: SET, type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data: permit() },
      ],
    };
    expect(parseModelDocument(doc).ok).toBe(true);
  });
});

// EZD-703 (03b rule 3 "viewports ... are model objects"; 03c sheet "viewports, scale"; S13 Rail: Viewport; 09h
// "Scales per viewport"): a set holds its viewports, each on a sheet number with its kind, floor, view and scale.
describe('EZD-703 sheet_set viewports', () => {
  const VP = '55555555-5555-4555-8555-555555555555';
  const VP2 = '66666666-6666-4666-8666-666666666666';
  const vp = (over: Record<string, unknown> = {}) => ({
    id: VP,
    sheet: 'A1.0',
    kind: 'plan',
    level: FLOOR,
    view: 'existing',
    scale: '1/4',
    ...over,
  });

  it('a set without viewports is still valid', () => {
    expect(ok(permit())).toBe(true);
  });

  it('holds plan and elevation viewports in the Existing, Demo and Proposed views', () => {
    expect(ok({ ...permit(), viewports: [] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp(), vp({ id: VP2, sheet: 'A4.0', kind: 'elevation', scale: '1/2' })] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ view: 'demo' })] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ view: 'proposed', level: null })] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ view: 'new' })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ kind: 'section' })] })).toBe(false);
  });

  it('takes the architectural scales and NTS only', () => {
    for (const scale of ['1/8', '3/16', '1/4', '3/8', '1/2', '3/4', '1', '1-1/2', '3', 'nts'])
      expect(ok({ ...permit(), viewports: [vp({ scale })] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ scale: '1/5' })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ scale: 0.25 })] })).toBe(false);
  });

  it('refuses a repeated viewport id, a bad floor id, an empty sheet and extra fields', () => {
    expect(ok({ ...permit(), viewports: [vp(), vp({ id: VP.toUpperCase(), sheet: 'A2.0' })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ level: 'Floor 1' })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ sheet: '' })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [{ ...vp(), x: 1 }] })).toBe(false);
  });
});

describe('EZD-703 sheet_set changed-viewport sheets', () => {
  it('lists each changed sheet once', () => {
    expect(ok({ ...permit(), viewports: [], viewportSheets: ['A1.0', 'A2.0'] })).toBe(true);
    expect(ok({ ...permit(), viewportSheets: ['A1.0', 'A1.0'] })).toBe(false);
    expect(ok({ ...permit(), viewportSheets: [''] })).toBe(false);
  });
});

// EZD-707 (R24 "any other wall is added with Add elevation"; AC-EZD-707-3): an elevation viewport holds the walls
// added to it, by id.
describe('EZD-707 sheet_set elevation walls', () => {
  const WALL = '77777777-7777-4777-8777-777777777777';
  const vp = (over: Record<string, unknown> = {}) => ({
    id: '55555555-5555-4555-8555-555555555555',
    sheet: 'A4.0',
    kind: 'elevation',
    level: null,
    view: 'proposed',
    scale: '1/2',
    ...over,
  });

  it('holds added wall ids; a viewport without them is still valid; a bad id is refused', () => {
    expect(ok({ ...permit(), viewports: [vp()] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ walls: [] })] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ walls: [WALL] })] })).toBe(true);
    expect(ok({ ...permit(), viewports: [vp({ walls: ['Wall 4'] })] })).toBe(false);
  });
});

// EZD-704 (S13 Rail controls Revision cloud, Keynote, Text, Callout; vault/build/assumptions/EZD-704.md Settled): the
// notes placed on a sheet ride the set, each on one sheet by number, in paper inches.
describe('EZD-704 sheet annotations on the set', () => {
  const A = '55555555-5555-4555-8555-555555555555';
  const B = '66666666-6666-4666-8666-666666666666';
  const keynote = (id: string, number: number, sheet = 'A3.0') => ({
    id,
    sheet,
    kind: 'keynote',
    at: { x: 10, y: 8 },
    number,
    text: 'Undermount sink, new faucet.',
  });
  const withNotes = (annotations: unknown[]) => ok({ ...permit(), annotations });

  it('a set without annotations stays valid (the field is optional)', () => {
    expect(ok(permit())).toBe(true);
    expect(withNotes([])).toBe(true);
  });

  it('holds a text, a keynote, a callout and a cloud', () => {
    expect(
      withNotes([
        { id: A, sheet: 'A3.0', kind: 'text', at: { x: 4, y: 5 }, text: 'OPEN TO FAMILY ROOM' },
        keynote(B, 1),
        {
          id: SHEET_A,
          sheet: 'A3.0',
          kind: 'callout',
          at: { x: 6, y: 6 },
          callout: 'section',
          label: '1',
          target: 'A5.0',
        },
        {
          id: SHEET_B,
          sheet: 'A3.0',
          kind: 'cloud',
          boundary: [
            { x: 1, y: 1 },
            { x: 3, y: 1 },
            { x: 3, y: 2 },
            { x: 1, y: 2 },
          ],
        },
      ]),
    ).toBe(true);
  });

  it('each keynote number once per sheet; the same number on another sheet is fine', () => {
    expect(withNotes([keynote(A, 1), keynote(B, 1)])).toBe(false);
    expect(withNotes([keynote(A, 1), keynote(B, 1, 'A2.0')])).toBe(true);
    expect(withNotes([keynote(A, 1), keynote(B, 2)])).toBe(true);
    expect(withNotes([keynote(A, 0)])).toBe(false);
  });

  it('ids are unique; a keynote needs one line of text; a cloud needs three corners; kinds are known', () => {
    expect(withNotes([keynote(A, 1), { ...keynote(A, 2) }])).toBe(false);
    expect(withNotes([{ ...keynote(A, 1), text: '   ' }])).toBe(false);
    expect(withNotes([{ ...keynote(A, 1), text: 'two\nlines' }])).toBe(false);
    expect(withNotes([{ id: A, sheet: 'A3.0', kind: 'cloud', boundary: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }])).toBe(false);
    expect(withNotes([{ ...keynote(A, 1), kind: 'stamp' }])).toBe(false);
    expect(withNotes([{ id: A, sheet: 'A3.0', kind: 'callout', at: { x: 1, y: 1 }, callout: 'plan', label: '1', target: 'A5.0' }])).toBe(false);
    expect(withNotes([{ ...keynote(A, 1), sheet: '' }])).toBe(false);
  });
});

// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": a 3D line drawing placed on a sheet; ticket:
// "an optional field so stored viewports stay valid and the schema version stays"; AC-EZD-3095-1): a '3d' viewport
// names the saved 3D view it draws; no other kind names one.
describe('EZD-3095 sheet_set 3D line drawing viewports', () => {
  const VP = '77777777-7777-4777-8777-777777777777';
  const VIEW = '88888888-8888-4888-8888-888888888888';
  const vp = (over: Record<string, unknown> = {}) => ({
    id: VP,
    sheet: 'A2.0',
    kind: '3d',
    level: null,
    view: 'proposed',
    scale: 'nts',
    savedView: VIEW,
    ...over,
  });
  const without = (key: string) => Object.fromEntries(Object.entries(vp()).filter(([k]) => k !== key));

  it('AC-EZD-3095-1 a 3d viewport with a saved view id parses', () => {
    expect(ok({ ...permit(), viewports: [vp()] })).toBe(true);
    expect(ok({ ...permit(), kind: 'client', viewports: [vp({ sheet: 'A1.0', level: FLOOR })] })).toBe(true);
  });

  it('AC-EZD-3095-1 a 3d viewport with no view id, or one that is not an id, is refused', () => {
    expect(ok({ ...permit(), viewports: [without('savedView')] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ savedView: null })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ savedView: 'Kitchen view' })] })).toBe(false);
  });

  it('AC-EZD-3095-1 a plan or elevation viewport carrying a view id is refused', () => {
    expect(ok({ ...permit(), viewports: [vp({ kind: 'plan', scale: '1/4' })] })).toBe(false);
    expect(ok({ ...permit(), viewports: [vp({ kind: 'elevation', scale: '1/2' })] })).toBe(false);
    // Without it, the same viewports are valid as ever.
    const plan = Object.fromEntries(Object.entries(vp({ kind: 'plan', scale: '1/4' })).filter(([k]) => k !== 'savedView'));
    expect(ok({ ...permit(), viewports: [plan] })).toBe(true);
  });

  it('AC-EZD-3095-1 every stored sample still parses and the schema version is the newest sample’s', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { migrateStoredObject } = await import('./migrate');
    const dir = join(import.meta.dirname, 'samples');
    const versions = readdirSync(dir)
      .map((f) => /^v(\d+)\.json$/.exec(f)?.[1])
      .filter((v): v is string => v !== undefined)
      .map(Number);
    expect(versions.length).toBeGreaterThan(0);
    // The field is optional: no new version (and no new sample) is needed for it.
    expect(CURRENT_SCHEMA_VERSION).toBe(Math.max(...versions));
    for (const v of versions) {
      const sample = JSON.parse(readFileSync(join(dir, `v${v}.json`), 'utf8')) as {
        objects: { id: string; type: string; schema_version: number; data: unknown }[];
      };
      for (const obj of sample.objects) {
        const migrated = migrateStoredObject(obj as never);
        expect(migrated === null ? false : parseStoredObject(migrated).ok, `v${v} ${obj.id}`).toBe(true);
      }
    }
  });
});

// EZD-3088a (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper"; audit decision 4 "Lift the forced
// 24x36 on permit sets"; spec Q1 "Three sizes: 8 1/2 x 11 (letter), 11x17 (default), 24x36"; AC-EZD-3088a-1).
describe('EZD-3088a AC-EZD-3088a-1 three paper sizes for either set', () => {
  it('a permit set parses with 8.5x11, 11x17 or 24x36', () => {
    for (const size of ['8.5x11', '11x17', '24x36']) expect(ok({ ...permit(), size })).toBe(true);
  });

  it('a client set parses with the same three sizes', () => {
    for (const size of ['8.5x11', '11x17', '24x36']) expect(ok({ ...permit(), kind: 'client', size })).toBe(true);
  });

  it('any other size is refused, for either kind', () => {
    for (const kind of ['permit', 'client']) {
      for (const size of ['8.5x14', '11x8.5', '17x11', '36x24', '18x24', 'A4', 'letter', '', '8.5X11', ' 11x17']) {
        expect(ok({ ...permit(), kind, size })).toBe(false);
      }
      expect(ok({ ...permit(), kind, size: null })).toBe(false);
      expect(ok({ ...permit(), kind, size: 11 })).toBe(false);
    }
  });

  it('CURRENT_SCHEMA_VERSION is unchanged: still 9, as before the ticket', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
