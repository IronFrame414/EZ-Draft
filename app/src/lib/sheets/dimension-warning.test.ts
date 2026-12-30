// EZD-724 (AC-EZD-724-1 "Dismissed warning stays hidden for that set", AC-EZD-724-2 "it is gone after issue"; S13
// Validation "Non-blocking warnings: 'All dimensions typed'"; S13 Decision 3; 13a #10 "some dimensions still come from
// a scan or scaled PDF rather than typed or laser entry"; board S13Sheets checklist: the row is second, under the title
// block, amber, "All dimensions typed"; vault/build/assumptions/EZD-724.md Settled): the warning's pure rules.
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject, type SheetSetData } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import {
  acknowledgeDimensions,
  drawnOnlyDimensions,
  issueChecklist,
  livePermitSet,
  unacknowledgedDimensions,
  type IssueFacts,
} from './issue-checklist';
import { defaultSheetSetData } from './sheet-set';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F1 = uid(900);
const WALL_SCAN = uid(1);
const WALL_TYPED = uid(2);

function parsed(id: string, type: string, data: unknown): ModelObject {
  const r = parseStoredObject({ id, type, schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!r.ok) throw new Error(`bad ${type} ${id}`);
  return r.object;
}

const wall = (id: string, y: number, lengthSource?: 'scan' | 'pdf') =>
  parsed(id, 'wall', {
    geometry: { start: { x: 0, y }, end: { x: 120, y } },
    status: 'existing',
    level: F1,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'left',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [{ material: 'stud', thickness: 4.5 }],
      ...(lengthSource === undefined ? {} : { lengthSource }),
    },
  });

const faceDim = (id: string, wallId: string, override: string | null = null) =>
  parsed(id, 'dimension', {
    geometry: { kind: 'wall_face', wallId, face: 'left' },
    status: 'existing',
    level: F1,
    attributes: { kind: 'linear', offset: 12, override, auto: null, room: null },
  });

const pointsDim = (id: string) =>
  parsed(id, 'dimension', {
    geometry: { kind: 'points', from: { x: 0, y: 0 }, to: { x: 60, y: 0 } },
    status: 'existing',
    level: F1,
    attributes: { kind: 'linear', offset: 12, override: null, auto: null, room: null },
  });

const MODEL = [
  wall(WALL_SCAN, 0, 'scan'),
  wall(WALL_TYPED, 120),
  faceDim(uid(12), WALL_SCAN),
  faceDim(uid(11), WALL_SCAN),
  faceDim(uid(13), WALL_SCAN, `10'-0"`),
  faceDim(uid(14), WALL_TYPED),
  pointsDim(uid(15)),
];

const facts: IssueFacts = {
  sheets: ['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0'],
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-11-26T15:41:00Z', open: 0, accepted: 0 },
  orphans: [],
  loadCalc: null,
  engineerLettersMissing: 0,
  rendersAwaiting: 0,
};

describe('EZD-724 drawn-only dimensions', () => {
  it('a dimension with no typed value that measures a scanned wall is drawn-only; typed or other walls are not', () => {
    expect(drawnOnlyDimensions(MODEL)).toEqual([uid(11), uid(12)]);
  });

  it('a wall read off a scaled PDF counts the same; with no scanned or PDF wall nothing is drawn-only', () => {
    expect(drawnOnlyDimensions([wall(WALL_SCAN, 0, 'pdf'), faceDim(uid(11), WALL_SCAN)])).toEqual([uid(11)]);
    expect(drawnOnlyDimensions([wall(WALL_SCAN, 0), faceDim(uid(11), WALL_SCAN)])).toEqual([]);
  });
});

describe('EZD-724 the All dimensions typed row', () => {
  it('shows second, amber, with Show, and never blocks issue', () => {
    const c = issueChecklist({ ...facts, dimensions: { drawnOnly: [uid(11)], acknowledged: [] } });
    expect(c.rows.map((r) => r.id).slice(0, 2)).toEqual(['title_block', 'dimensions']);
    const row = c.rows[1]!;
    expect(row.status).toBe('warning');
    expect(row.link).toBe('show');
    expect(row.detail.count).toBe(1);
    expect(c.blocked).toBe(false);
    expect(c.gates).toEqual([]);
  });

  it('AC-EZD-724-1: dismissed (acknowledged on the set) it is hidden; a new drawn-only dimension brings it back', () => {
    const acknowledged = [uid(11), uid(12)];
    expect(unacknowledgedDimensions({ drawnOnly: [uid(11), uid(12)], acknowledged })).toEqual([]);
    const hidden = issueChecklist({ ...facts, dimensions: { drawnOnly: [uid(11), uid(12)], acknowledged } });
    expect(hidden.rows.some((r) => r.id === 'dimensions')).toBe(false);
    const back = issueChecklist({ ...facts, dimensions: { drawnOnly: [uid(11), uid(12), uid(16)], acknowledged } });
    const row = back.rows.find((r) => r.id === 'dimensions')!;
    expect(row.detail.count).toBe(1);
    expect(row.detail.ids).toEqual([uid(16)]);
  });

  it('ids are compared without case', () => {
    expect(unacknowledgedDimensions({ drawnOnly: [uid(11)], acknowledged: [uid(11).toUpperCase()] })).toEqual([]);
  });

  it('an answer without dimension facts has no row', () => {
    expect(issueChecklist(facts).rows.some((r) => r.id === 'dimensions')).toBe(false);
  });
});

describe('EZD-724 the set keeps the acknowledged dimensions', () => {
  it('acknowledging adds the ids once, keeps the earlier ones and the rest of the set, and stays a valid set', () => {
    const set: SheetSetData = { ...defaultSheetSetData('permit'), size: '24x36', acknowledgedDimensions: [uid(11)] };
    const next = acknowledgeDimensions(set, [uid(11), uid(12)]);
    expect(next.acknowledgedDimensions).toEqual([uid(11), uid(12)]);
    expect(next.size).toBe('24x36');
    expect(parseStoredObject({ id: uid(50), type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data: next }).ok)
      .toBe(true);
  });

  it('a stored set without the field is still valid (schema version unchanged)', () => {
    const r = parseStoredObject({
      id: uid(50),
      type: 'sheet_set',
      schema_version: CURRENT_SCHEMA_VERSION,
      data: defaultSheetSetData('permit'),
    });
    expect(r.ok).toBe(true);
  });

  it('the live permit set is the lowest id of kind permit', () => {
    const set = (id: string, kind: 'permit' | 'client') => parsed(id, 'sheet_set', defaultSheetSetData(kind));
    expect(livePermitSet([set(uid(53), 'permit'), set(uid(51), 'client'), set(uid(52), 'permit')])?.id).toBe(uid(52));
    expect(livePermitSet([set(uid(51), 'client')])).toBeNull();
  });
});
