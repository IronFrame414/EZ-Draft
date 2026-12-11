// EZD-1414 (AC-EZD-1414-1 "... opens its location"; vault/build/assumptions/EZD-1414.md Settled "The list": "Show on
// plan" zooms to the pin xy (at least 400%, EZD-310 precedent); "How a conflict leaves the list": Mark resolved). The
// plan stand-in keeps a view as the plan does (lib view.ts: region = (model - view) * ppi, y down; 100% = 1 px per inch
// here) on an 800 x 600 region.
import { describe, expect, it } from 'vitest';
import type { FieldConflictView, FieldConflictsView } from '../../lib/field-conflicts/types';
import { createConflictsUi, loadConflicts, resolveConflict, showOnPlan, shownOf } from './conflicts-ui';

function plan(start: { x: number; y: number; ppi: number }) {
  let view = { ...start };
  const W = 800;
  const H = 600;
  const centre = () => ({ x: view.x + W / 2 / view.ppi, y: view.y - H / 2 / view.ppi });
  return {
    getView: () => ({ ...view }),
    setView: (v: typeof view) => {
      view = { ...v };
    },
    getViewCenter: centre,
    getZoomPercent: () => Math.round(view.ppi * 100),
    setZoomPercent: (p: number) => {
      const c = centre();
      const ppi = p / 100;
      view = { x: c.x - W / 2 / ppi, y: c.y + H / 2 / ppi, ppi };
    },
  };
}

const conflict = (id: string): FieldConflictView => ({
  id,
  objectId: null,
  object: { kind: 'none' },
  roomName: 'Kitchen',
  measured: 36.25,
  drawing: 36,
  delta: 0.25,
  xy: { x: 120, y: 48 },
  note: null,
  photoUrl: null,
  flaggedBy: 'Luis Ortega',
  flaggedAt: '2026-12-10T19:14:00Z',
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('EZD-1414 Show on plan', () => {
  it('zooms a fitted plan to 400% with the pin at the centre', () => {
    const h = plan({ x: -100, y: 300, ppi: 1 });
    showOnPlan(h, { x: 120, y: 48 });
    expect(h.getZoomPercent()).toBe(400);
    expect(h.getViewCenter().x).toBeCloseTo(120, 9);
    expect(h.getViewCenter().y).toBeCloseTo(48, 9);
  });

  it('keeps a closer zoom and only centres the pin', () => {
    const h = plan({ x: 0, y: 0, ppi: 8 });
    showOnPlan(h, { x: -30, y: 200.5 });
    expect(h.getZoomPercent()).toBe(800);
    expect(h.getViewCenter().x).toBeCloseTo(-30, 9);
    expect(h.getViewCenter().y).toBeCloseTo(200.5, 9);
  });
});

describe('EZD-1414 the list and Mark resolved', () => {
  it('reads the list; a failed read says so', async () => {
    const ui = createConflictsUi();
    const view: FieldConflictsView = { conflicts: [conflict('c1')], canResolve: true };
    await loadConflicts(ui, 'p1', (async (url: string) => {
      expect(url).toBe('/api/projects/p1/field-conflicts');
      return json(200, view);
    }) as typeof fetch);
    expect(ui.get().load).toEqual({ kind: 'ready', view });

    const failed = createConflictsUi();
    await loadConflicts(failed, 'p1', (async () => json(500, {})) as typeof fetch);
    expect(failed.get().load).toEqual({ kind: 'failed' });
  });

  it('Mark resolved posts to the pin, takes it off the list and drops its marker', async () => {
    const ui = createConflictsUi();
    ui.update({
      load: { kind: 'ready', view: { conflicts: [conflict('c1'), conflict('c2')], canResolve: true } },
      shownId: 'c1',
    });
    const calls: string[] = [];
    const ok = await resolveConflict(ui, 'p1', 'c1', (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (init?.method === 'POST') return json(200, { status: 'resolved' });
      return json(200, { conflicts: [conflict('c2')], canResolve: true });
    }) as typeof fetch);
    expect(ok).toBe(true);
    expect(calls).toEqual(['POST /api/projects/p1/field-conflicts/c1', 'GET /api/projects/p1/field-conflicts']);
    const s = ui.get();
    expect(s.load.kind === 'ready' && s.load.view.conflicts.map((c) => c.id)).toEqual(['c2']);
    expect(shownOf(s)).toBeNull();
    expect(s.busyId).toBeNull();
  });

  it('a refused Mark resolved keeps the row and shows the reason on it', async () => {
    const ui = createConflictsUi();
    ui.update({ load: { kind: 'ready', view: { conflicts: [conflict('c1')], canResolve: true } } });
    const ok = await resolveConflict(ui, 'p1', 'c1', (async () =>
      json(404, { error: { code: 'conflict_not_found', message_key: 'office.field_conflicts.not_found' } })) as typeof fetch);
    expect(ok).toBe(false);
    expect(ui.get().error).toEqual({ id: 'c1', message: 'office.field_conflicts.not_found' });
    const s = ui.get();
    expect(s.load.kind === 'ready' && s.load.view.conflicts).toHaveLength(1);
  });
});
