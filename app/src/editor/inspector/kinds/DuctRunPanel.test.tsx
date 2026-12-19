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
import type { Objects } from '../../model/patches';
import { mechanicalChoice, placeFixture } from '../../tools/fixture-tool';
import { ductRunChange } from '../../tools/model-changes';
import { applyChanges, baseObjects, F1, uid } from '../../tools/test-utils/fixtures';
import { InspectorPanel } from '../InspectorPanel';
import { parseDuctSize } from '../../tools/fixture-tool';
import { ductRunAttributesChange, ductRunOf, ductSizeText } from './DuctRunPanel';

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

// EZD-2181: with Edit model and the lock, Kind is a choice and Size a box: the chosen option's text and the box's value.
const chosen = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return textOf(/<option[^>]*selected=""[^>]*>([^<]*)<\/option>/.exec(found[0]!.inner)?.[1] ?? '');
};
const boxValue = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return (/value="([^"]*)"/.exec(found[0]!.attrs)?.[1] ?? '').replace(/&quot;/g, '"');
};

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
    expect(chosen(html, 'duct-run-kind-input')).toBe('Return');
    expect(boxValue(html, 'duct-run-size-input')).toBe('14" x 8"');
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
    expect(chosen(html, 'duct-run-kind-input')).toBe('Supply');
    expect(boxValue(html, 'duct-run-size-input')).toBe('8"');
    expect(one(html, 'duct-run-start')).toBe('Air handler');
    expect(one(html, 'duct-run-end')).toBe('None');
  });

  it('AC-EZD-2114-3 without Edit model or the lock the run shows, view only', () => {
    const html = render(objects('supply', { shape: 'round', diameter: 8 }, AH, RET), RUN, false);
    expect(one(html, 'inspector-title')).toBe('Duct run');
    expect(elements(html, 'inspector-view-only')).toHaveLength(1);
    // EZD-2181: view only, kind and size read as text (the 8"Ø label), with no choice or box.
    expect(one(html, 'duct-run-kind')).toBe('Supply');
    expect(one(html, 'duct-run-size')).toBe('8"Ø');
    expect(elements(html, 'duct-run-kind-input')).toHaveLength(0);
    expect(elements(html, 'duct-run-size-input')).toHaveLength(0);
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

// EZD-2181 (AC-EZD-2181-3; audit 2026-12-17 N15 "A duct run's kind and size cannot be changed after it is placed ...
// Plain fix: make Supply / Return and the size editable in the inspector"; sizes typed as the Fixtures panel reads them,
// vault/build/assumptions/EZD-743.md "a round diameter (8\") or width x height (14\" x 8\")").
describe('EZD-2181 duct run kind and size are editable', () => {
  const runOf = (o: Objects) => ductRunOf(o, RUN)!.data.attributes;

  it('AC-EZD-2181-3 Supply to Return is one change that keeps the size and both ends', () => {
    const o = objects('supply', { shape: 'round', diameter: 8 }, AH, RET);
    const change = ductRunAttributesChange(o, RUN, { kind: 'return' });
    expect(change).not.toBeNull();
    expect(runOf(applyChanges(o, [change!]))).toEqual({
      kind: 'return',
      size: { shape: 'round', diameter: 8 },
      startId: AH,
      endId: RET,
    });
  });

  it('AC-EZD-2181-3 a typed 14" x 8" makes the run rectangular 14 by 8; 10" makes it round 10', () => {
    const o = objects('supply', { shape: 'round', diameter: 8 }, AH, RET);
    const rect = ductRunAttributesChange(o, RUN, { size: parseDuctSize('14" x 8"')! });
    expect(runOf(applyChanges(o, [rect!])).size).toEqual({ shape: 'rectangular', width: 14, height: 8 });
    const round = ductRunAttributesChange(o, RUN, { size: parseDuctSize('10"')! });
    expect(runOf(applyChanges(o, [round!])).size).toEqual({ shape: 'round', diameter: 10 });
  });

  it('no change when nothing changes; the box text reads back as the same size', () => {
    const o = objects('return', { shape: 'rectangular', width: 14, height: 8 }, AH, RET);
    expect(ductRunAttributesChange(o, RUN, { kind: 'return' })).toBeNull();
    expect(ductRunAttributesChange(o, RUN, { size: { shape: 'rectangular', width: 14, height: 8 } })).toBeNull();
    expect(parseDuctSize(ductSizeText({ shape: 'rectangular', width: 14, height: 8 }))).toEqual({
      shape: 'rectangular',
      width: 14,
      height: 8,
    });
    expect(parseDuctSize(ductSizeText({ shape: 'round', diameter: 8 }))).toEqual({ shape: 'round', diameter: 8 });
    expect(ductRunAttributesChange(o, uid(99), { kind: 'supply' })).toBeNull();
  });

  it('a kind choice in the inspector is one undo step on the store', () => {
    const store = createModelStore({ objects: objects('supply', { shape: 'round', diameter: 8 }, AH, RET) });
    const change = ductRunAttributesChange(store.getState().objects, RUN, { kind: 'return' });
    store.applyEdit([change!]);
    expect(runOf(store.getState().objects).kind).toBe('return');
    store.undo();
    expect(runOf(store.getState().objects).kind).toBe('supply');
  });
});
