// EZD-3126 AC-EZD-3126-1 (2.5D build spec "Selection types", row Color: "Name, brand and code, hex value, sheen";
// ticket spec_ref "saving through the EZD-3124 routes"). The record the color form builds (editor/inspector/
// color-form.ts) saves as exactly one material_selection row of kind color with every value, and an edit of its hex
// changes that row in place (no second row), so every slot holding its id reads the new color. The table's company
// isolation is EZD-3124's (material-selections.db.test.ts); no new table or policy here.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { colorInputOf } from '../../editor/inspector/color-form';
import type { Database } from '../db/database.types';
import { createSelection, updateSelection } from './material-selections';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-3126 a color from the form saves one color row', () => {
  let pA = '';
  let sEditor: Session;

  beforeAll(async () => {
    const tA = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    const editor = await createMember({ tenantId: tA, scope: 'all' });
    sEditor = await signIn(editor.email);
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const rowsOf = async () => {
    const { data, error } = await adminDb()
      .from('material_selection')
      .select('id, kind, name, data')
      .eq('project_id', pA);
    if (error) throw error;
    return data;
  };

  it('AC-EZD-3126-1 one material_selection row of kind color, and an edit of its hex changes that row', async () => {
    const input = colorInputOf({
      name: 'Cabinet white',
      brand: 'Sherwin-Williams',
      code: 'SW 7008',
      hex: '#EDEAE0',
      sheen: 'semi_gloss',
    });
    if (input === null) throw new Error('form refused');
    const made = await createSelection(db(sEditor), { projectId: pA, selection: input });
    if (!made.ok) throw new Error(`refused: ${made.code}`);
    expect(await rowsOf()).toEqual([
      {
        id: made.value.id,
        kind: 'color',
        name: 'Cabinet white',
        data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'semi_gloss' },
      },
    ]);

    const edited = colorInputOf({
      name: 'Cabinet white',
      brand: 'Sherwin-Williams',
      code: 'SW 7008',
      hex: '#F2F0E6',
      sheen: 'semi_gloss',
    })!;
    const r = await updateSelection(db(sEditor), { projectId: pA, selectionId: made.value.id, selection: edited });
    if (!r.ok) throw new Error(`update refused: ${r.code}`);
    const rows = await rowsOf();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: made.value.id, data: { hex: '#F2F0E6' } });
  });
});
