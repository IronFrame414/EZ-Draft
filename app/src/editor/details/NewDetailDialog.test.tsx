// EZD-802 (AC-EZD-802-1 "Blank and Parts starts create a detail."; S10 Decision 10; S10 Scale toggle "Set at creation",
// "Options list is a setting under Defaults"; S10 Decision 2 scales; vault/build/assumptions/EZD-802.md Settled rows:
// tiles Blank and Parts only, Scale from detail_scales, default 1 1/2" = 1'-0" when offered else the first offered).
// Expected values: the spec's start and scale names, the Defaults registry's scale spellings ('1 1/2') and the
// detail schema's ('1-1/2').
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { textOf } from '../../../test-harness/projects-markup';
import { NewDetailDialog } from './NewDetailDialog';
import { createDetail, NEW_DETAIL_STARTS, newDetailScale, offeredScales } from './detail-model';

const D = '33333333-3333-4333-8333-333333333333';
const L = '22222222-2222-4222-8222-222222222222';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const text = (html: string) =>
  textOf(html)
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/** The labels of the radios in markup order, each with its checked state. */
const radios = (html: string) =>
  [
    ...html.matchAll(
      /<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*>([^<]*)<\/button>/g,
    ),
  ].map((m) => [m[2]!.replace(/&quot;/g, '"'), m[1] === 'true'] as const);

describe('EZD-802 New detail dialog', () => {
  // EZD-812 adds the Underlay start (S10 Decision 10 order: after Parts).
  it('offers the Blank, Parts, Underlay and Copy saved detail starts, Blank picked first', () => {
    // EZD-814 adds Copy saved detail (Decision 10 order: last).
    expect(NEW_DETAIL_STARTS).toEqual(['blank', 'parts', 'underlay', 'copy']);
    const html = render(
      <NewDetailDialog scales={['1-1/2', '3', 'nts']} onCreate={() => {}} onCancel={() => {}} />,
    );
    const all = text(html);
    expect(all).not.toContain('Cut from model');
    const r = radios(html);
    expect(r.slice(0, 4)).toEqual([
      ['Blank', true],
      ['Parts', false],
      ['Underlay', false],
      ['Copy saved detail', false],
    ]);
  });

  it('Scale lists the offered scales and starts on 1 1/2"', () => {
    const html = render(
      <NewDetailDialog
        scales={['3/4', '1-1/2', '3', 'nts']}
        onCreate={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(radios(html).slice(4)).toEqual([
      ['3/4"', false],
      ['1 1/2"', true],
      ['3"', false],
      ['NTS', false],
    ]);
  });

  it('without 1 1/2" offered, Scale starts on the first offered scale', () => {
    const html = render(
      <NewDetailDialog scales={['3', '6', 'nts']} onCreate={() => {}} onCancel={() => {}} />,
    );
    expect(radios(html).slice(4)).toEqual([
      ['3"', true],
      ['6"', false],
      ['NTS', false],
    ]);
    expect(newDetailScale(['3', '6', 'nts'])).toBe('3');
    expect(newDetailScale(['nts', '1-1/2'])).toBe('1-1/2');
  });

  it('the offered scales come from the "Detail scales offered" Default, smallest first, NTS last', () => {
    expect(offeredScales({ detail_scales: ['nts', '3', '1 1/2'] })).toEqual(['1-1/2', '3', 'nts']);
    expect(
      offeredScales({ detail_scales: ['3/4', '1', '1 1/2', '3', '6', 'full', 'nts'] }),
    ).toEqual(['3/4', '1', '1-1/2', '3', '6', 'full', 'nts']);
    // Not read yet, none offered, or a value the registry does not know: every scale (the row's default).
    const all = ['3/4', '1', '1-1/2', '3', '6', 'full', 'nts'];
    expect(offeredScales({})).toEqual(all);
    expect(offeredScales({ detail_scales: [] })).toEqual(all);
    expect(offeredScales({ detail_scales: ['2'] })).toEqual(all);
  });

  it('Blank and Parts starts each create a detail with that start, title and scale', () => {
    for (const start of NEW_DETAIL_STARTS) {
      const change = createDetail({
        id: D,
        number: 4,
        title: 'Floating shelf at range wall',
        scale: '1-1/2',
        start,
        layerId: L,
        layerName: 'Layer 1',
      });
      expect(change?.id).toBe(D);
      expect(change?.value?.type).toBe('detail');
      expect(change?.value?.data).toMatchObject({
        number: 4,
        title: 'Floating shelf at range wall',
        scale: '1-1/2',
        start,
        parts: [],
      });
    }
  });
});
