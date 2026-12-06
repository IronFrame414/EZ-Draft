// EZD-919 (S12 Layout "Inspector: ... 2020 report vs plan comparison; mismatches list; info note; mismatch actions";
// S12 Controls Comparison table "Mismatch rows marked", Update plan to match "Requires edit lock", Keep plan, flag to
// supplier; S12 States "Offline: ... Flag disabled with a Needs connection note"; board S12; AC-EZD-919-1, -2;
// vault/build/assumptions/EZD-919.md Settled "Comparison rows", "Keep plan, flag to supplier", "Numbers for tests").
// Rendered in the real office catalog, English, with EZD-404's board run as the plan (test-utils/board-run.ts): the
// B18 tag on the B21 box with order lines #9 B18 and #10 F3 differs on the code ("B18 + F3" vs "B21") and agrees on
// the width (21" overall); the run's fit chip reads EZD-407's "Run 117" fits wall 117 1/2" · 1/2" scribe".
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { openMismatches, planBoxes, type CompareData } from '../../lib/supplier/compare';
import type { SupplierTag } from '../../lib/supplier/tags';
import { catalogFor } from '../../server/messages/catalog';
import { supplierPlanOf } from '../../server/supplier-tags/plan';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, cabId } from '../../editor/cabinets/test-utils/board-run';
import { TagInspector, type InspectorActions } from './TagInspector';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const plan = supplierPlanOf(modelObjects(boardModel()));
const boxes = planBoxes(plan);
const B21 = cabId(6);
const REPORT = 'r1';
const tag: SupplierTag = { id: 't1', view: 1, x: 0.8, y: 0.5, code: 'B18', status: 'mismatch', boxId: B21 };
const tags = [tag];
const data: CompareData = {
  lines: [
    { id: 'l9', sourceFileId: REPORT, lineNo: 9, code: 'B18', width: 18, face: null, finish: null },
    { id: 'l10', sourceFileId: REPORT, lineNo: 10, code: 'F3', width: 3, face: null, finish: null },
  ],
  tagLines: { t1: 'l9' },
  flags: {},
  supplierEmail: true,
};
const noop = () => {};
const actions = (over: Partial<InspectorActions> = {}): InspectorActions => ({
  canUpdate: true,
  canFlag: true,
  online: true,
  busy: null,
  link: null,
  notice: null,
  onUpdate: noop,
  onFlag: noop,
  onCopy: noop,
  ...over,
});
const view = (d: CompareData, a: InspectorActions) =>
  render(
    <TagInspector
      tag={tag}
      tags={tags}
      plan={plan}
      data={d}
      boxes={boxes}
      mismatches={openMismatches(tags, d, boxes)}
      supplierName="[Supplier]"
      projectHref="/projects/p1"
      actions={a}
      onSelectTag={noop}
    />,
  );
const disabled = (html: string, testId: string) =>
  new RegExp(`<button[^>]*disabled=""[^>]*data-testid="${testId}"`).test(html);

describe('EZD-919 tag inspector', () => {
  it('marks the code row as a mismatch and the width row as agreeing; lists the mismatch as the board, with "same 21" overall"', () => {
    const html = view(data, actions());
    expect(html).toMatch(/data-testid="supplier-compare-code" data-ok="false"/);
    expect(html).toMatch(/data-testid="supplier-compare-width" data-ok="true"/);
    expect(html).toContain('B18 + F3');
    // Board S12 mismatch row: the filler by its width.
    expect(html).toContain('2020 report says B18 + 3&quot; filler, plan has B21');
    expect(html).toContain('order line #9 · same 21&quot; overall');
    expect(html).toContain('data-status="mismatch"');
  });

  it('shows the run fit chip (EZD-407 wording): Run 117" fits wall 117 1/2"', () => {
    const html = view(data, actions());
    expect(html).toMatch(/data-testid="supplier-fit-chip" data-fit="fits"/);
    expect(html).toContain('Run 117&quot; fits wall 117 1/2&quot;');
  });

  it('the info note gives the wall length as measured, with the run scribe; none once the tag is flagged', () => {
    const html = view(data, actions());
    expect(html).toContain('data-testid="supplier-info-note"');
    expect(html).toContain('Wall measured 117 1/2&quot;. The plan run has a 1/2&quot; scribe.');
    expect(html.indexOf('supplier-mismatches')).toBeLessThan(html.indexOf('supplier-info-note'));
    expect(html.indexOf('supplier-info-note')).toBeLessThan(html.indexOf('supplier-actions'));
    expect(view({ ...data, flags: { t1: '2026-12-05T15:00:00Z' } }, actions())).not.toContain('supplier-info-note');
  });

  it('Update plan to match and Keep plan, flag are on for an open mismatch; Copy link waits for a flag', () => {
    const html = view(data, actions());
    expect(disabled(html, 'supplier-update-plan')).toBe(false);
    expect(disabled(html, 'supplier-flag')).toBe(false);
    expect(disabled(html, 'supplier-copy-link')).toBe(true);
  });

  it('without the lock Update plan to match is off; offline Flag is off with Needs connection', () => {
    const html = view(data, actions({ canUpdate: false, online: false }));
    expect(disabled(html, 'supplier-update-plan')).toBe(true);
    expect(disabled(html, 'supplier-flag')).toBe(true);
    expect(html).toContain('Needs connection');
  });

  it('with no supplier email Flag is off with its note', () => {
    const html = view({ ...data, supplierEmail: false }, actions());
    expect(disabled(html, 'supplier-flag')).toBe(true);
    expect(html).toContain('Add the supplier&#x27;s email to flag this.');
  });

  it('a flagged tag shows Flagged and is no longer an open mismatch', () => {
    const html = view({ ...data, flags: { t1: '2026-12-05T15:00:00Z' } }, actions({ link: 'http://x/c/abc' }));
    expect(html).toContain('data-testid="supplier-flagged"');
    expect(html).toContain('Flagged Dec 5');
    expect(html).toContain('No mismatches in this file.');
    expect(disabled(html, 'supplier-copy-link')).toBe(false);
  });
});
