// EZD-3082 (ticket: "Each time a user with edit rights opens X-1 on the Sheets screen, the Plan's current combination
// is written to it; the preview and the PDF draw the plan with exactly those layers"; AC-EZD-3082-1): the Sheets
// screen saves the Plan's layer eyes (the session's model layer store, editor/layers/model-layer-state.ts) on the set
// when X-1 is opened, and draws X-1 from what was saved. Store only (node environment).
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelLayer, type SheetSetData } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { defaultSheetSet, sheetsForSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import type { SheetRenderer, SheetRenderRequest } from '../sheets';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000003082';
const FLOOR = '11111111-1111-4111-8111-111111113082';
const sets = (): SheetSetSummary[] => [
  { id: null, kind: 'permit', size: '11x17', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
  { id: null, kind: 'client', size: '11x17', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: sheetsForSet('client', []) },
];
const floor: ObjectValue = { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 1', order: 1 } };
const flush = () => new Promise((r) => setTimeout(r, 0));
let ids = 0;
const newId = () => `cccccccc-cccc-4ccc-8ccc-${String(++ids).padStart(12, '0')}`;

const THREE: ModelLayer[] = ['walls', 'doors_windows', 'electrical'];
const OFF: ModelLayer[] = ['demo', 'base_cabinets', 'wall_cabinets', 'tall_cabinets', 'lighting', 'plumbing', 'dimensions'];

// The Plan with only Walls, Doors and windows and Electrical on.
const planWithThree = () => createModelLayerState(Object.fromEntries(OFF.map((l) => [l, { visible: false }])));

async function ready(canEdit: boolean) {
  const store = createModelStore({ objects: new Map([[FLOOR, floor]]) });
  const render = vi.fn<(r: SheetRenderRequest) => Promise<{ markup: string; shown: string[] }>>(async () => ({
    markup: '',
    shown: [],
  }));
  const renderer: SheetRenderer = { render, dispose: vi.fn() };
  const fetchSets = async () => new Response(JSON.stringify({ sets: sets() }), { status: 200 });
  const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer, newId });
  await screen.load();
  screen.setModel(store);
  screen.setCanEdit(canEdit);
  screen.setShown(true);
  await flush();
  return { store, screen, render };
}

const storedPermit = (store: ReturnType<typeof createModelStore>): SheetSetData | undefined =>
  [...store.getState().objects]
    .filter(([, v]) => v.type === 'sheet_set')
    .map(([id, v]) => parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }))
    .flatMap((r) => (r.ok && r.object.type === 'sheet_set' && r.object.data.kind === 'permit' ? [r.object.data] : []))[0];

const lastX1Request = (render: ReturnType<typeof vi.fn>) =>
  render.mock.calls.map((c) => c[0] as SheetRenderRequest).filter((r) => r.sheet === 'X-1').at(-1);

describe('EZD-3082 AC-EZD-3082-1: opening X-1 saves the Plan layer combination', () => {
  it('with only Walls, Doors and windows and Electrical on, opening X-1 saves those three layers', async () => {
    const { store, screen, render } = await ready(true);
    screen.setPlanLayers(planWithThree());
    expect(storedPermit(store)).toBeUndefined();
    screen.open('X-1');
    await flush();
    expect(storedPermit(store)?.customLayers).toEqual(THREE);
    // The preview draws X-1 with the saved three.
    expect(lastX1Request(render)?.customLayers).toEqual(THREE);
  });

  it('opening another sheet saves nothing', async () => {
    const { store, screen } = await ready(true);
    screen.setPlanLayers(planWithThree());
    screen.open('A-2');
    await flush();
    expect(storedPermit(store)).toBeUndefined();
  });

  it('a member without edit rights saves nothing; X-1 draws the set as saved (none saved: all ten)', async () => {
    const { store, screen, render } = await ready(false);
    screen.setPlanLayers(planWithThree());
    screen.open('X-1');
    await flush();
    expect(storedPermit(store)).toBeUndefined();
    const req = lastX1Request(render);
    expect(req).toBeDefined();
    expect(req?.customLayers).toBeUndefined();
  });

  it('each opening saves the combination the Plan has then, coming back from the Plan included', async () => {
    const { store, screen, render } = await ready(true);
    const plan = planWithThree();
    screen.setPlanLayers(plan);
    screen.open('X-1');
    await flush();
    expect(storedPermit(store)?.customLayers).toEqual(THREE);
    // To the Plan, Plumbing on and Walls off, back to Sheets with X-1 still open.
    screen.setShown(false);
    plan.set('plumbing', { visible: true });
    plan.set('walls', { visible: false });
    screen.setShown(true);
    await flush();
    expect(storedPermit(store)?.customLayers).toEqual(['doors_windows', 'electrical', 'plumbing']);
    expect(lastX1Request(render)?.customLayers).toEqual(['doors_windows', 'electrical', 'plumbing']);
  });

  it('opening X-1 again with the same combination writes nothing', async () => {
    const { store, screen } = await ready(true);
    screen.setPlanLayers(planWithThree());
    screen.open('X-1');
    await flush();
    const before = store.getState().objects;
    screen.open('A-2');
    screen.open('X-1');
    await flush();
    expect(store.getState().objects).toBe(before);
  });
});
