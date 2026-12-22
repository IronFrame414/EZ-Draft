// EZD-3014a (AC-EZD-3014a-1, AC-EZD-3014a-2): after the local database seeds from empty, every model object of the
// seeded projects is stored in the new model shape (seed-model-shapes.ts). Expected values: the 2.5D build spec
// "Storage" and audit decision 8 (seeded projects rebuilt in the new shapes, stored at the current version); each
// seeded project has the one floor the first-floor trigger gives it (EZD-120a), in the v9 sample's floor shape.
// Admin client as seed.test.ts; rows are only read and filtered by the seeded ids.
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { SEED_PROJECT_COUNT, seedProjectId } from '../../../test-utils/seed-ids';
import { seedModelShapeProblems } from './seed-model-shapes';

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL as string;
const secret = () => process.env.SUPABASE_SECRET_KEY as string;
const ids = Array.from({ length: SEED_PROJECT_COUNT }, (_, k) => seedProjectId(k + 1));

describe('EZD-3014a seeded model objects', () => {
  it('AC-EZD-3014a-1, AC-EZD-3014a-2: the seeded database holds every seeded project model in the version 9 shapes', async () => {
    const admin = createClient(url(), secret(), { auth: { persistSession: false } });
    const rows = await admin
      .from('model_object')
      .select('project_id, object_id, type, data, schema_version, deleted')
      .in('project_id', ids)
      .order('project_id')
      .range(0, 9999);
    expect(rows.error).toBeNull();
    const objects = rows.data ?? [];
    expect(objects.length).toBeGreaterThanOrEqual(SEED_PROJECT_COUNT);

    const problems = objects.flatMap((r) =>
      seedModelShapeProblems({
        id: r.object_id,
        type: r.type,
        schema_version: r.schema_version,
        data: r.data,
      } satisfies StoredObject),
    );
    expect(problems).toEqual([]);

    const floors = objects.filter((r) => r.type === 'floor' && !r.deleted);
    expect(new Set(floors.map((r) => r.project_id)).size).toBe(SEED_PROJECT_COUNT);
    expect(floors).toHaveLength(SEED_PROJECT_COUNT);
    for (const f of floors) {
      expect(f.schema_version).toBe(CURRENT_SCHEMA_VERSION);
      expect(f.data).toEqual({ name: 'Floor 1', order: 1, heightToNext: null });
    }
  });
});
