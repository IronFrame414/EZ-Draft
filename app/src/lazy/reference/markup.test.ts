// EZD-907 (S11 Permissions, Decisions 4 and 6, States "View-only", "Offline"; vault/build/assumptions/EZD-907.md
// Settled "Tool geometry" (dim labelled at plan precision 1/2", 03g), "Comment pin number and bubble" (board "Josh ·
// 1"), "Markup tab and This project row" (groups Clouds, Comments, Arrows, Text, Dimensions; board "2 clouds · 3
// pins"), "Delete and edit", "Offline", "Live updates"): the markup layer's pure rules and its device store.
// Expected values come from those rows and 03g's rounding (to the nearest 1/2").
import { describe, expect, it, vi } from 'vitest';
import {
  MARKUP_TOOLS,
  dimLabel,
  firstName,
  groupMarkups,
  markupAnchor,
  markupCounts,
  mayDelete,
  toolState,
  type Markup,
} from './markup';
import { createMarkupStore } from './markup-store';
import { arrowPath, cloudBoundary, cloudPath, dimPath } from './MarkupLayer';

const m = (id: string, kind: Markup['kind'], extra: Partial<Markup> = {}): Markup => ({
  id,
  kind,
  geometry: { at: { x: 0, y: 0 } },
  text: null,
  number: null,
  authorId: 'u1',
  authorName: 'Josh Bishop',
  createdAt: '2026-12-03T10:00:00Z',
  ...extra,
});

describe('EZD-907 markup rules', () => {
  it('EZD-907 the Markup tab groups in order Clouds, Comments, Arrows, Text, Dimensions, then cabinet tags, without empty groups', () => {
    const list = [
      m('k', 'cabinet_tag'),
      m('d', 'dim'),
      m('t', 'text'),
      m('c1', 'cloud'),
      m('p', 'comment'),
      m('c2', 'cloud'),
    ];
    expect(groupMarkups(list).map((g) => [g.kind, g.items.map((i) => i.id)])).toEqual([
      ['cloud', ['c1', 'c2']],
      ['comment', ['p']],
      ['text', ['t']],
      ['dim', ['d']],
      ['cabinet_tag', ['k']],
    ]);
    expect(groupMarkups([])).toEqual([]);
  });

  it('EZD-907 the This project row counts clouds and pins (board "2 clouds · 3 pins")', () => {
    const list = [
      m('a', 'cloud'),
      m('b', 'cloud'),
      m('c', 'comment'),
      m('d', 'comment'),
      m('e', 'comment'),
      m('f', 'arrow'),
      m('g', 'dim'),
    ];
    expect(markupCounts(list)).toEqual({ clouds: 2, pins: 3 });
  });

  it('EZD-907 the bubble uses the first name (board "Josh · 1")', () => {
    expect(firstName('Josh Bishop')).toBe('Josh');
    expect(firstName('  Ana  ')).toBe('Ana');
    expect(firstName(null)).toBe('');
  });

  it('EZD-907 a dimension reads its length at plan precision 1/2" (03g)', () => {
    expect(dimLabel(41.3)).toBe(`3' 5 1/2"`);
    expect(dimLabel(41.2)).toBe(`3' 5"`);
    expect(dimLabel(120)).toBe(`10' 0"`);
    expect(dimLabel(7.75)).toBe(`8"`);
  });

  it('EZD-907 a markup zooms to the middle of its points', () => {
    expect(markupAnchor({ geometry: { a: { x: 0, y: 0 }, b: { x: 48, y: 24 } } })).toEqual({
      x: 24,
      y: 12,
    });
    expect(markupAnchor({ geometry: { at: { x: 5, y: 6 } } })).toEqual({ x: 5, y: 6 });
    expect(markupAnchor({ geometry: {} })).toBeNull();
  });

  it('EZD-907 the tool bar is Pick, Cloud, Comment, Arrow, Text, Dimension (S11 Decision 4 without Convert)', () => {
    expect(MARKUP_TOOLS).toEqual(['pick', 'cloud', 'comment', 'arrow', 'text', 'dim']);
  });

  it('EZD-907 without the lock clouds, arrows, text and dims are off and comments stay on (R24 #16)', () => {
    const noLock = { canAdd: true, holdsLock: false, online: true };
    expect(toolState('comment', noLock)).toEqual({ enabled: true, note: null });
    for (const k of ['cloud', 'arrow', 'text', 'dim'] as const)
      expect(toolState(k, noLock)).toEqual({ enabled: false, note: 'lock' });
    const held = { canAdd: true, holdsLock: true, online: true };
    for (const k of MARKUP_TOOLS) expect(toolState(k, held).enabled).toBe(true);
    // EZD-2185 (audit N14): offline the lock holder keeps clouds, arrows, text and dims (queued on the device);
    // comments need connection; without the lock every markup tool is off offline.
    const offline = { canAdd: true, holdsLock: true, online: false };
    expect(toolState('comment', offline)).toEqual({ enabled: false, note: 'offline' });
    for (const k of ['cloud', 'arrow', 'text', 'dim'] as const)
      expect(toolState(k, offline)).toEqual({ enabled: true, note: null });
    for (const k of ['cloud', 'comment', 'arrow', 'text', 'dim'] as const)
      expect(toolState(k, { ...offline, holdsLock: false })).toEqual({
        enabled: false,
        note: 'offline',
      });
    // Without Add markup only Pick.
    expect(toolState('comment', { canAdd: false, holdsLock: true, online: true }).enabled).toBe(
      false,
    );
    expect(toolState('pick', { canAdd: false, holdsLock: false, online: false }).enabled).toBe(
      true,
    );
  });

  it('EZD-907 a comment is deleted by its author or Edit model; a cloud needs Add markup and the lock', () => {
    const o = { me: 'u1', canAdd: true, canEditModel: false, holdsLock: false, online: true };
    expect(mayDelete({ kind: 'comment', authorId: 'u1' }, o)).toBe(true);
    expect(mayDelete({ kind: 'comment', authorId: 'u2' }, o)).toBe(false);
    expect(mayDelete({ kind: 'comment', authorId: 'u2' }, { ...o, canEditModel: true })).toBe(true);
    expect(mayDelete({ kind: 'cloud', authorId: 'u1' }, o)).toBe(false);
    expect(mayDelete({ kind: 'cloud', authorId: 'u2' }, { ...o, holdsLock: true })).toBe(true);
    expect(mayDelete({ kind: 'comment', authorId: 'u1' }, { ...o, online: false })).toBe(false);
    // EZD-2185: offline the lock holder may still delete a cloud (queued); never a comment, even with Edit model.
    const away = { ...o, online: false, holdsLock: true, canEditModel: true };
    expect(mayDelete({ kind: 'cloud', authorId: 'u2' }, away)).toBe(true);
    expect(mayDelete({ kind: 'comment', authorId: 'u1' }, away)).toBe(false);
    expect(mayDelete({ kind: 'cloud', authorId: 'u2' }, { ...away, holdsLock: false })).toBe(false);
  });

  it('EZD-907 shape paths: a counter-clockwise cloud outline, an arrow head at the second point, dim ticks', () => {
    expect(cloudBoundary({ x: 48, y: 24 }, { x: 0, y: 0 })).toEqual([
      { x: 0, y: 0 },
      { x: 48, y: 0 },
      { x: 48, y: 24 },
      { x: 0, y: 24 },
    ]);
    // 48 x 24 at a 12" chord: 4 + 2 + 4 + 2 scallops, each its own move.
    expect(cloudPath({ x: 0, y: 0 }, { x: 48, y: 24 }, 12).match(/M/g)).toHaveLength(12);
    expect(arrowPath({ x: 0, y: 0 }, { x: 10, y: 0 }, 2)).toBe('M0 0 L10 0 M8 1 L10 0 L8 -1');
    expect(dimPath({ x: 0, y: 0 }, { x: 10, y: 0 }, 2)).toBe('M0 0 L10 0 M0 -1 L0 1 M10 -1 L10 1');
    expect(arrowPath({ x: 1, y: 1 }, { x: 1, y: 1 }, 2)).toBe('');
  });
});

describe('EZD-907 markup store', () => {
  const listBody = (markups: unknown[]) => ({
    markups,
    canAdd: true,
    canEditModel: false,
    me: 'u1',
  });

  it('EZD-907 loads the reference markup, and reads again after its own write (Settled "Live updates")', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let rows: unknown[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (init?.method === 'POST') {
        rows = [
          m('p1', 'comment', { number: 1, text: 'Hold 42"', geometry: { at: { x: 1, y: 2 } } }),
        ];
        return Response.json({ id: 'p1', number: 1 }, { status: 201 });
      }
      return Response.json(listBody(rows), { status: 200 });
    }) as unknown as typeof fetch;
    const store = createMarkupStore('proj', fetchImpl);
    await store.load('ref');
    // A drawing in feet: 12 inches per unit (the manifest's units.inchesPerUnit).
    store.setUnits(12);
    expect(store.get()).toMatchObject({ status: 'ready', markups: [], canAdd: true, me: 'u1' });
    expect(calls[0]?.url).toBe('/api/projects/proj/markups?reference=ref');
    const ok = await store.add({
      kind: 'comment',
      geometry: { at: { x: 12, y: 24 } },
      text: 'Hold 42"',
      lockEpoch: null,
    });
    expect(ok).toBe(true);
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      referenceId: 'ref',
      kind: 'comment',
      geometry: { at: { x: 1, y: 2 } },
      text: 'Hold 42"',
      lockEpoch: null,
    });
    expect(store.get().markups.map((x) => x.id)).toEqual(['p1']);
    // Saved in the DXF's units (1, 2 feet), held on the device in the file's inches.
    expect(store.get().markups[0]?.geometry).toEqual({ at: { x: 12, y: 24 } });
    expect(store.get().error).toBeNull();
  });

  it('EZD-907 geometry is saved in the DXF units: points and a dim length divided by inches per unit, read back times it', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const stored = [
      m('d1', 'dim', { geometry: { from: { x: 0, y: 0 }, to: { x: 3, y: 4 }, length: 5 } }),
    ];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (init?.method === 'POST') return Response.json({ id: 'x', number: null }, { status: 201 });
      return Response.json(listBody(stored), { status: 200 });
    }) as unknown as typeof fetch;
    const store = createMarkupStore('proj', fetchImpl);
    await store.load('ref');
    // Before the files say their units nothing is shown and nothing is saved.
    expect(store.get().markups).toEqual([]);
    expect(
      await store.add({
        kind: 'cloud',
        geometry: { a: { x: 0, y: 0 }, b: { x: 1, y: 1 } },
        text: null,
        lockEpoch: 1,
      }),
    ).toBe(false);
    expect(calls).toHaveLength(1);
    // Millimetres: 1 / 25.4 inch per unit.
    store.setUnits(1 / 25.4);
    expect(store.get().markups[0]?.geometry.length).toBeCloseTo(5 / 25.4, 9);
    store.setUnits(12);
    expect(store.get().markups[0]?.geometry).toEqual({
      from: { x: 0, y: 0 },
      to: { x: 36, y: 48 },
      length: 60,
    });
    await store.add({
      kind: 'dim',
      geometry: { from: { x: 0, y: 0 }, to: { x: 36, y: 48 }, length: 60 },
      text: null,
      lockEpoch: 2,
    });
    expect(JSON.parse(String(calls.at(-2)?.init?.body)).geometry).toEqual({
      from: { x: 0, y: 0 },
      to: { x: 3, y: 4 },
      length: 5,
    });
  });

  it('EZD-907 Edit sends a comment\'s new text and reads the list again (Settled "Delete and edit")', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (init?.method === 'PATCH') return Response.json({}, { status: 200 });
      return Response.json(listBody([]), { status: 200 });
    }) as unknown as typeof fetch;
    const store = createMarkupStore('proj', fetchImpl);
    await store.load('ref');
    expect(await store.editText('p1', 'Hold 36"')).toBe(true);
    expect(calls[1]?.url).toBe('/api/projects/proj/markups/p1');
    expect(calls[1]?.init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ text: 'Hold 36"' });
    expect(calls[2]?.url).toBe('/api/projects/proj/markups?reference=ref');
    expect(store.get().error).toBeNull();
  });

  it('EZD-907 a cloud refused with 409 keeps the list and the stale_lock_epoch code for the note', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
      init?.method === 'POST'
        ? Response.json(
            { error: { code: 'stale_lock_epoch', message_key: 'error.stale_lock_epoch' } },
            { status: 409 },
          )
        : Response.json(listBody([]), { status: 200 }),
    ) as unknown as typeof fetch;
    const store = createMarkupStore('proj', fetchImpl);
    await store.load('ref');
    store.setUnits(1);
    const ok = await store.add({
      kind: 'cloud',
      geometry: { a: { x: 0, y: 0 }, b: { x: 4, y: 4 } },
      text: null,
      lockEpoch: 3,
    });
    expect(ok).toBe(false);
    expect(store.get().error).toBe('stale_lock_epoch');
    expect(store.get().markups).toEqual([]);
  });

  it('EZD-907 the eye and the selection are view state; focus reaches the layer', () => {
    const store = createMarkupStore('proj', vi.fn() as unknown as typeof fetch);
    expect(store.get().eye).toBe(true);
    store.setEye(false);
    expect(store.get().eye).toBe(false);
    store.select('x');
    expect(store.get().selected).toBe('x');
    const seen: unknown[] = [];
    const off = store.onFocus((p) => seen.push(p));
    store.focus({ x: 1, y: 2 });
    off();
    store.focus({ x: 3, y: 4 });
    expect(seen).toEqual([{ x: 1, y: 2 }]);
  });
});

// EZD-2037 (AC-EZD-2037-2; vault/build/assumptions/EZD-2037.md): a plan sketch in the Markup tab's rules.
describe('EZD-2037 plan sketches among the markup', () => {
  const sketch = {
    geometry: {
      shape: {
        kind: 'rectangle',
        corners: [
          { x: 0, y: 0 },
          { x: 48, y: 0 },
          { x: 48, y: 36 },
          { x: 0, y: 36 },
        ],
      },
    },
  };

  it('AC-EZD-2037-2 sketches group last; a sketch zooms to the middle of its shape; the reference tools never delete it', () => {
    const list = [
      { id: 's1', kind: 'sketch' },
      { id: 'c1', kind: 'cloud' },
    ] as Markup[];
    expect(groupMarkups(list).map((g) => g.kind)).toEqual(['cloud', 'sketch']);
    // The rectangle 0..48 by 0..36: its middle.
    expect(markupAnchor(sketch)).toEqual({ x: 24, y: 18 });
    const o = { me: 'u1', canAdd: true, canEditModel: true, holdsLock: true, online: true };
    expect(mayDelete({ kind: 'sketch', authorId: 'u1' }, o)).toBe(false);
    // Sketches are not counted as clouds or pins.
    expect(markupCounts(list)).toEqual({ clouds: 1, pins: 0 });
  });
});
