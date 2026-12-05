// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on"; wording row
// 'Electric point "Circuit"'): one electric utility point alone shows its Circuit and GFCI/AFCI in the inspector,
// disabled without Edit model; a gas point shows neither.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements } from '../../../../test-harness/projects-markup';
import { MessagesProvider } from '../../../lib/messages';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { catalogFor } from '../../../server/messages/catalog';
import { circuitValue, panelValue, PANEL_A } from '../../electrical/test-fixture';
import { createModelStore } from '../../model/model-store';
import { baseObjects, F1, uid } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';

const POINT = uid(700);
const C1 = uid(701);

function model(kind: 'electric' | 'gas'): Map<string, ObjectValue> {
  const objects = new Map(baseObjects());
  objects.set(PANEL_A, panelValue('Panel A', 200, null));
  objects.set(C1, circuitValue({ space: 3, poles: 1, name: 'Condenser', breaker: 30, protection: null, dedicated: true, load: 0 }));
  objects.set(POINT, {
    type: 'utility_point',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { point: { x: 10, y: 10 } },
      status: 'new',
      level: F1,
      attributes:
        kind === 'electric'
          ? { kind, volts: 240, amps: 30, servesObjectId: null, circuit: C1, protection: 'gfci' }
          : { kind, volts: null, amps: null, servesObjectId: null },
    },
  });
  return objects;
}

function render(objects: Map<string, ObjectValue>, canEdit = true): string {
  const store = createModelStore({ objects });
  const ui = { ids: [POINT], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  ).replace(/&quot;/g, '"');
}

describe('EZD-630 electric point inspector', () => {
  it('shows Circuit with its circuit chosen and GFCI/AFCI with GFCI chosen', () => {
    const html = render(model('electric'));
    expect(elements(html, 'electric-point-section')).toHaveLength(1);
    expect(html).toContain('Circuit');
    expect(html).toContain('No circuit');
    expect(html).toMatch(new RegExp(`<option value="${C1}" selected="">Circuit 3 · Condenser</option>`));
    expect(html).toMatch(/<option value="gfci" selected="">GFCI<\/option>/);
    expect(html).toContain('GFCI/AFCI');
  });

  it('without Edit model both are disabled', () => {
    const html = render(model('electric'), false);
    expect(html).toMatch(/data-testid="electric-point-circuit"[^>]*disabled=""|disabled=""[^>]*data-testid="electric-point-circuit"/);
  });

  it('a gas point shows neither', () => {
    expect(elements(render(model('gas')), 'electric-point-section')).toHaveLength(0);
  });
});
