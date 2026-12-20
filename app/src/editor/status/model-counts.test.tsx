// EZD-3067 (AC-EZD-3067-1; 2.5D build spec "Screen layout": "Status bar: snap, cursor position in feet and inches,
// model counts"): the status bar counts walls, openings, cabinets and devices of the current floor, and each count
// changes by one when such an object is added, deleted or undone.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { createFloorView } from '../floors/floors';
import { createModelStore } from '../model/model-store';
import { modelCounts, type ModelCounts } from './model-counts';
import { PlanCounts } from './PlanCounts';

const F1 = '00000000-0000-4000-8000-0000000000f1';
const F2 = '00000000-0000-4000-8000-0000000000f2';

const floor = (name: string, order: number): ObjectValue => ({
  type: 'floor',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { name, order },
});
const wall = (level: string, y: number): ObjectValue => {
  const made = createWallData({ start: { x: 0, y }, end: { x: 120, y }, level });
  if (!made.ok) throw new Error('wall fixture');
  return {
    type: 'wall',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: made.data as unknown as Record<string, unknown>,
  };
};
// The counts read only the type and `data.level`.
const placed = (type: string, level: string): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { level },
});

const base = () =>
  new Map<string, ObjectValue>([
    [F1, floor('Floor 1', 1)],
    [F2, floor('Floor 2', 2)],
    ['w1', wall(F1, 0)],
    ['w-up', wall(F2, 0)],
    ['d-up', placed('device', F2)],
  ]);

let ids = 0;
const newId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;

const ZERO: ModelCounts = { walls: 0, openings: 0, cabinets: 0, devices: 0 };

describe('EZD-3067 model counts', () => {
  it('AC-EZD-3067-1 counts the four kinds on the open floor only, any case of the floor id', () => {
    const objects = new Map(base());
    objects.set('o1', placed('opening', F1));
    objects.set('o2', placed('opening', F1.toUpperCase()));
    objects.set('c1', placed('cabinet_box', F1));
    objects.set('run', placed('cabinet_run', F1));
    objects.set('filler', placed('cabinet_filler', F1));
    objects.set('dev', placed('device', F1));
    objects.set('panel', placed('panel', F1));
    objects.set('room', placed('room', F1));
    expect(modelCounts(objects, F1)).toEqual({ walls: 1, openings: 2, cabinets: 1, devices: 1 });
    expect(modelCounts(objects, F2)).toEqual({ walls: 1, openings: 0, cabinets: 0, devices: 1 });
    expect(modelCounts(objects, null)).toEqual(ZERO);
    expect(modelCounts(objects, undefined)).toEqual({
      walls: 2,
      openings: 2,
      cabinets: 1,
      devices: 2,
    });
  });

  const kinds: ReadonlyArray<[string, keyof ModelCounts]> = [
    ['wall', 'walls'],
    ['opening', 'openings'],
    ['cabinet_box', 'cabinets'],
    ['device', 'devices'],
  ];
  for (const [type, key] of kinds) {
    it(`AC-EZD-3067-1 ${key} changes by one on add, delete and undo`, () => {
      const store = createModelStore({ objects: base(), newId });
      const now = () => modelCounts(store.getState().objects, F1);
      const before = now();
      const value = type === 'wall' ? wall(F1, 200) : placed(type, F1);
      store.applyEdit([{ id: 'new', value }]);
      expect(now()).toEqual({ ...before, [key]: before[key] + 1 });
      store.undo();
      expect(now()).toEqual(before);
      store.redo();
      expect(now()).toEqual({ ...before, [key]: before[key] + 1 });
      store.applyEdit([{ id: 'new', value: null }]);
      expect(now()).toEqual(before);
      store.undo();
      expect(now()).toEqual({ ...before, [key]: before[key] + 1 });
    });
  }

  const render = (ui: ReactElement) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        {ui}
      </MessagesProvider>,
    );
  const valueOf = (html: string) => html.match(/data-counts="([^"]*)"/)?.[1];

  it('AC-EZD-3067-1 the status item shows the open floor counts and follows a floor switch', () => {
    const store = createModelStore({ objects: base(), newId });
    const floors = createFloorView();
    const html = render(<PlanCounts store={store} floors={floors} />);
    expect(valueOf(html)).toBe('1,0,0,0');
    expect(html).toContain('Walls 1 · Openings 0 · Cabinets 0 · Devices 0');
    expect(html).toContain('>Model<');
    floors.setOpenFloor(F2);
    expect(valueOf(render(<PlanCounts store={store} floors={floors} />))).toBe('1,0,0,1');
    const more = new Map(base());
    more.set('c9', placed('cabinet_box', F2));
    const after = render(
      <PlanCounts store={createModelStore({ objects: more })} floors={floors} />,
    );
    expect(valueOf(after)).toBe('1,0,1,1');
  });
});
