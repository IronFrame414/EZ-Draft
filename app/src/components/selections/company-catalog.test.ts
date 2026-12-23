// EZD-3131 AC-EZD-3131-1, AC-EZD-3131-2: the picker lists the project's own selections, then the company's under them;
// Save to company catalog posts { projectId, selectionId }; choosing a company selection posts { sourceSelectionId } to
// the project and gives the slot value of the copy, never the company row's id.
import { describe, expect, it, vi } from 'vitest';
import type { MaterialSelection } from '../../lib/selections/kinds';
import { chooseFromCatalog, pickerGroups, saveToCatalog } from './company-catalog';

const P = '11111111-1111-4111-8111-111111111111';
const C = '55555555-5555-4555-8555-555555555555';
const COPY = '66666666-6666-4666-8666-666666666666';
const row = (id: string, projectId: string | null, sourceSelectionId: string | null = null) =>
  ({
    id,
    projectId,
    sourceSelectionId,
    kind: 'color',
    name: id,
    data: { brand: null, code: null, hex: '#FFFFFF', sheen: null },
    createdAt: '2026-12-23T12:00:00Z',
    updatedAt: '2026-12-23T12:00:00Z',
  }) as MaterialSelection;

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('EZD-3131 company catalog in the picker', () => {
  it('AC-EZD-3131-1 lists the project rows first and the company rows under them', () => {
    const groups = pickerGroups([row('a', P), row('b', P)], [row('c', null), row('d', null)]);
    expect(groups.project.map((s) => s.id)).toEqual(['a', 'b']);
    expect(groups.company.map((s) => s.id)).toEqual(['c', 'd']);
  });

  it('AC-EZD-3131-1 Save to company catalog posts the project selection and answers the company row', async () => {
    const f = answer(201, { selection: row(C, null) });
    const r = await saveToCatalog(f, { projectId: P, selectionId: 'a' });
    expect(f).toHaveBeenCalledWith('/api/company/material-selections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: P, selectionId: 'a' }),
    });
    expect(r).toEqual({ ok: true, value: row(C, null) });
  });

  it('AC-EZD-3131-2 choosing a company selection gives the slot value of the project copy', async () => {
    const f = answer(201, { selection: row(COPY, P, C) });
    const r = await chooseFromCatalog(f, { projectId: P, companySelectionId: C });
    expect(f).toHaveBeenCalledWith(`/api/projects/${P}/material-selections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceSelectionId: C }),
    });
    expect(r).toEqual({ ok: true, value: { selectionId: COPY } });
  });

  it('AC-EZD-3131-3 a refusal is passed back with its status and code', async () => {
    const f = answer(403, {
      error: { code: 'permission_denied', message_key: 'error.not_authorized' },
    });
    expect(await saveToCatalog(f, { projectId: P, selectionId: 'a' })).toEqual({
      ok: false,
      status: 403,
      code: 'permission_denied',
    });
  });
});
