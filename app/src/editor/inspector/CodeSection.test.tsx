// EZD-620 (AC-EZD-620-3; phase-06 EZD-620 "shown in the inspector under a Code section only for objects a rule asks
// about"; vault/build/assumptions/EZD-620.md Settled row 6, section "Code"). Expected values: a recessed light is the
// object NE3-188 and EN-016 ask about ("Luminaire is Type IC rated yes/no"; "IC-rated, airtight"), so it shows IC-rated
// and Airtight; a text object no rule asks about shows no section. A value set is one undo step; Not set clears it.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRuleRegistry, runCodeCheck } from '@ezdraft/geometry';
import { necRules100230Part2 } from '@ezdraft/geometry/code-check/rules/nec-100-230-2';
import { afterEach, describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { en } from '../../server/messages/catalogs/en';
import { codeAsk } from '../check/check-status';
import { CodeSection, askedFieldKey, codeFieldsFor, codeValueChange } from './CodeSection';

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

// EZD-3120 (2.5D build spec "Code checks > Behavior": "A Needs data rule asks for the missing value in the inspector";
// AC-EZD-3120-1, -2). Expected values: NE2-078 (catalog "single receptacle on an individual branch circuit", Needs
// data) reads "Single or duplex" (receptacle_config) of a New receptacle on a dedicated circuit, and its cannot-check
// names that need; once it is set to duplex, the rule has nothing to check (singleReceptacle: not single passes).
// R3-008 needs the project's Seaward of CCCL, which no device holds.
describe('EZD-3120 Go to a Needs a value result opens the Code section at the field', () => {
  const WALL = '00000000-0000-4000-8000-00000000d001';
  const REC = '00000000-0000-4000-8000-00000000d002';
  const PANEL = '00000000-0000-4000-8000-00000000d003';
  const CIRCUIT = '00000000-0000-4000-8000-00000000d004';
  const hosted = (code?: Record<string, unknown>): Objects =>
    new Map([
      [
        REC,
        {
          type: 'device',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { host: { kind: 'wall', wallId: WALL, side: 'left', offset: 60, height: 16 } },
            status: 'new',
            level: LEVEL,
            attributes: { kind: 'receptacle_duplex', circuit: CIRCUIT },
            ...(code ? { code } : {}),
          },
        },
      ],
    ]);
  const NE2_078 = { objectId: REC, ruleId: 'NE2-078', need: 'Single or duplex' };
  const labels = (f: { key: string }) => en[`office.code_object.field.${f.key}` as keyof typeof en] as string;
  const asked = (html: string, testId: string) =>
    elements(html, testId)
      .filter((e) => attr(e.attrs, 'data-asked') === 'true')
      .map((e) => attr(e.attrs, 'data-key'));
  const sectionOpen = (html: string) => /<details[^>]*data-testid="inspector-code"[^>]*\bopen=""/.test(html);
  afterEach(() => codeAsk.set(null));

  it('the asked field is the one the need names, on a wall-hosted receptacle', () => {
    const fields = codeFieldsFor(hosted(), REC);
    expect(askedFieldKey(fields, NE2_078, labels, {})).toBe('receptacle_config');
    // Named by its label even when the other field the rule reads is the one not set.
    expect(askedFieldKey(fields, { ruleId: 'NE2-078', need: 'Receptacle rating' }, labels, {})).toBe('receptacle_amps');
    // With no need given: the first field the rule reads that is not set.
    expect(askedFieldKey(fields, { ruleId: 'NE2-078', need: null }, labels, { receptacle_config: 'single' })).toBe(
      'receptacle_amps',
    );
  });

  it('AC-EZD-3120-1: asked, the Code section of the hosted receptacle shows open with that field marked to focus', () => {
    codeAsk.set(NE2_078);
    const html = render(hosted(), REC);
    expect(sectionOpen(html)).toBe(true);
    expect(asked(html, 'inspector-code-field')).toEqual(['receptacle_config']);
    // Another object shown is not asked.
    expect(sectionOpen(render(objects(), LIGHT))).toBe(false);
  });

  it('AC-EZD-3120-1: entering the value is one undo step, and the next run no longer lists the result', () => {
    const level = { id: LEVEL, type: 'floor', data: { name: 'First', elevation: 0, height: 96 } };
    const others = [
      {
        id: PANEL,
        type: 'panel',
        data: {
          geometry: { point: { x: -50, y: -50 } },
          status: 'new',
          level: LEVEL,
          attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
        },
      },
      {
        id: CIRCUIT,
        type: 'circuit',
        data: {
          status: 'new',
          level: LEVEL,
          attributes: { panel: PANEL, space: 1, poles: 1, name: 'C', breaker: 20, protection: null, dedicated: true, load: 0 },
        },
      },
      {
        id: WALL,
        type: 'wall',
        data: { geometry: { start: { x: 0, y: 0 }, end: { x: 144, y: 0 } }, status: 'existing', level: LEVEL, attributes: {} },
      },
    ];
    const run = (o: Objects) => {
      const rules = necRules100230Part2('fbc9_nec2023').filter((r) => r.id === 'NE2-078');
      const registry = createRuleRegistry([{ code: 'NEC', edition: 'fbc9_nec2023', rules }]);
      const model = {
        objects: [level, ...others, ...[...o].map(([id, v]) => ({ id, type: v.type, data: v.data }))],
      } as never;
      return runCodeCheck({ model, edition: 'fbc9_nec2023', registry, verifiedRuleIds: new Set(), project: {} });
    };
    const store = createModelStore({ objects: hosted() });
    expect(run(store.getState().objects)).toEqual([
      expect.objectContaining({ ruleId: 'NE2-078', objectId: REC, status: 'cannot_check', need: 'Single or duplex' }),
    ]);
    const set = codeValueChange(store.getState().objects, REC, 'receptacle_config', 'duplex');
    store.applyEdit([set!]);
    expect(run(store.getState().objects)).toEqual([]);
    store.undo();
    expect(store.getState().objects.get(REC)?.data.code).toBeUndefined();
    expect(run(store.getState().objects)).toHaveLength(1);
  });

  it('AC-EZD-3120-2: without Edit model the asked value shows as text, no input, the section open', () => {
    codeAsk.set(NE2_078);
    const html = render(hosted(), REC, false);
    expect(sectionOpen(html)).toBe(true);
    expect(elements(html, 'inspector-code-field')).toEqual([]);
    expect(html).not.toMatch(/<(input|select)\b/);
    expect(asked(html, 'inspector-code-value')).toEqual(['receptacle_config']);
  });

  it('AC-EZD-3120-2: a project value (R3-008 Seaward of CCCL) opens no field of the object', () => {
    const ask = { objectId: REC, ruleId: 'R3-008', need: en['office.code_project.field.seaward_of_cccl'] };
    expect(askedFieldKey(codeFieldsFor(hosted(), REC), ask, labels, {})).toBeNull();
    codeAsk.set(ask);
    const html = render(hosted(), REC);
    expect(sectionOpen(html)).toBe(false);
    expect(asked(html, 'inspector-code-field')).toEqual([]);
  });
});
