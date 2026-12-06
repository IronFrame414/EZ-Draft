// EZD-662 (phase-57 EZD-662 "a point object on the Plumbing layer, with serves (potable, irrigation) for backflow
// devices"; wording: vault/build/assumptions/EZD-662.md Settled "Layer and wording" and the Open rows for the inspector
// words). Markup through renderToStaticMarkup with the real InspectorPanel and the office catalog, English.
import { CURRENT_SCHEMA_VERSION, VALVE_KINDS } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore } from '../../model/model-store';
import { baseObjects, uid, F1 } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { valveAttributesChange, valveOf } from './valve';

const V = uid(662);

function withValve(kind: string, serves: string | null): Map<string, ObjectValue> {
  const objects = baseObjects();
  objects.set(V, {
    type: 'valve',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: { geometry: { point: { x: 40, y: 40 } }, status: 'new', level: F1, attributes: { kind, serves } },
  });
  return objects;
}

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [V], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  ).replace(/&quot;/g, '"');
}

const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

describe('EZD-662 valve inspector', () => {
  it('one RPZ alone shows its type and Serves, with every kind listed', () => {
    const html = render(withValve('rpz', 'potable'));
    expect(html).toContain('data-inspector-kind="valve"');
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Backflow preventer, RPZ');
    expect(textOf(one(html, 'inspector-subtitle').inner)).toBe('New');
    const kind = one(html, 'valve-kind').inner;
    expect(kind.match(/<option/g)).toHaveLength(VALVE_KINDS.length);
    for (const label of ['Mixing valve', 'Gas pressure regulator', 'Backwater valve', 'Air admittance valve'])
      expect(kind).toContain(`>${label}</option>`);
    expect(one(html, 'valve-serves').inner).toMatch(/<option value="potable" selected="">Potable<\/option>/);
    expect(one(html, 'valve-serves').inner).toContain('>Irrigation</option>');
  });

  it('a mixing valve shows no Serves', () => {
    const html = render(withValve('mixing', null));
    expect(textOf(one(html, 'inspector-title').inner)).toBe('Mixing valve');
    expect(html).not.toContain('data-testid="valve-serves"');
  });

  it('view only: the fields are disabled', () => {
    const html = render(withValve('pvb', 'irrigation'), false);
    expect(html).toContain('data-testid="inspector-view-only"');
    for (const id of ['valve-kind', 'valve-serves'])
      expect(html, id).toMatch(new RegExp(`data-testid="${id}"[^>]*disabled=""`));
  });

  it('each edit is one undo step; a type change across backflow and other kinds sets serves with it', () => {
    const onCommit = vi.fn();
    const store = createModelStore({ objects: withValve('rpz', 'potable'), onCommit });
    const steps = [
      { patch: { serves: 'irrigation' as const }, after: { kind: 'rpz', serves: 'irrigation' } },
      // Backflow to backflow keeps what it serves.
      { patch: { kind: 'avb' as const }, after: { kind: 'avb', serves: 'irrigation' } },
      // To a kind that serves nothing: cleared.
      { patch: { kind: 'aav' as const }, after: { kind: 'aav', serves: null } },
      // Back to a backflow kind: Potable to start.
      { patch: { kind: 'double_check' as const }, after: { kind: 'double_check', serves: 'potable' } },
    ];
    for (const s of steps) {
      const change = valveAttributesChange(store.getState().objects, V, s.patch);
      expect(change, JSON.stringify(s.patch)).not.toBeNull();
      store.applyEdit([change!]);
      expect(valveOf(store.getState().objects, V)?.attributes).toEqual(s.after);
    }
    expect(onCommit).toHaveBeenCalledTimes(4);
    // A non-backflow kind cannot be given a serves; the same value again is no edit.
    store.applyEdit([valveAttributesChange(store.getState().objects, V, { kind: 'backwater' })!]);
    expect(valveAttributesChange(store.getState().objects, V, { serves: 'potable' })).toBeNull();
    expect(valveAttributesChange(store.getState().objects, V, { kind: 'backwater' })).toBeNull();
    store.undo();
    expect(valveOf(store.getState().objects, V)?.attributes).toEqual({ kind: 'double_check', serves: 'potable' });
    store.undo();
    expect(valveOf(store.getState().objects, V)?.attributes).toEqual({ kind: 'aav', serves: null });
    expect(store.getState().objects.get(V)!.data).toMatchObject({ status: 'new', level: F1, geometry: { point: { x: 40, y: 40 } } });
  });
});
