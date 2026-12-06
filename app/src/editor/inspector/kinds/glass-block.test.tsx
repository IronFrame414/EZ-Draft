// EZD-652 (phase-57 EZD-652 "Glass block as a wall layer material in the wall inspector's layers ... and as a window
// infill ...; under Code: unit type ... and unit thickness, and design wind pressure for an exterior infill"; wording:
// vault/build/assumptions/EZD-652.md Settled rows "Wording for Josh to confirm", "Glass block unit wording"). Markup as
// GarageDoorPanel.test.tsx.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, withWalls, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { glassBlockChange, glassBlockHostOf, unitOf, unitThicknessOf } from './glass-block';

const WALL = uid(1);
const WIN = uid(652);
type Attrs = Record<string, unknown>;

function objects(o: { glass?: boolean; wall?: Attrs; window?: Attrs | null } = {}): Map<string, ObjectValue> {
  const m = withWalls(baseObjects(), 1, [{ x: 0, y: 0 }, { x: 288, y: 0 }, { x: 288, y: 240 }, { x: 0, y: 240 }], true);
  const w = m.get(WALL)!;
  const wa = (w.data as { attributes: Attrs }).attributes;
  const glass = o.glass ?? false;
  m.set(WALL, {
    ...w,
    data: {
      ...w.data,
      code: { exterior_wall: false },
      attributes: {
        ...wa,
        ...(glass ? { thickness: 4, layers: [{ material: 'glass_block', thickness: 4 }] } : {}),
        ...o.wall,
      },
    },
  });
  if (o.window !== null) {
    m.set(WIN, {
      type: 'opening',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { center: { x: 144, y: 0 }, hostWallId: WALL, axis: null },
        status: 'new',
        level: F1,
        attributes: {
          kind: 'window',
          width: 32,
          height: 48,
          roughOpening: { width: 32.5, height: 48.5 },
          sillHeight: 36,
          number: 2,
          swing: null,
          hand: null,
          impactRating: 'not_rated',
          shutterType: null,
          roughOpeningMode: 'auto',
          ...o.window,
        },
      },
    });
  }
  return m as Map<string, ObjectValue>;
}

function render(objs: Map<string, ObjectValue>, id: string, canEdit = true): string {
  const store = createModelStore({ objects: objs });
  const ui = { ids: [id], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  );
}
const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

describe('EZD-652 glass block wall inspector', () => {
  it('a wall with a Glass block layer shows Unit type and Unit thickness under Code, in the Settled words', () => {
    const html = render(objects({ glass: true }), WALL);
    expect(html).toContain('data-inspector-kind="wall"');
    const code = textOf(one(html, 'glass-block-code').inner);
    for (const word of ['Code', 'Unit type', 'Unit thickness', 'Not set', 'Standard', 'Thin hollow', 'Thin solid'])
      expect(code, word).toContain(word);
    one(html, 'glass-block-unit-type');
    one(html, 'glass-block-unit-thickness');
    // A wall has no infill and no design wind pressure.
    expect(elements(html, 'glass-block-infill')).toHaveLength(0);
    expect(elements(html, 'glass-block-design-pressure')).toHaveLength(0);
  });

  it('shows the stored unit', () => {
    const html = render(objects({ glass: true, wall: { glassBlockUnit: { unitType: 'thin', thickness: 3.125 } } }), WALL);
    expect(one(html, 'glass-block-unit-thickness').attrs).toContain('value="3 1/8&quot;"');
    expect(html).toMatch(/<option value="thin" selected="">Thin hollow<\/option>/);
  });

  it('a wall with no Glass block layer shows no glass block fields', () => {
    expect(elements(render(objects(), WALL), 'glass-block-code')).toHaveLength(0);
  });

  it('the Glass block layer is in the layer list', () => {
    expect(render(objects({ glass: true }), WALL)).toContain('Glass block');
  });
});

describe('EZD-652 glass block window inspector', () => {
  it('a window shows Infill, None by default, with no Code fields', () => {
    const html = render(objects(), WIN);
    expect(html).toContain('data-opening-kind="window"');
    const code = textOf(one(html, 'glass-block-code').inner);
    expect(code).toContain('Infill');
    expect(html).toMatch(/<option value="none" selected="">None<\/option>/);
    expect(html).toMatch(/<option value="glass_block">Glass block<\/option>/);
    expect(elements(html, 'glass-block-unit-type')).toHaveLength(0);
  });

  it('a glass block window shows Unit type, Unit thickness and Design wind pressure under Code', () => {
    const html = render(objects({ window: { infill: 'glass_block', designPressure: 20 } }), WIN);
    const code = textOf(one(html, 'glass-block-code').inner);
    for (const word of ['Infill', 'Code', 'Unit type', 'Unit thickness', 'Design wind pressure']) expect(code, word).toContain(word);
    expect(one(html, 'glass-block-design-pressure').attrs).toContain('value="20"');
  });

  it('a door and a garage door show no glass block fields', () => {
    expect(elements(render(objects({ window: { kind: 'door', swing: 'left', hand: 'left' } }), WIN), 'glass-block-code')).toHaveLength(0);
    expect(elements(render(objects({ window: { kind: 'garage_door' } }), WIN), 'glass-block-code')).toHaveLength(0);
  });

  it('disables the fields without Edit model', () => {
    const html = render(objects({ window: { infill: 'glass_block' } }), WIN, false);
    expect(html).toMatch(/data-testid="glass-block-infill"[^>]*disabled=""|disabled=""[^>]*data-testid="glass-block-infill"/);
  });
});

describe('EZD-652 glass block edits', () => {
  it('reads the unit thickness as a length above 0; empty is Not set', () => {
    expect(unitThicknessOf('3 7/8')).toEqual({ ok: true, inches: 3.875 });
    expect(unitThicknessOf('3-1/8"')).toEqual({ ok: true, inches: 3.125 });
    expect(unitThicknessOf(' ')).toEqual({ ok: true, inches: null });
    expect(unitThicknessOf('abc').ok).toBe(false);
    expect(unitOf('standard', null)).toBeNull();
    expect(unitOf(null, 3)).toBeNull();
    expect(unitOf('solid_thin', 3)).toEqual({ unitType: 'solid_thin', thickness: 3 });
  });

  it('each edit is one undo step, and keeps the wall’s Code fields', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: objects({ glass: true }), onCommit });
    const a = () => glassBlockHostOf(store.getState().objects, WALL)!.data.attributes;
    store.applyEdit([glassBlockChange(store.getState().objects, WALL, { glassBlockUnit: { unitType: 'standard', thickness: 3.5 } })!]);
    store.applyEdit([glassBlockChange(store.getState().objects, WALL, { glassBlockUnit: { unitType: 'standard', thickness: 3.875 } })!]);
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(a().glassBlockUnit).toEqual({ unitType: 'standard', thickness: 3.875 });
    expect((store.getState().objects.get(WALL)!.data as { code?: unknown }).code).toEqual({ exterior_wall: false });
    store.undo();
    expect(a().glassBlockUnit).toEqual({ unitType: 'standard', thickness: 3.5 });
    // No change, no edit; a wall takes no infill.
    expect(glassBlockChange(store.getState().objects, WALL, { glassBlockUnit: { unitType: 'standard', thickness: 3.5 } })).toBeNull();
    expect(glassBlockChange(store.getState().objects, WALL, { infill: 'glass_block' })).toBeNull();
  });

  it('a window becomes glass block, takes its values, and Infill None clears them in the same edit', () => {
    const store = createModelStore({ objects: objects() });
    const a = () => glassBlockHostOf(store.getState().objects, WIN)!.data.attributes as Record<string, unknown>;
    store.applyEdit([glassBlockChange(store.getState().objects, WIN, { infill: 'glass_block' })!]);
    store.applyEdit([glassBlockChange(store.getState().objects, WIN, { glassBlockUnit: { unitType: 'thin', thickness: 3.125 } })!]);
    store.applyEdit([glassBlockChange(store.getState().objects, WIN, { designPressure: 25 })!]);
    expect([a().infill, a().glassBlockUnit, a().designPressure]).toEqual(['glass_block', { unitType: 'thin', thickness: 3.125 }, 25]);
    store.applyEdit([glassBlockChange(store.getState().objects, WIN, { infill: null })!]);
    expect([a().infill, a().glassBlockUnit, a().designPressure]).toEqual([null, null, null]);
    store.undo();
    expect(a().designPressure).toBe(25);
  });
});
