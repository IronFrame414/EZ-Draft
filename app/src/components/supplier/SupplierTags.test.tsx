// EZD-917 (AC-EZD-917-1 "A tag linked to a box highlights both"; S12 Controls Amber "Not in plan" tag, Plan card box
// click "Linked boxes tinted; mismatch amber; ghost dashed", Linked / flagged counts; board S12; vault/build/assumptions/
// EZD-917.md Settled "Flagged in the tag list", "Numbers for tests"). Rendered in the real office catalog, English, with
// EZD-404's board run as the plan (test-utils/board-run.ts). Clicks are the e2e's (supplier-tags.spec.ts).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { boxStatuses, ghostBox, selectionOf, type SupplierTag } from '../../lib/supplier/tags';
import { catalogFor } from '../../server/messages/catalog';
import { supplierPlanOf } from '../../server/supplier-tags/plan';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, cabId } from '../../editor/cabinets/test-utils/board-run';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { PlanCard } from './PlanCard';
import { RenderingCard } from './RenderingCard';
import { SupplierTagList } from './SupplierTagList';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const plan = supplierPlanOf(modelObjects(boardModel()));
const SB36 = cabId(4);
const W3030 = cabId(8);
const tags: SupplierTag[] = [
  { id: 't1', view: 1, x: 0.44, y: 0.52, code: 'SB36', status: 'linked', boxId: SB36 },
  { id: 't2', view: 1, x: 0.2, y: 0.3, code: 'W3030', status: 'linked', boxId: W3030 },
  { id: 't3', view: 1, x: 0.36, y: 0.31, code: 'W1530', status: 'not_in_plan', boxId: null },
];
const file = {
  id: 'f1',
  name: '2020_persp_02.png',
  supplierName: '[Supplier]',
  kind: 'image' as const,
  views: 1,
  url: 'https://storage.example/sign/f1',
};
const noop = () => {};

const attrOf = (html: string, testId: string, attr: string, value: string) =>
  new RegExp(`<[^>]*data-testid="${testId}"[^>]*${attr}="${value}"`).test(html) ||
  new RegExp(`<[^>]*${attr}="${value}"[^>]*data-testid="${testId}"`).test(html);

describe('EZD-917 Supplier markup cards', () => {
  it('AC-EZD-917-1 the selected linked tag and its box are both marked selected', () => {
    const sel = selectionOf(tags, { tagId: 't1', boxId: null });
    const card = render(
      <RenderingCard
        file={file}
        tags={tags}
        view={1}
        onView={noop}
        selectedId={sel.tagId}
        onSelectTag={noop}
        onPlace={null}
      />,
    );
    const pills = elements(card, 'supplier-tag');
    expect(pills).toHaveLength(3);
    expect(card).toMatch(/data-tag-id="t1"[^>]*data-selected="true"/);
    expect(card).not.toMatch(/data-tag-id="t2"[^>]*data-selected="true"/);

    const planHtml = render(
      <PlanCard plan={plan} boxStatus={boxStatuses(tags)} selectedBoxId={sel.boxId} ghost={null} onBox={noop} />,
    );
    expect(planHtml).toMatch(new RegExp(`data-box-id="${SB36}" data-code="SB36"[^>]*data-status="linked" data-selected="true"`));
    // Only the one box is selected.
    expect(planHtml.match(/data-selected="true"/g)).toHaveLength(1);
  });

  it('a not-in-plan tag reads "Not in plan: W1530" and its ghost box is dashed with "?"', () => {
    const card = render(
      <RenderingCard file={file} tags={tags} view={1} onView={noop} selectedId="t3" onSelectTag={noop} onPlace={null} />,
    );
    const ghostTag = elements(card, 'supplier-tag').find((e) => e.inner.includes('W1530'));
    expect(textOf(ghostTag!.inner)).toBe('Not in plan: W1530');
    expect(attrOf(card, 'supplier-tag', 'data-flagged', 'true')).toBe(true);
    const ghost = ghostBox(tags[2]!, tags, plan);
    const planHtml = render(
      <PlanCard plan={plan} boxStatus={boxStatuses(tags)} selectedBoxId={null} ghost={ghost} onBox={noop} />,
    );
    const g = elements(planHtml, 'supplier-plan-ghost');
    expect(g).toHaveLength(1);
    expect(textOf(g[0]!.inner)).toBe('?');
    expect(planHtml).toContain('Linked to a tag');
    expect(planHtml).toContain('Mismatch or missing');
    expect(planHtml).toContain('Wall cabinet above');
    expect(planHtml).toContain('Appliance, not tagged');
  });

  it('one view: no view chips; Tags on and Off, Fit and Opacity 100% as the board', () => {
    const card = render(
      <RenderingCard file={file} tags={tags} view={1} onView={noop} selectedId={null} onSelectTag={noop} onPlace={null} />,
    );
    expect(elements(card, 'supplier-views')).toHaveLength(0);
    expect(textOf(elements(card, 'supplier-tags-on')[0]!.inner)).toBe('Tags on');
    expect(textOf(elements(card, 'supplier-tags-off')[0]!.inner)).toBe('Off');
    expect(textOf(elements(card, 'supplier-fit')[0]!.inner)).toBe('Fit');
    expect(card).toContain('100%');
    const two = render(
      <RenderingCard
        file={{ ...file, views: 2 }}
        tags={tags}
        view={2}
        onView={noop}
        selectedId={null}
        onSelectTag={noop}
        onPlace={null}
      />,
    );
    expect(textOf(elements(two, 'supplier-views')[0]!.inner)).toBe('Views in fileView 1View 2');
    // Tags of view 1 are not drawn on view 2.
    expect(elements(two, 'supplier-tag')).toHaveLength(0);
  });

  it('the tag list: rows with location, Flagged (n) and "2 linked · 1 flagged"', () => {
    const html = render(
      <SupplierTagList
        tags={tags}
        selectedId="t1"
        onSelect={noop}
        locationOf={(t) => (t.boxId === SB36 ? 'Back wall run · box 3' : null)}
      />,
    );
    const rows = elements(html, 'supplier-tag-row');
    expect(rows).toHaveLength(3);
    expect(textOf(rows[0]!.inner)).toContain('SB36');
    expect(textOf(rows[0]!.inner)).toContain('Back wall run · box 3');
    expect(html).toMatch(/data-tag-id="t3"[^>]*data-flagged="true"/);
    expect(textOf(elements(html, 'supplier-tag-filter-flagged')[0]!.inner)).toBe('Flagged 1');
    expect(textOf(elements(html, 'supplier-tag-counts')[0]!.inner)).toBe('2 linked1 flagged');
  });
});
