// EZD-919 (S12 Controls "Mismatch callout on plan | Plan card | Shows \"2020: B21 / plan: B18 + F3\""; board S12 plan
// card: an amber callout "2020: B18 + F3" over "plan: B21" at the B21 box). EZD-404's board run as the plan
// (test-utils/board-run.ts); the B18 tag on the B21 box with order lines #9 B18 and #10 F3 is the one open mismatch.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { openMismatches, planBoxes, planCallouts, type CompareData } from '../../lib/supplier/compare';
import { boxStatuses, type SupplierTag } from '../../lib/supplier/tags';
import { catalogFor } from '../../server/messages/catalog';
import { supplierPlanOf } from '../../server/supplier-tags/plan';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, cabId } from '../../editor/cabinets/test-utils/board-run';
import { PlanCard } from './PlanCard';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const plan = supplierPlanOf(modelObjects(boardModel()));
const boxes = planBoxes(plan);
const B21 = cabId(6);
const tags: SupplierTag[] = [{ id: 't1', view: 1, x: 0.8, y: 0.5, code: 'B18', status: 'mismatch', boxId: B21 }];
const data: CompareData = {
  lines: [
    { id: 'l9', sourceFileId: 'r1', lineNo: 9, code: 'B18', width: 18, face: null, finish: null },
    { id: 'l10', sourceFileId: 'r1', lineNo: 10, code: 'F3', width: 3, face: null, finish: null },
  ],
  tagLines: { t1: 'l9' },
  flags: {},
  supplierEmail: true,
};
const card = (d: CompareData) =>
  render(
    <PlanCard
      plan={plan}
      boxStatus={boxStatuses(tags)}
      selectedBoxId={null}
      ghost={null}
      onBox={() => {}}
      callouts={planCallouts(openMismatches(tags, d, boxes))}
    />,
  );

describe('EZD-919 plan card mismatch callout', () => {
  it('an open mismatch draws one callout at its box: "2020: B18 + F3" over "plan: B21"', () => {
    const callouts = elements(card(data), 'supplier-plan-callout');
    expect(callouts).toHaveLength(1);
    expect(callouts[0]!.attrs).toContain(`data-box-id="${B21}"`);
    expect(textOf(callouts[0]!.inner)).toBe('2020: B18 + F3plan: B21');
  });

  it('a flagged (kept) mismatch has no callout; nor does a card given none', () => {
    expect(elements(card({ ...data, flags: { t1: '2026-12-05T15:00:00Z' } }), 'supplier-plan-callout')).toHaveLength(0);
    const plain = render(
      <PlanCard plan={plan} boxStatus={boxStatuses(tags)} selectedBoxId={null} ghost={null} onBox={() => {}} />,
    );
    expect(elements(plain, 'supplier-plan-callout')).toHaveLength(0);
  });
});
