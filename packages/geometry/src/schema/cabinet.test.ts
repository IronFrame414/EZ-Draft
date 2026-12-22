// EZD-402 (03f "Cabinets as individual boxes: code, width, depth, height, type, face layout, hinge side, finished
// ends, catalog item. Also fillers (scribe allowance), end and decorative panels, appliance panels, toe kick, light
// rail, crown, valance, corner treatments, open shelves"; S04 Data shown). Samples are the cabinet objects at the end
// of samples/v6.json, typed by hand.
import { describe, expect, it } from 'vitest';
import v6 from './samples/v6.json';
import {
  CABINET_BOX_TYPES,
  CURRENT_SCHEMA_VERSION,
  fileRefs,
  OBJECT_TYPES,
  parseModelDocument,
  parseStoredObject,
  type StoredObject,
} from './index';

type Rec = Record<string, unknown>;
type Data = Rec & { attributes: Rec; geometry: Rec };
const V6 = (v6 as unknown as { objects: StoredObject[] }).objects;
const sampleOf = (type: string): StoredObject => {
  const o = V6.find((x) => x.type === type);
  if (o === undefined) throw new Error(`v6.json has no ${type}`);
  return structuredClone(o);
};
const withData = (type: string, change: (d: Data) => void) => {
  const o = sampleOf(type);
  change(o.data as Data);
  return o;
};
const ok = (o: StoredObject) => parseStoredObject(o).ok;

const CABINET_TYPES = [
  'cabinet_run',
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
  'cabinet_trim',
];

describe('EZD-402 cabinet object schema', () => {
  it('every cabinet type is a model type, new types keep version 6, and v6.json parses whole', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003: the v8 to v9 step // EZD-501: room ceiling data is version 7
    for (const t of CABINET_TYPES) expect(OBJECT_TYPES).toContain(t);
    for (const t of CABINET_TYPES) expect(ok(sampleOf(t))).toBe(true);
    expect(parseModelDocument(structuredClone(v6)).ok).toBe(true);
  });

  it('a box holds code, size, type, face layout, hinge side, finished ends and catalog item', () => {
    const r = parseStoredObject(sampleOf('cabinet_box'));
    expect(r.ok && r.object.type === 'cabinet_box' && r.object.data.attributes).toEqual({
      code: 'SB36',
      boxType: 'sink_base',
      width: 36,
      depth: 24,
      height: 34.5,
      faceLayout: 'false_drawer_doors_2',
      hingeSide: 'pair',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
    });
  });

  it('box types are the eight of S04 Data shown', () => {
    expect([...CABINET_BOX_TYPES]).toEqual([
      'base',
      'wall',
      'tall',
      'vanity',
      'sink_base',
      'drawer_base',
      'corner_blind',
      'appliance_panel',
    ]);
    for (const t of CABINET_BOX_TYPES)
      expect(ok(withData('cabinet_box', (d) => (d.attributes.boxType = t)))).toBe(true);
    expect(ok(withData('cabinet_box', (d) => (d.attributes.boxType = 'island')))).toBe(false);
  });

  it('hinges Left / Pair / Right and finished ends None / Left / Right / Both (S04 Face)', () => {
    for (const h of ['left', 'pair', 'right', 'none'])
      expect(ok(withData('cabinet_box', (d) => (d.attributes.hingeSide = h)))).toBe(true);
    for (const e of ['none', 'left', 'right', 'both'])
      expect(ok(withData('cabinet_box', (d) => (d.attributes.finishedEnds = e)))).toBe(true);
    expect(ok(withData('cabinet_box', (d) => (d.attributes.hingeSide = 'top')))).toBe(false);
    expect(ok(withData('cabinet_box', (d) => (d.attributes.finishedEnds = 'top')))).toBe(false);
  });

  it('sizes are positive; a custom 16 1/2" width is accepted (Round 3)', () => {
    expect(ok(withData('cabinet_box', (d) => (d.attributes.width = 16.5)))).toBe(true);
    for (const f of ['width', 'depth', 'height']) {
      expect(ok(withData('cabinet_box', (d) => (d.attributes[f] = 0)))).toBe(false);
      expect(ok(withData('cabinet_box', (d) => (d.attributes[f] = -1)))).toBe(false);
    }
    expect(ok(withData('cabinet_box', (d) => (d.attributes.code = '')))).toBe(false);
  });

  it('a catalog item is a catalog_item id or none', () => {
    const id = '9b2f7c1e-3a4d-4e5f-8a6b-7c8d9e0f1a2b';
    expect(ok(withData('cabinet_box', (d) => (d.attributes.catalogItemId = id)))).toBe(true);
    expect(ok(withData('cabinet_box', (d) => (d.attributes.catalogItemId = 'SB36-SH')))).toBe(
      false,
    );
  });

  it('a filler carries a scribe allowance from 0 up to its width', () => {
    expect(ok(withData('cabinet_filler', (d) => (d.attributes.scribe = 0)))).toBe(true);
    expect(ok(withData('cabinet_filler', (d) => (d.attributes.scribe = 3)))).toBe(true);
    expect(ok(withData('cabinet_filler', (d) => (d.attributes.scribe = 3.0625)))).toBe(false);
    expect(ok(withData('cabinet_filler', (d) => (d.attributes.scribe = -0.5)))).toBe(false);
    expect(ok(withData('cabinet_filler', (d) => delete d.attributes.scribe))).toBe(false);
  });

  it('panels are end or decorative; trim is toe kick, light rail, crown or valance', () => {
    for (const k of ['end', 'decorative'])
      expect(ok(withData('cabinet_panel', (d) => (d.attributes.kind = k)))).toBe(true);
    expect(ok(withData('cabinet_panel', (d) => (d.attributes.kind = 'appliance')))).toBe(false);
    for (const k of ['toe_kick', 'light_rail', 'crown', 'valance'])
      expect(ok(withData('cabinet_trim', (d) => (d.attributes.kind = k)))).toBe(true);
    expect(ok(withData('cabinet_trim', (d) => (d.geometry.row = 'middle')))).toBe(false);
  });

  it('an open shelf has a whole number of shelves, at least one', () => {
    expect(ok(withData('cabinet_shelf', (d) => (d.attributes.shelfCount = 1)))).toBe(true);
    expect(ok(withData('cabinet_shelf', (d) => (d.attributes.shelfCount = 0)))).toBe(false);
    expect(ok(withData('cabinet_shelf', (d) => (d.attributes.shelfCount = 1.5)))).toBe(false);
  });

  it('a run lists each member once across its rows; unknown fields are refused', () => {
    expect(ok(withData('cabinet_run', (d) => (d.geometry.hostWallId = null)))).toBe(true);
    const dup = withData('cabinet_run', (d) => {
      d.attributes.upper = [(d.attributes.base as string[])[0]!.toUpperCase()];
    });
    expect(ok(dup)).toBe(false);
    expect(ok(withData('cabinet_run', (d) => (d.attributes.name = '  ')))).toBe(false);
    expect(ok(withData('cabinet_run', (d) => (d.geometry.axis = { x: 2, y: 0 })))).toBe(false);
    expect(ok(withData('cabinet_box', (d) => (d.attributes.cost = 120)))).toBe(false);
  });

  it('cabinet objects hold no source_file ids', () => {
    for (const t of CABINET_TYPES) {
      const r = parseStoredObject(sampleOf(t));
      if (!r.ok) throw new Error(`${t} refused`);
      expect(fileRefs(r.object)).toEqual([]);
    }
  });
});

// EZD-3006 (2.5D build spec "Model data > Cabinet": host, offset, group, heightOverride, counter; AC-EZD-3006-1,
// AC-EZD-3006-3). The box is v6.json's SB36 with the AC's values typed in.
const WALL_ID = '9b1f7a0e-2c4d-4e8f-9a6b-1c2d3e4f5a6b';
const RUN_ID = '7c2e8b1f-3d5e-4f90-8b7c-2d3e4f5a6b7c';
const hosted = (change: (d: Data) => void = () => {}) =>
  withData('cabinet_box', (d) => {
    d.geometry = { host: { kind: 'wall', wallId: WALL_ID, side: 'left' }, offset: 18 };
    d.attributes.group = 'base';
    d.attributes.counter = true;
    d.attributes.heightOverride = null;
    change(d);
  });

describe('EZD-3006 cabinet host, offset, group, counter and height override', () => {
  it('AC-EZD-3006-1: a wall-hosted box at 18" with group base, counter and no height override round-trips', () => {
    const o = hosted();
    const r = parseStoredObject(o);
    expect(r.ok).toBe(true);
    if (!r.ok || r.object.type !== 'cabinet_box') throw new Error('refused');
    expect(r.object.data.geometry).toEqual({
      host: { kind: 'wall', wallId: WALL_ID, side: 'left' },
      offset: 18,
    });
    expect(r.object.data.attributes.group).toBe('base');
    expect(r.object.data.attributes.counter).toBe(true);
    expect(r.object.data.attributes.heightOverride).toBeNull();
    expect(r.object.data).toEqual(o.data);
    const again = parseStoredObject({
      id: r.object.id,
      type: r.object.type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data: JSON.parse(JSON.stringify(r.object.data)),
    });
    expect(again.ok && again.object.data).toEqual(o.data);
  });

  it('AC-EZD-3006-1: the right face, a run host and a 6" height override parse', () => {
    expect(ok(hosted((d) => ((d.geometry.host as Rec).side = 'right')))).toBe(true);
    expect(ok(hosted((d) => (d.geometry.host = { kind: 'run', runId: RUN_ID })))).toBe(true);
    expect(ok(hosted((d) => (d.attributes.heightOverride = 36)))).toBe(true);
    for (const g of ['base', 'wall', 'tall', 'appliance'])
      expect(ok(hosted((d) => (d.attributes.group = g)))).toBe(true);
  });

  it('AC-EZD-3006-1: an unknown host kind, a negative offset, an unknown group or a height override of 0 is refused', () => {
    expect(
      ok(hosted((d) => (d.geometry.host = { kind: 'floor', wallId: WALL_ID, side: 'left' }))),
    ).toBe(false);
    expect(ok(hosted((d) => (d.geometry.offset = -1)))).toBe(false);
    expect(ok(hosted((d) => (d.attributes.group = 'vanity')))).toBe(false);
    expect(ok(hosted((d) => (d.attributes.heightOverride = 0)))).toBe(false);
    // Also refused: a wall host with no face or another face, a host with no offset, a counter that is not true/false.
    expect(ok(hosted((d) => ((d.geometry.host as Rec).side = 'center')))).toBe(false);
    expect(ok(hosted((d) => delete (d.geometry.host as Rec).side))).toBe(false);
    expect(ok(hosted((d) => delete d.geometry.offset))).toBe(false);
    expect(ok(hosted((d) => (d.attributes.counter = 'yes')))).toBe(false);
  });

  it('every run member type takes the same geometry', () => {
    for (const t of ['cabinet_filler', 'cabinet_panel', 'cabinet_corner', 'cabinet_shelf']) {
      const o = withData(t, (d) => {
        d.geometry = { host: { kind: 'wall', wallId: WALL_ID, side: 'right' }, offset: 0 };
      });
      expect(ok(o), t).toBe(true);
    }
  });

  it('AC-EZD-3006-3: a box with no geometry, group, counter or height override still parses; the version is still 9', () => {
    const plain = sampleOf('cabinet_box');
    expect('geometry' in (plain.data as Rec)).toBe(false);
    expect(ok(plain)).toBe(true);
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});

// EZD-3007 (2.5D build spec "Model data > Island or peninsula run"; AC-EZD-3007-1, AC-EZD-3007-3). The run is v6.json's
// cabinet run with the AC's values typed in; its host wall is cleared for the island and peninsula cases.
const ATTACHED_WALL_ID = '5d3f9c20-4e6f-4a01-9c8d-3e4f5a6b7c8d';
const runWith = (change: (d: Data) => void) => withData('cabinet_run', change);
const peninsula = (change: (d: Data) => void = () => {}) =>
  runWith((d) => {
    d.geometry.hostWallId = null;
    d.attributes.kind = 'peninsula';
    d.attributes.baseHeight = 36;
    d.attributes.overhang = { front: 12, back: 0, left: 0, right: 0 };
    d.attributes.attachedWallId = ATTACHED_WALL_ID;
    change(d);
  });

describe('EZD-3007 island and peninsula runs', () => {
  it('AC-EZD-3007-1: a peninsula with baseHeight 36, a 12" front overhang and an attached wall parses', () => {
    const o = peninsula();
    const r = parseStoredObject(o);
    expect(r.ok).toBe(true);
    if (!r.ok || r.object.type !== 'cabinet_run') throw new Error('refused');
    expect(r.object.data.attributes.kind).toBe('peninsula');
    expect(r.object.data.attributes.baseHeight).toBe(36);
    expect(r.object.data.attributes.overhang).toEqual({ front: 12, back: 0, left: 0, right: 0 });
    expect(r.object.data.attributes.attachedWallId).toBe(ATTACHED_WALL_ID);
    expect(r.object.data).toEqual(o.data);
  });

  it('AC-EZD-3007-1: an attached wall on an island or a wall run is refused', () => {
    // Explicit island and explicit wall run.
    expect(ok(peninsula((d) => (d.attributes.kind = 'island')))).toBe(false);
    expect(ok(peninsula((d) => (d.attributes.kind = 'wall')))).toBe(false);
    // No kind: off every wall it reads as an island, on a wall as a wall run.
    expect(ok(peninsula((d) => delete d.attributes.kind))).toBe(false);
    expect(
      ok(
        peninsula((d) => {
          delete d.attributes.kind;
          d.geometry.hostWallId = WALL_ID;
        }),
      ),
    ).toBe(false);
    // The same runs with no attached wall parse.
    for (const kind of ['island', 'wall'])
      expect(
        ok(
          peninsula((d) => {
            d.attributes.kind = kind;
            delete d.attributes.attachedWallId;
          }),
        ),
        kind,
      ).toBe(true);
  });

  it('AC-EZD-3007-1: a negative overhang or a baseHeight of 0 is refused', () => {
    for (const side of ['front', 'back', 'left', 'right'])
      expect(ok(peninsula((d) => ((d.attributes.overhang as Rec)[side] = -1))), side).toBe(false);
    expect(ok(peninsula((d) => (d.attributes.baseHeight = 0)))).toBe(false);
    // Also refused: an unknown kind, an overhang missing a side, an attached wall that is not an id.
    expect(ok(peninsula((d) => (d.attributes.kind = 'bar')))).toBe(false);
    expect(ok(peninsula((d) => delete (d.attributes.overhang as Rec).back))).toBe(false);
    expect(ok(peninsula((d) => (d.attributes.attachedWallId = 'north wall')))).toBe(false);
  });

  it('AC-EZD-3007-3: a run-hosted box parses with a position and a rotation', () => {
    const o = hosted((d) => {
      d.geometry = {
        host: { kind: 'run', runId: RUN_ID },
        offset: 24,
        position: { x: 73.75, y: 93.75 },
        rotation: 90,
      };
    });
    const r = parseStoredObject(o);
    expect(r.ok).toBe(true);
    if (!r.ok || r.object.type !== 'cabinet_box') throw new Error('refused');
    expect(r.object.data.geometry).toEqual({
      host: { kind: 'run', runId: RUN_ID },
      offset: 24,
      position: { x: 73.75, y: 93.75 },
      rotation: 90,
    });
    // Either alone also parses on a run host.
    expect(
      ok(
        hosted(
          (d) => (d.geometry = { host: { kind: 'run', runId: RUN_ID }, offset: 0, rotation: 0 }),
        ),
      ),
    ).toBe(true);
    expect(
      ok(
        hosted(
          (d) =>
            (d.geometry = {
              host: { kind: 'run', runId: RUN_ID },
              offset: 0,
              position: { x: 1, y: 2 },
            }),
        ),
      ),
    ).toBe(true);
  });

  it('AC-EZD-3007-3: a position or a rotation on a wall-hosted box is refused', () => {
    expect(ok(hosted())).toBe(true);
    expect(ok(hosted((d) => (d.geometry.position = { x: 73.75, y: 93.75 })))).toBe(false);
    expect(ok(hosted((d) => (d.geometry.rotation = 0)))).toBe(false);
    // The same holds for every run member type.
    for (const t of ['cabinet_filler', 'cabinet_panel', 'cabinet_corner', 'cabinet_shelf'])
      expect(
        ok(
          withData(t, (d) => {
            d.geometry = {
              host: { kind: 'wall', wallId: WALL_ID, side: 'right' },
              offset: 0,
              rotation: 0,
            };
          }),
        ),
        t,
      ).toBe(false);
  });

  it('a rotation outside 0 to under 360 degrees is refused', () => {
    const at = (rotation: number) =>
      hosted((d) => (d.geometry = { host: { kind: 'run', runId: RUN_ID }, offset: 0, rotation }));
    expect(ok(at(359.5))).toBe(true);
    expect(ok(at(360))).toBe(false);
    expect(ok(at(-90))).toBe(false);
  });

  it('AC-EZD-3007-4: a run with none of the new fields still parses; the version is still 9', () => {
    const plain = sampleOf('cabinet_run');
    const attrs = (plain.data as Data).attributes;
    for (const k of ['kind', 'baseHeight', 'overhang', 'attachedWallId'])
      expect(k in attrs).toBe(false);
    expect(ok(plain)).toBe(true);
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
