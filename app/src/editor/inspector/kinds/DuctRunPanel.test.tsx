// EZD-2114 AC-EZD-2114-1, -3: one selected duct run shows its inspector with its kind (Supply or Return), its size and
// the equipment and register at its ends; without Edit model or the lock it shows the view-only badge. Wording from
// vault/build/assumptions/EZD-743.md Settled ("Duct run", "Supply", "Return", "Size"; size label 8"Ø and 14"x8"),
// the Fixtures panel names of EZD-731 ("Air handler", "Supply register", "Return register") and
// vault/build/assumptions/EZD-2114.md ("Kind", "Start", "End", "None"). Markup through renderToStaticMarkup with the
// real InspectorPanel and the office catalog, English.
import type { Point } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../../test-harness/projects-markup';
import { MessagesProvider } from '../../../lib/messages';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { catalogFor } from '../../../server/messages/catalog';
import { pageMessages } from '../../../server/messages/page-messages';
import { screenSlice } from '../../../server/messages/screen-messages';
import { createModelStore } from '../../model/model-store';
import { mechanicalChoice, placeFixture } from '../../tools/fixture-tool';
import { ductRunChange } from '../../tools/model-changes';
import { applyChanges, baseObjects, F1, uid } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';

const AH = uid(1);
const RET = uid(3);
const RUN = uid(4);
const P = (x: number, y: number): Point => ({ x, y });

const hvac = (id: string, kind: 'air_handler' | 'return', x: number, y: number) => {
  const c = placeFixture(mechanicalChoice(kind), { x, y }, {
    level: F1,
    objects: [],
    newId: () => id,
    status: 'new',
  });
  expect(c).not.toBeNull();
  return c!;
};

function objects(
  kind: 'supply' | 'return',
  size: { shape: 'round'; diameter: number } | { shape: 'rectangular'; width: number; height: number },
  startId: string | null,
  endId: string | null,
): Map<string, ObjectValue> {
  return applyChanges(baseObjects(), [
    hvac(AH, 'air_handler', 0, 0),
    hvac(RET, 'return', -60, 0),
    ductRunChange({
      id: RUN,
      type: 'duct_run',
      data: {
        geometry: { points: [P(0, 0), P(-60, 0)] },
        status: 'new',
        level: F1,
        attributes: { kind, size, startId, endId },
      },
    }),
  ]);
}

function render(o: Map<string, ObjectValue>, id: string, canEdit = true): string {
  const store = createModelStore({ objects: o });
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
  return textOf(found[0]!.inner).replace(/&quot;/g, '"');
};

describe('EZD-2114 duct run inspector', () => {
  it('AC-EZD-2114-1 a return run from the air handler to a return register shows kind, size and both ends', () => {
    const html = render(objects('return', { shape: 'rectangular', width: 14, height: 8 }, AH, RET), RUN);
    expect(html).toContain('data-inspector-kind="duct_run"');
    expect(one(html, 'inspector-title')).toBe('Duct run');
    expect(one(html, 'inspector-subtitle')).toBe('New');
    expect(one(html, 'duct-run-kind')).toBe('Return');
    expect(one(html, 'duct-run-size')).toBe('14"x8"');
    expect(one(html, 'duct-run-start')).toBe('Air handler');
    expect(one(html, 'duct-run-end')).toBe('Return register');
    expect(html).toContain('Kind');
    expect(html).toContain('Size');
    expect(html).toContain('Start');
    expect(html).toContain('End');
    expect(elements(html, 'inspector-view-only')).toHaveLength(0);
  });

  it('AC-EZD-2114-1 a supply run with a free end shows None for it', () => {
    const html = render(objects('supply', { shape: 'round', diameter: 8 }, AH, null), RUN);
    expect(one(html, 'duct-run-kind')).toBe('Supply');
    expect(one(html, 'duct-run-size')).toBe('8"Ø');
    expect(one(html, 'duct-run-start')).toBe('Air handler');
    expect(one(html, 'duct-run-end')).toBe('None');
  });

  it('AC-EZD-2114-3 without Edit model or the lock the run shows, view only', () => {
    const html = render(objects('supply', { shape: 'round', diameter: 8 }, AH, RET), RUN, false);
    expect(one(html, 'inspector-title')).toBe('Duct run');
    expect(elements(html, 'inspector-view-only')).toHaveLength(1);
  });

  it('AC-EZD-2114-1 its words load with the inspector, not only with the Fixtures panel', () => {
    const slice = screenSlice('inspector-fields');
    for (const key of [
      'office.duct_run.title',
      'office.duct_run.kind.supply',
      'office.duct_run.none',
      'office.fixtures.mechanical.air_handler',
      'office.fixtures.mechanical.return',
    ])
      expect(slice[key], key).toBeDefined();
    // An exhaust fan's name is the editor page's own (office.fixtures.detail.).
    expect(pageMessages('editor')['office.fixtures.detail.exhaust_fan']).toBe('Exhaust fan');
    expect(slice['office.fixtures.mechanical.air_handler']).toBe('Air handler');
    expect(slice['office.duct_run.title']).toBe('Duct run');
  });
});
