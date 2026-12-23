// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the three model-change helpers the editor's first
// download uses (a new object's id, a level's walls and rooms as model objects for the gap boxes, a dimension's
// change for the auto dimensions), moved unchanged out of model-changes.ts, so the edit builders there load with the
// drawing engine and the other lazy parts that use them. model-changes.ts still exports all three.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type DimensionObject,
  type ModelObject,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';

export function newObjectId(): string {
  return crypto.randomUUID();
}

export function toModelObjects(objects: Objects, level: string): ModelObject[] {
  const lvl = level.toLowerCase();
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const keep =
      v.type === 'room' ||
      // EZD-3026: the level's room lines, which close rooms as walls do.
      ((v.type === 'wall' || v.type === 'room_line') &&
        typeof v.data.level === 'string' &&
        v.data.level.toLowerCase() === lvl);
    if (!keep) continue;
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

export const dimensionChange = (o: DimensionObject): Change => ({
  id: o.id,
  value: {
    type: 'dimension',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: o.data as unknown as Record<string, unknown>,
  },
});
