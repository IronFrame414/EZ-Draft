// EZD-2035 (AC-EZD-2035-1 "On the cabinet run elevation ... the Detail callout tool draws a section line ... Cutting
// needs Edit model and the edit lock"; AC-EZD-2035-3 "The elevation keeps a section callout linked to the new detail,
// '{n}' before placement and '{n} / {sheet}' after; clicking it opens the detail"). Markup through
// renderToStaticMarkup (L-020); the press, drag and lift are covered by app/e2e/detail-cut-elevation.spec.ts.
// Board S04's run starts at the back wall's start and runs along it, so the run's x is the distance along the wall.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, newDetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { NO_CABINET_SELECTION, cabinetView, modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, CAB_WALL } from '../../editor/cabinets/test-utils/board-run';
import type { Objects } from '../../editor/model/patches';
import { CabinetRunScreen } from './CabinetRunView';
import { shownSections, type CabinetSectionProps } from './ElevationSection';

const DETAIL = 'd0000000-0000-4000-8000-000000000001';
const CALLOUT = 'd0000000-0000-4000-8000-000000000002';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

function model(placed: boolean, side: 'left' | 'right' = 'left'): Objects {
  const m = new Map(boardModel());
  m.set(DETAIL, {
    type: 'detail',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      ...newDetailData({
        number: 2,
        title: 'Section',
        scale: '1-1/2',
        start: 'cut',
        layerId: 'd0000000-0000-4000-8000-000000000003',
        layerName: 'Layer 1',
      }),
      placement: placed ? { sheet: 'A5.0', position: { x: 1, y: 1 } } : null,
    } as unknown as Record<string, unknown>,
  });
  m.set(CALLOUT, {
    type: 'detail_callout',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: {
        points: [
          { x: 10, y: 60 },
          { x: 10, y: 10 },
        ],
      },
      level: CAB_FLOOR,
      attributes: { kind: 'section', detailId: DETAIL, elevation: { wallId: CAB_WALL, side } },
    },
  });
  return m;
}

const props = (objects: Objects, armed: boolean): { view: ReturnType<typeof cabinetView>; section: CabinetSectionProps } => {
  const parsed = modelObjects(objects);
  const view = cabinetView(parsed, CAB_FLOOR)!;
  return {
    view,
    section: { armed, canCut: true, callouts: shownSections(view, parsed), onCut: () => {}, onOpen: () => {} },
  };
};

const screen = (objects: Objects, armed: boolean) => {
  const p = props(objects, armed);
  return html(<CabinetRunScreen view={p.view} selection={NO_CABINET_SELECTION} onInput={() => {}} section={p.section} />);
};

describe('EZD-2035 section callouts on the cabinet run elevation', () => {
  it('reads its detail "{n}" before placement and "{n} / {sheet}" after, at its place along the wall', () => {
    const before = shownSections(props(model(false), false).view!, modelObjects(model(false)));
    expect(before).toEqual([{ id: CALLOUT, detailId: DETAIL, x: 10, from: 60, to: 10, label: '2' }]);
    const after = shownSections(props(model(true), false).view!, modelObjects(model(true)));
    expect(after.map((c) => c.label)).toEqual(['2 / A5.0']);
  });

  it('is drawn with its bubble, linked to its detail; a callout of the other face is not', () => {
    const s = screen(model(true), false);
    expect(s).toContain(`data-testid="cabinet-section-callout" data-detail-id="${DETAIL}" data-label="2 / A5.0"`);
    expect(s).toContain('data-testid="cabinet-section-bubble"');
    expect(screen(model(true, 'right'), false)).not.toContain('data-testid="cabinet-section-callout"');
  });

  it('with the tool on, the elevation takes the section line and the hint shows', () => {
    const on = screen(model(false), true);
    expect(on).toContain('data-testid="cabinet-section-catch"');
    expect(on).toContain('Drag down the elevation to cut a section, or click a bubble to open its detail');
    const off = screen(model(false), false);
    expect(off).not.toContain('data-testid="cabinet-section-catch"');
    expect(off).not.toContain('data-testid="cabinet-section-hint"');
  });
});
