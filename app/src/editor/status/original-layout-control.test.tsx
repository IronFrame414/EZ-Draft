// EZD-3038b (decision row 2, Josh 2026-12-19: "We need a clear way to set the original layout ... Then any changes can
// be made"; ticket text: "Until the original layout is set, everything drawn takes status existing ... from then on new
// objects take status new and removing an existing object marks it demo ... while reopened, drawing is existing
// again"; AC-EZD-3038b-1, -2). Expected values come from the ticket text and the wording recorded in
// vault/build/assumptions/EZD-3038b.md, never from the code. The real model store, drawing and edit controllers wired
// as create-controllers.ts wires them; the server answer is a stub (CLAUDE.md rule 5). The status bar is rendered in
// the real office catalog, English.
import { DEFAULT_SNAP_SETTINGS, sampleKitchenModel, type Point, type StoredObject } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider } from '../../components/states/ConfirmProvider';
import type { ConfirmOptions } from '../../components/states/confirm-controller';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { OriginalLayout, OriginalLayoutAction } from '../../lib/plan/original-layout';
import type { PhaseSource } from '../../lib/plan/phase-view';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { createEditController } from '../edit/edit-controller';
import { createModelStore, type ModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { editMenuModule } from '../shared/edit-menu-module';
import { createDrawingController, type DrawingHandle } from '../tools/drawing-controller';
import { baseObjects, F1, idSeq, wallsOf, WHEN, WHO } from '../tools/test-utils/fixtures';
import { createOriginalLayoutSetting, type OriginalLayoutSetting } from './original-layout-setting';
import { PlanStatusStart } from './PlanStatus';
import type { ScaleSetting, SnapSettingsStore } from './view-settings';

const V1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const V2 = 'a1a1a1a1-0000-4000-8000-000000000002';

// The route's answers, as EZD-3038a's route gives them: set freezes a new version, reopen keeps the pointer.
function serverStub(versions: string[]) {
  let state: OriginalLayout = { versionId: null, reopened: false };
  const calls: OriginalLayoutAction[] = [];
  const post = vi.fn(async (action: OriginalLayoutAction) => {
    calls.push(action);
    state =
      action === 'set'
        ? { versionId: versions.shift()!, reopened: false }
        : { versionId: state.versionId, reopened: true };
    return { ok: true as const, state };
  });
  return { post, calls };
}

function selectionFake() {
  let ui = { ids: [] as string[], selectMore: false };
  const listeners = new Set<() => void>();
  const set = (next: readonly string[]) => {
    ui = { ids: [...next], selectMore: false };
    for (const l of [...listeners]) l();
  };
  return {
    getUi: () => ui,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    select: vi.fn(set),
    clear: vi.fn(() => set([])),
    selectTool: vi.fn(),
  };
}

// The drawing tools and the Delete command over one store, both reading the next status from the Original layout step.
function rig(store: ModelStore, original: OriginalLayoutSetting, floorId = F1) {
  const PPI = 8 / 3;
  const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });
  let receiver: PlanPointerReceiver | null = null;
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => PPI,
    modelToScreen: toScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void (receiver = r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
  };
  const source: PhaseSource = {
    version: () => 0,
    shown: () => true,
    subscribe: () => () => {},
    newObjectStatus: () => original.newObjectStatus(),
  };
  const drawing = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    newId: idSeq(100),
    now: () => WHEN,
    phase: source,
  });
  const selection = selectionFake();
  const confirm = vi.fn(async (_options: ConfirmOptions) => 'confirm' as const);
  const edit = createEditController({
    store,
    selection,
    drawing: null,
    handle: { getCursor: () => null, screenToModel: (s) => s, getViewCenter: () => null },
    canEdit: true,
    newStatus: () => original.newObjectStatus(),
    confirm,
    floors: { getState: () => ({ chosenId: floorId }) } as never,
  });
  const ev = (kind: PlanPointerEvent['kind'], x: number, y: number): PlanPointerEvent => ({
    kind,
    model: { x, y },
    screen: toScreen({ x, y }),
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
  });
  const click = (x: number, y: number) => {
    receiver!(ev('down', x, y));
    receiver!(ev('up', x, y));
  };
  const esc = {
    key: 'Escape',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    target: null,
  };
  // A free wall (0,y)->(120,y); returns its id.
  const drawAt = (y: number): string => {
    const before = new Set(wallsOf(store.getState().objects).map((w) => w.id));
    drawing.selectTool('wall');
    click(0, y);
    click(120, y);
    drawing.keyDown(esc);
    drawing.keyDown(esc);
    const made = wallsOf(store.getState().objects).filter((w) => !before.has(w.id));
    expect(made, `one wall drawn at y=${y}`).toHaveLength(1);
    return made[0]!.id;
  };
  const del = async (id: string) => {
    selection.select([id]);
    edit.deleteSelection();
    await new Promise((r) => setTimeout(r, 0));
  };
  const statusOf = (id: string) =>
    (store.getState().objects.get(id)?.data as { status?: string } | undefined)?.status;
  return { drawAt, del, statusOf, confirm, dispose: () => drawing.dispose() };
}

describe('EZD-3038b AC-1 the status new work takes from the Original layout step', () => {
  beforeAll(async () => {
    await editMenuModule.load();
  });

  it('existing before it is set; new after, and deleting an existing wall marks it demo; existing again while reopened', async () => {
    const server = serverStub([V1, V2]);
    const original = createOriginalLayoutSetting({
      layout: { versionId: null, reopened: false },
      canEdit: true,
      post: server.post,
    });
    const store = createModelStore({ objects: baseObjects() });
    const r = rig(store, original);

    // Before the original layout is set, everything drawn is existing.
    const a = r.drawAt(0);
    const b = r.drawAt(60);
    expect(r.statusOf(a)).toBe('existing');
    expect(r.statusOf(b)).toBe('existing');

    // Set it: one call to the server, which freezes the Original layout version.
    expect(await original.set()).toBe(true);
    expect(server.calls).toEqual(['set']);
    expect(original.get().layout).toEqual({ versionId: V1, reopened: false });

    // The next wall is new.
    const c = r.drawAt(120);
    expect(r.statusOf(c)).toBe('new');

    // Deleting an existing wall marks it demo and keeps it in the model.
    await r.del(a);
    expect(store.getState().objects.has(a)).toBe(true);
    expect(r.statusOf(a)).toBe('demo');
    // Deleting a new wall removes it.
    await r.del(c);
    expect(store.getState().objects.has(c)).toBe(false);

    // Reopen: the next wall is existing again.
    expect(await original.reopen()).toBe(true);
    expect(original.get().layout).toEqual({ versionId: V1, reopened: true });
    const d = r.drawAt(180);
    expect(r.statusOf(d)).toBe('existing');
    // While reopened a delete is a correction: an existing wall is removed, not marked demo.
    await r.del(b);
    expect(store.getState().objects.has(b)).toBe(false);

    // Setting it again freezes a new Original layout version that replaces the earlier one; new work is new again.
    expect(await original.set()).toBe(true);
    expect(original.get().layout).toEqual({ versionId: V2, reopened: false });
    const e = r.drawAt(240);
    expect(r.statusOf(e)).toBe('new');
    expect(server.calls).toEqual(['set', 'reopen', 'set']);
    r.dispose();
  });

  it('a project that opens with its original layout set draws new work as new; one that opens reopened draws existing', () => {
    const set = createOriginalLayoutSetting({
      layout: { versionId: V1, reopened: false },
      canEdit: true,
      post: vi.fn(),
    });
    const s1 = createModelStore({ objects: baseObjects() });
    const r1 = rig(s1, set);
    expect(r1.statusOf(r1.drawAt(0))).toBe('new');
    r1.dispose();

    const reopened = createOriginalLayoutSetting({
      layout: { versionId: V1, reopened: true },
      canEdit: true,
      post: vi.fn(),
    });
    const s2 = createModelStore({ objects: baseObjects() });
    const r2 = rig(s2, reopened);
    expect(r2.statusOf(r2.drawAt(0))).toBe('existing');
    r2.dispose();
  });

  it('on the sample kitchen, after it is set, deleting the existing north wall marks it demo without asking, and what it hosts stays', async () => {
    const kitchen: StoredObject[] = sampleKitchenModel();
    const floorId = kitchen.find((o) => o.type === 'floor')!.id;
    const walls = kitchen.filter((o) => o.type === 'wall');
    const north = walls.reduce((m, w) => {
      const y = (w.data as { geometry: { start: { y: number } } }).geometry.start.y;
      const my = (m.data as { geometry: { start: { y: number } } }).geometry.start.y;
      return y > my ? w : m;
    });
    expect((north.data as { status?: string }).status).toBe('existing');
    const objects = new Map<string, ObjectValue>(
      kitchen.map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    );
    const store = createModelStore({ objects });
    const original = createOriginalLayoutSetting({
      layout: { versionId: V1, reopened: false },
      canEdit: true,
      post: vi.fn(),
    });
    const r = rig(store, original, floorId);
    await r.del(north.id);
    expect(r.statusOf(north.id)).toBe('demo');
    // Nothing is removed, so the hosted-items question is not asked.
    expect(r.confirm).not.toHaveBeenCalled();
    expect(store.getState().objects.size).toBe(objects.size);
    for (const [id, v] of objects) if (id !== north.id) expect(store.getState().objects.get(id)).toEqual(v);
    // One undo brings the wall back as existing.
    store.undo();
    expect(r.statusOf(north.id)).toBe('existing');
    r.dispose();
  });
});

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <ConfirmProvider>{ui}</ConfirmProvider>
    </MessagesProvider>,
  );

const scaleStub: ScaleSetting = {
  get: () => 0.5,
  set: vi.fn(),
  subscribe: () => () => {},
  failed: () => false,
  retry: vi.fn(),
  dispose: vi.fn(),
};

const snapStub: SnapSettingsStore = {
  get: () => DEFAULT_SNAP_SETTINGS,
  setToggle: vi.fn(),
  setIncrement: vi.fn(),
  subscribe: () => () => {},
  held: () => false,
  setHeld: vi.fn(),
  effective: () => DEFAULT_SNAP_SETTINGS,
};

const settingOf = (layout: OriginalLayout, canEdit = true) =>
  createOriginalLayoutSetting({ layout, canEdit, post: vi.fn() });

const buttonsIn = (html: string) =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1]!,
    text: textOf(m[2]!),
  }));

describe('EZD-3038b AC-2 the Original layout step in the status bar', () => {
  it('before it is set: the item is labelled Original layout, reads Not set, and has a real Set original layout button', () => {
    const html = render(
      <PlanStatusStart
        scale={scaleStub}
        snap={snapStub}
        originalLayout={settingOf({ versionId: null, reopened: false })}
      />,
    );
    const items = elements(html, 'status-original-layout');
    expect(items).toHaveLength(1);
    expect(attr(items[0]!.attrs, 'data-state')).toBe('none');
    const inner = items[0]!.inner;
    expect(inner).toContain('Original layout');
    expect(textOf(elements(inner, 'status-original-layout-state')[0]!.inner)).toBe('Not set');
    const buttons = buttonsIn(inner);
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.text).toBe('Set original layout');
    expect(attr(buttons[0]!.attrs, 'type')).toBe('button');
    expect(attr(buttons[0]!.attrs, 'data-testid')).toBe('status-original-layout-set');
    // The EZD-3037 new-work control is gone.
    expect(elements(html, 'status-phase')).toHaveLength(0);
    expect(html).not.toContain('What new work is drawn as');
  });

  it('after it is set: the item reads Set with a real Reopen button', () => {
    const html = render(
      <PlanStatusStart
        scale={scaleStub}
        snap={snapStub}
        originalLayout={settingOf({ versionId: V1, reopened: false })}
      />,
    );
    const item = elements(html, 'status-original-layout')[0]!;
    expect(attr(item.attrs, 'data-state')).toBe('set');
    expect(textOf(elements(item.inner, 'status-original-layout-state')[0]!.inner)).toBe('Set');
    const buttons = buttonsIn(item.inner);
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.text).toBe('Reopen');
    expect(attr(buttons[0]!.attrs, 'type')).toBe('button');
    expect(attr(buttons[0]!.attrs, 'data-testid')).toBe('status-original-layout-reopen');
  });

  it('while reopened: the item reads Reopened and the Set original layout button is back', () => {
    const html = render(
      <PlanStatusStart
        scale={scaleStub}
        snap={snapStub}
        originalLayout={settingOf({ versionId: V1, reopened: true })}
      />,
    );
    const item = elements(html, 'status-original-layout')[0]!;
    expect(attr(item.attrs, 'data-state')).toBe('reopened');
    expect(textOf(elements(item.inner, 'status-original-layout-state')[0]!.inner)).toBe('Reopened');
    expect(buttonsIn(item.inner).map((b) => b.text)).toEqual(['Set original layout']);
  });

  it('a view-only user sees the state and no button', () => {
    for (const layout of [
      { versionId: null, reopened: false },
      { versionId: V1, reopened: false },
    ]) {
      const html = render(
        <PlanStatusStart scale={scaleStub} snap={snapStub} originalLayout={settingOf(layout, false)} />,
      );
      const item = elements(html, 'status-original-layout')[0]!;
      expect(buttonsIn(item.inner)).toHaveLength(0);
    }
  });
});
