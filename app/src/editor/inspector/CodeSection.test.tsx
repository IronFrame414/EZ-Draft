// EZD-620 (AC-EZD-620-3; phase-06 EZD-620 "shown in the inspector under a Code section only for objects a rule asks
// about"; vault/build/assumptions/EZD-620.md Settled row 6, section "Code"). Expected values: a recessed light is the
// object NE3-188 and EN-016 ask about ("Luminaire is Type IC rated yes/no"; "IC-rated, airtight"), so it shows IC-rated
// and Airtight; a text object no rule asks about shows no section. A value set is one undo step; Not set clears it.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { CodeSection, codeFieldsFor, codeValueChange } from './CodeSection';

const LEVEL = '00000000-0000-4000-8000-00000000a001';
const LIGHT = '00000000-0000-4000-8000-00000000c001';
const TEXT = '00000000-0000-4000-8000-00000000f001';

const objects = (code?: Record<string, unknown>): Objects =>
  new Map([
    [
      LIGHT,
      {
        type: 'device',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          geometry: { point: { x: 0, y: 0 } },
          status: 'new',
          level: LEVEL,
          attributes: { kind: 'recessed_light' },
          ...(code ? { code } : {}),
        },
      },
    ],
    [TEXT, { type: 'text', schemaVersion: CURRENT_SCHEMA_VERSION, data: { level: LEVEL } }],
  ]);

const render = (o: Objects, id: string, canEdit = true) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <CodeSection store={createModelStore({ objects: o })} objects={o} id={id} canEdit={canEdit} />
    </MessagesProvider>,
  );

describe('EZD-620 inspector Code section', () => {
  it('a recessed light shows IC-rated and Airtight under "Code"', () => {
    const keys = codeFieldsFor(objects(), LIGHT).map((f) => f.key);
    expect(keys).toContain('ic_rated');
    expect(keys).toContain('airtight');
    const html = render(objects(), LIGHT);
    expect(html).toContain('>Code</summary>');
    expect(html).toContain('IC-rated');
    expect(html).toContain('Airtight (2.0 cfm label)');
    expect(elements(html, 'inspector-code-field').map((e) => attr(e.attrs, 'data-key'))).toEqual(keys);
  });

  it('an object no rule asks about shows no section', () => {
    expect(codeFieldsFor(objects(), TEXT)).toEqual([]);
    expect(render(objects(), TEXT)).not.toContain('inspector-code');
  });

  it('without Edit model the values show as text', () => {
    const html = render(objects({ ic_rated: true }), LIGHT, false);
    const shown = Object.fromEntries(
      elements(html, 'inspector-code-value').map((e) => [attr(e.attrs, 'data-key'), textOf(e.inner)]),
    );
    expect(shown.ic_rated).toBe('Yes');
    expect(shown.airtight).toBe('Not set');
  });

  it('a value is set in data.code as one undo step, and Not set clears it', () => {
    const store = createModelStore({ objects: objects() });
    const set = codeValueChange(store.getState().objects, LIGHT, 'ic_rated', true);
    expect(set).not.toBeNull();
    store.applyEdit([set!]);
    expect(store.getState().objects.get(LIGHT)?.data.code).toEqual({ ic_rated: true });
    expect(codeValueChange(store.getState().objects, LIGHT, 'ic_rated', true)).toBeNull();
    store.undo();
    expect(store.getState().objects.get(LIGHT)?.data.code).toBeUndefined();
    store.redo();
    const clear = codeValueChange(store.getState().objects, LIGHT, 'ic_rated', null);
    store.applyEdit([clear!]);
    expect('code' in (store.getState().objects.get(LIGHT)?.data ?? {})).toBe(false);
  });
});

// EZD-616 (vault/build/assumptions/EZD-616.md Settled rows "Exterior wall and exterior opening" and "Wording for Josh to
// confirm": "Exterior wall" (Yes / No / From the plan)): a wall's Exterior wall not set reads From the plan.
describe('EZD-616 Exterior wall on a wall', () => {
  const WALL = '00000000-0000-4000-8000-00000000e616';
  const walls = (code?: Record<string, unknown>): Objects =>
    new Map([
      [
        WALL,
        {
          type: 'wall',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { status: 'existing', level: LEVEL, attributes: {}, ...(code ? { code } : {}) },
        },
      ],
    ]);

  it('shows Exterior wall with the choices From the plan, Yes and No', () => {
    expect(codeFieldsFor(walls(), WALL).map((f) => f.key)).toContain('exterior_wall');
    const html = render(walls(), WALL);
    expect(html).toContain('Exterior wall');
    const field = elements(html, 'inspector-code-field').find((e) => attr(e.attrs, 'data-key') === 'exterior_wall');
    expect(field?.inner.match(/<option[^>]*>([^<]*)<\/option>/g)?.map((o) => o.replace(/<[^>]+>/g, ''))).toEqual([
      'From the plan',
      'Yes',
      'No',
    ]);
  });

  it('without Edit model, not set reads From the plan; another field still reads Not set', () => {
    const html = render(walls(), WALL, false);
    const shown = Object.fromEntries(
      elements(html, 'inspector-code-value').map((e) => [attr(e.attrs, 'data-key'), textOf(e.inner)]),
    );
    expect(shown.exterior_wall).toBe('From the plan');
    expect(shown.masonry_wall).toBe('Not set');
  });
});
