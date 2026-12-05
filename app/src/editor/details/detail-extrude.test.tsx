// EZD-813 (AC-EZD-813-2 "an open profile leaves the button disabled"; S10 Extrude to 3D "Inspector footer (primary)
// ... Disabled unless a closed profile is selected or present"; vault/build/assumptions/EZD-813.md Settled "Which
// profile; default length" ("Select a closed shape"), "The 3D viewer" ("a small card under the inspector actions")).
// The click, the extrude box and the save on a real page are app/e2e/detail-extrude.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { newDetailData, type DetailData, type DetailShape } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailInspector } from './DetailInspector';
import { withExtrusion } from './detail-extrude';

const L1 = '22222222-2222-4222-8222-222222222222';
const R = '66666666-6666-4666-8666-666666666661';
const LN = '66666666-6666-4666-8666-666666666662';
const X1 = '99999999-9999-4999-8999-999999999991';

const detail = (shapes: DetailShape[]): DetailData => ({
  ...newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: L1,
    layerName: 'Layer 1',
  }),
  shapes,
});
const shelf: DetailShape = { id: R, role: 'cut', layer: L1, kind: 'rectangle', a: { x: 0, y: 0 }, b: { x: 10, y: 1.75 } };
const line: DetailShape = { id: LN, role: 'cut', layer: L1, kind: 'line', a: { x: 0, y: 3 }, b: { x: 10, y: 3 } };

const html = (d: DetailData, o: { edit?: boolean; selection?: readonly string[] } = {}) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <DetailInspector detail={d} edit={o.edit === false ? undefined : () => {}} selection={o.selection} />
    </MessagesProvider>,
  );

const extrudeButton = (markup: string): string => {
  const m = /<button[^>]*data-testid="detail-extrude"[^>]*>/.exec(markup);
  if (m === null) throw new Error('no Extrude to 3D button');
  return m[0];
};

describe('EZD-813 AC-EZD-813-2 Extrude to 3D is off without a closed profile', () => {
  it('an open line only: disabled, saying to select a closed shape', () => {
    const b = extrudeButton(html(detail([line])));
    expect(b).toContain('disabled');
    expect(b).toContain('title="Select a closed shape"');
  });

  it('the open line selected beside a closed shape: disabled', () => {
    expect(extrudeButton(html(detail([shelf, line]), { selection: [LN] }))).toContain('disabled');
  });

  it('one closed shape present, nothing selected: on', () => {
    expect(extrudeButton(html(detail([shelf, line])))).not.toContain('disabled');
  });

  it('the closed shape selected: on', () => {
    expect(extrudeButton(html(detail([shelf, line]), { selection: [R] }))).not.toContain('disabled');
  });

  it('view only: off', () => {
    expect(extrudeButton(html(detail([shelf]), { edit: false }))).toContain('disabled');
  });
});

describe('EZD-813 the 3D viewer card', () => {
  it('shows under the actions once the detail has a piece, view only too', () => {
    const d = withExtrusion(detail([shelf]), X1, R, 48);
    for (const edit of [true, false]) {
      const markup = html(d, { edit });
      expect(markup).toContain('data-testid="detail-solid"');
      expect(markup.indexOf('data-testid="detail-solid"')).toBeGreaterThan(markup.indexOf('data-testid="detail-extrude"'));
      expect(markup).toContain('Drag to rotate');
    }
  });

  it('is absent with no piece', () => {
    expect(html(detail([shelf]))).not.toContain('data-testid="detail-solid"');
  });
});
