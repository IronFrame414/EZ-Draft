// EZD-807 (S10 Controls Scale toggle "Options list is a setting under Defaults", NTS indicator card "mirrors the
// inspector Scale"; vault/build/assumptions/EZD-807.md Settled "Scale toggle options": the company's detail_scales
// (default all seven) as a segmented toggle in DETAIL_SCALES order; the board's three are sample; the NTS card's switch
// sets NTS or returns to the last true scale; Settled "NTS details stamped NTS": the title bubble reads "SCALE: NTS").
// Expected labels are the catalog's scale words (1 1/2", 3", NTS ...) in the registry's order, smallest first.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailCanvas } from './DetailCanvas';
import { DetailInspector } from './DetailInspector';
import { ntsSwitched, offeredScales, scaleChoices } from './detail-model';

const L = '00000000-0000-4000-8000-0000000000aa';
const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const detail = (scale: DetailData['scale']): DetailData =>
  newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale,
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  });
// The scale radios' labels, in order.
const radios = (html: string) =>
  [...html.matchAll(/role="radio"[^>]*>([^<]*)</g)].map((m) => m[1]!.replace(/&quot;/g, '"'));

describe('EZD-807 Scale toggle offers the company scales', () => {
  it('by default all seven, smallest first with NTS last', () => {
    expect(radios(render(<DetailInspector detail={detail('3')} edit={() => {}} />))).toEqual([
      '3/4"',
      '1"',
      '1 1/2"',
      '3"',
      '6"',
      'Full size',
      'NTS',
    ]);
  });

  it('a company offering three shows three; a detail at an unoffered scale still shows its own', () => {
    const three = offeredScales({ detail_scales: ['1 1/2', '3', 'nts'] });
    expect(
      radios(render(<DetailInspector detail={detail('nts')} edit={() => {}} scales={three} />)),
    ).toEqual(['1 1/2"', '3"', 'NTS']);
    expect(scaleChoices('6', three)).toEqual(['1-1/2', '3', 'nts', '6']);
  });
});

describe('EZD-807 NTS card switch', () => {
  const all = offeredScales({});

  it('on a true scale it sets NTS', () => {
    expect(ntsSwitched('3', '3', all)).toBe('nts');
    expect(ntsSwitched('6', null, all)).toBe('nts');
  });

  it('on NTS it returns to the last true scale, else the New detail default', () => {
    expect(ntsSwitched('nts', '3', all)).toBe('3');
    expect(ntsSwitched('nts', null, all)).toBe('1-1/2');
    expect(ntsSwitched('nts', null, offeredScales({ detail_scales: ['3', '6', 'nts'] }))).toBe('3');
    // A company offering only NTS: the first true scale of the board, 1 1/2".
    expect(ntsSwitched('nts', null, offeredScales({ detail_scales: ['nts'] }))).toBe('1-1/2');
  });

  it('editable: the switch is a button that mirrors the scale; view only it is an indicator', () => {
    const on = render(<DetailCanvas detail={detail('nts')} tool={null} edit={() => {}} />);
    expect(on).toMatch(/<button[^>]*role="switch" aria-checked="true"[^>]*aria-label="NTS"/);
    const off = render(<DetailCanvas detail={detail('3')} tool={null} edit={() => {}} />);
    expect(off).toMatch(/<button[^>]*role="switch" aria-checked="false"/);
    const view = render(<DetailCanvas detail={detail('nts')} tool={null} />);
    expect(view).not.toMatch(/<button[^>]*role="switch"/);
    expect(view).toMatch(/role="switch" aria-checked="true" aria-readonly="true"/);
  });

  it('the title bubble reads SCALE: NTS on an NTS detail', () => {
    expect(render(<DetailCanvas detail={detail('nts')} tool={null} />)).toContain('SCALE: NTS');
  });
});
