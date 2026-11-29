// EZD-724 (13a #10 "dimensions still come from a scan or scaled PDF rather than typed or laser entry"): a wall an
// import read off a scan carries lengthSource; typing its Length in the inspector removes it from that wall only.
import { NO_NUMBERS, type WallData } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { inspectorEditChanges, type InspectorEdit } from './inspector-edits';
import { F1, idSeq, roomObjects, uid } from './test-utils/fixtures';

function scanned(): Map<string, ObjectValue> {
  const m = roomObjects();
  for (const id of [uid(1), uid(2)]) {
    const v = m.get(id)!;
    const d = v.data as unknown as WallData;
    m.set(id, { ...v, data: { ...d, attributes: { ...d.attributes, lengthSource: 'scan' } } as never });
  }
  return m;
}

const sourceAfter = (edit: InspectorEdit, id: string) => {
  const r = inspectorEditChanges({ objects: scanned(), level: F1, ids: [uid(1)], edit, newId: idSeq(900), highs: NO_NUMBERS });
  if (!r.ok) throw new Error(r.reason);
  const c = r.changes.find((x) => x.id === id);
  return c?.value ? (c.value.data as unknown as WallData).attributes.lengthSource : 'unchanged';
};

describe('EZD-724 a typed wall length is no longer drawn-only', () => {
  it('typing Length removes the scan source from that wall; the neighbour it moves keeps its own', () => {
    expect(sourceAfter({ field: 'wallLength', inches: 150 }, uid(1))).toBeUndefined();
    expect(sourceAfter({ field: 'wallLength', inches: 150 }, uid(2))).toBe('scan');
  });

  it('another wall field leaves the source', () => {
    expect(sourceAfter({ field: 'wallHeight', inches: 108 }, uid(1))).toBe('scan');
  });
});
