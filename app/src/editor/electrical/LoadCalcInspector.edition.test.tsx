// EZD-2118 (Q-0765; assumptions EZD-2118): the Load calc inspector works and labels its calc under the project's own
// edition, read from the open project's defaults as the status bar reads it, so the two agree. Expected text: the
// English catalog's method labels (EZD-615, EZD-643) "NEC 2020 · Art. 220 standard method" for FBC 8th ed. with NEC
// 2020 and "NEC 2023 · Art. 220 standard method" for the 9th Edition; with no edition given, the v1 default (9th).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import type { ApplianceDefaultsSource } from '../../lib/appliance-ratings/defaults-source';
import type { CodeEdition } from '../../lib/code-edition/edition-rules';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { createProjectDefaults } from '../project-defaults';
import { LoadCalcInspector } from './LoadCalcInspector';
import { electricalObjects, PANEL_A } from './test-fixture';

function house() {
  const objects = new Map<string, ObjectValue>([...electricalObjects()].filter(([, v]) => v.type !== 'room'));
  const panel = structuredClone(objects.get(PANEL_A)!);
  const attrs = (panel.data as { attributes: Record<string, unknown> }).attributes;
  attrs.loadCalc = {
    method: 'standard',
    floorAreaSqFt: 2450,
    smallApplianceCircuits: 2,
    laundryCircuits: 1,
    loads: [{ id: 'rng', name: 'Range', kind: 'range', va: 12000 }],
    overrides: {},
  };
  objects.set(PANEL_A, panel);
  return objects;
}

const noDefaults: ApplianceDefaultsSource = {
  get: () => ({}),
  rows: () => [],
  subscribe: () => () => {},
  load: async () => ({}),
  set: () => {},
};

function methodLine(edition: CodeEdition | undefined): string {
  const projectDefaults = createProjectDefaults({ projectId: 'p1', initial: {}, initialEdition: edition });
  const html = renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <LoadCalcInspector
        store={createModelStore({ objects: house() })}
        projectDefaults={projectDefaults}
        defaultsSource={noDefaults}
      />
    </MessagesProvider>,
  );
  const els = elements(html, 'load-calc-method');
  expect(els).toHaveLength(1);
  return textOf(els[0]!.inner);
}

describe('EZD-2118 the load calc inspector uses the project code edition', () => {
  it('an 8th Edition project shows NEC 2020, a 9th Edition project NEC 2023', () => {
    expect(methodLine('fbc8_nec2020')).toBe('NEC 2020 · Art. 220 standard method');
    expect(methodLine('fbc9_nec2023')).toBe('NEC 2023 · Art. 220 standard method');
    expect(methodLine(undefined)).toBe('NEC 2023 · Art. 220 standard method');
  });
});
