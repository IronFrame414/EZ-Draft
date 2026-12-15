// EZD-2115 (AC-EZD-2115-1, -3; S03 Canvas interactions "two-finger drag | Pan"; S10 Keynote bubble click "Selects the
// keynote and highlights its row"): which presses pan, the two-finger move worked by hand at 12 px per detail inch
// (1 1/2" = 1'-0" at 100%), the Pan button on the tool bar, and the selected keynote's row marked. Markup in the real
// office catalog, English.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { pansOnPress, twoFingerView } from './detail-pan';
import { DetailCanvas } from './DetailCanvas';
import { INSPECTOR_SECTIONS } from './inspector-sections';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const P = (x: number, y: number) => ({ x, y });
const K1 = '00000000-0000-4000-8000-000000000031';
const K2 = '00000000-0000-4000-8000-000000000032';
const detail: DetailData = {
  ...newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: '22222222-2222-4222-8222-222222222222',
    layerName: 'Layer 1',
  }),
  keynotes: [
    { id: K1, number: 1, text: 'Steel angle', bubble: P(20, 20) },
    { id: K2, number: 2, text: 'Cleat', bubble: null },
  ],
};

describe('EZD-2115 pan presses', () => {
  it('the middle button pans with any tool; the left button only with the Pan tool; with the Pan tool on one finger pans too', () => {
    expect(pansOnPress(1, 'mouse', null)).toBe(true);
    expect(pansOnPress(1, 'mouse', 'line')).toBe(true);
    expect(pansOnPress(0, 'mouse', 'pan')).toBe(true);
    expect(pansOnPress(0, 'pen', 'pan')).toBe(true);
    expect(pansOnPress(0, 'mouse', null)).toBe(false);
    expect(pansOnPress(2, 'mouse', 'pan')).toBe(false);
    expect(pansOnPress(0, 'touch', 'pan')).toBe(true);
    // With no tool or another tool on, one finger selects or draws; a touch has no middle button.
    expect(pansOnPress(0, 'touch', null)).toBe(false);
    expect(pansOnPress(0, 'touch', 'line')).toBe(false);
    expect(pansOnPress(1, 'touch', null)).toBe(false);
  });

  it('two fingers moved 24 px right pan the view 2" left, zoom kept', () => {
    const v = twoFingerView(
      { x: 0, y: 0, ppi: 12 },
      [P(0, 0), P(100, 0)],
      [P(24, 0), P(124, 0)],
      12,
    );
    expect(v).toEqual({ x: -2, y: 0, ppi: 12 });
  });

  it('two fingers moved 24 px down pan the view 2" up', () => {
    const v = twoFingerView(
      { x: 0, y: 0, ppi: 12 },
      [P(0, 0), P(100, 0)],
      [P(0, 24), P(100, 24)],
      12,
    );
    expect(v).toEqual({ x: 0, y: 2, ppi: 12 });
  });

  it('two fingers spread to twice as far apart zoom to 200% about their midpoint', () => {
    // Midpoint 50 → 100 px: pan 50 px; then ×2 about (100, 0), which stays on detail x = 50/12.
    const v = twoFingerView(
      { x: 0, y: 0, ppi: 12 },
      [P(0, 0), P(100, 0)],
      [P(0, 0), P(200, 0)],
      12,
    );
    expect(v.ppi).toBe(24);
    expect(v.x).toBeCloseTo(0, 9);
    expect(v.y).toBeCloseTo(0, 9);
  });
});

describe('EZD-2115 Pan on the tool bar', () => {
  it('Pan follows Break on the tool bar and shows pressed with the Pan tool on', () => {
    const html = render(
      <DetailCanvas detail={detail} tool="pan" onTool={() => {}} edit={() => {}} />,
    );
    const bar = html.slice(
      html.indexOf('aria-label="Detail tools"'),
      html.indexOf('data-testid="detail-nts"'),
    );
    expect(bar.indexOf('>Pan<')).toBeGreaterThan(bar.indexOf('>Break<'));
    expect(bar).toMatch(/aria-pressed="true"[^>]*>Pan</);
  });
});

describe('EZD-2115 keynote row highlight', () => {
  const Keynotes = INSPECTOR_SECTIONS.find((s) => s.id === 'keynotes')!.Section;
  it('the keynote selected on the canvas marks its row, and only its row', () => {
    const html = render(<Keynotes detail={detail} edit={() => {}} selection={[K1]} />);
    const rows = html.split('<li').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('aria-current="true"');
    expect(rows[1]).not.toContain('aria-current');
  });

  it('with nothing selected no row is marked', () => {
    const html = render(<Keynotes detail={detail} edit={() => {}} />);
    expect(html).not.toContain('aria-current');
  });
});
