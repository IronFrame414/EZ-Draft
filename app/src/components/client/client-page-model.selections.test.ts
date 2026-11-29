// EZD-1208 (S18 Selections rows, Validation "No prices except the edge profile price difference shown as a total";
// S18b Decision 2, Decision 3, Back arrow; vault/build/assumptions/EZD-1208.md Settled rows "Which offers a send
// carries", "Selections card and steps"). The pure helpers behind the Selections card and the steps.
import { describe, expect, it } from 'vitest';
import { createT } from '../../lib/messages';
import { catalogFor, type MessageKey } from '../../server/messages/catalog';
import type { Message } from '../../lib/messages';
import {
  chosenChoice,
  nextStep,
  priceDeltaLabel,
  toClientOffers,
  toClientSelections,
  type ClientOffer,
} from './client-page-model';

const t = createT('en', catalogFor('client', 'en') as Readonly<Record<MessageKey, Message>>);
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

describe('EZD-1208 offers on the client page', () => {
  it('keeps the send order and only the listed fields; no cost or sell field reaches the page', () => {
    const offers = toClientOffers([
      {
        offerId: A,
        kind: 'edge_profile',
        label: 'Countertop edge',
        choices: [
          { key: 'eased', label: 'Eased', priceDeltaTotal: 0, sectionSvg: '<svg/>', ratePerLf: 12 },
          { key: 'ogee', label: 'Ogee', priceDeltaTotal: 660, unitCost: 5 },
        ],
      },
      {
        offerId: B,
        kind: 'finish',
        label: 'Cabinet',
        choices: [
          { key: 'w', label: 'Shaker White', brand: 'Acme', finish: 'White', priceDeltaTotal: 99, sellPrice: 10 },
        ],
      },
    ]);
    expect(offers).toEqual([
      {
        offerId: A,
        kind: 'edge_profile',
        label: 'Countertop edge',
        choices: [
          { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
          { key: 'ogee', label: 'Ogee', priceDeltaTotal: 660 },
        ],
      },
      {
        offerId: B,
        kind: 'finish',
        label: 'Cabinet',
        choices: [{ key: 'w', label: 'Shaker White', brand: 'Acme', finish: 'White' }],
      },
    ]);
  });

  it('option groups are the S18 option cards, not Selections rows; malformed offers are dropped', () => {
    expect(
      toClientOffers([
        { offerId: A, kind: 'option_group', label: 'Ceiling beams', choices: [{ key: 'a', label: 'Ridge only' }] },
        { offerId: 'nope', kind: 'finish', label: 'Tile', choices: [{ key: 'a', label: 'A' }] },
        { offerId: B, kind: 'finish', label: 'Tile', choices: [] },
        { offerId: C, kind: 'finish', label: '', choices: [{ key: 'a', label: 'A' }] },
      ]),
    ).toEqual([]);
    expect(toClientOffers(null)).toEqual([]);
    expect(toClientSelections({ [A]: 'eased', [B]: 3 })).toEqual({ [A]: 'eased' });
  });
});

const offer = (id: string, kind: ClientOffer['kind'], n: number): ClientOffer => ({
  offerId: id,
  kind,
  label: id,
  choices: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: `Item ${i}` })),
});

describe('EZD-1208 rows and steps', () => {
  it('a row shows the chosen item, none when open or when the key is not one of the offer', () => {
    const o = offer(A, 'finish', 2);
    expect(chosenChoice(o, { [A]: 'k1' })?.label).toBe('Item 1');
    expect(chosenChoice(o, {})).toBeNull();
    expect(chosenChoice(o, { [A]: 'gone' })).toBeNull();
  });

  it('a one-item finish offer shows that item as chosen; a one-item edge offer does not', () => {
    expect(chosenChoice(offer(A, 'finish', 1), {})?.label).toBe('Item 0');
    expect(chosenChoice(offer(A, 'edge_profile', 1), {})).toBeNull();
  });

  it('Choose goes to the next step, passing over a one-item finish offer, then back to the page after the last', () => {
    const offers = [offer(A, 'edge_profile', 3), offer(B, 'finish', 1), offer(C, 'finish', 2)];
    expect(nextStep(0, offers)).toBe(2);
    expect(nextStep(2, offers)).toBeNull();
    expect(nextStep(0, [offers[0]])).toBeNull();
  });

  it('an edge price difference is a total: "Included" at 0, else "+$412.50 total" and "+$1,320 total"', () => {
    const show = (n: number) => {
      const l = priceDeltaLabel(n);
      return l.key === 'client.included' ? t(l.key) : t(l.key, l.params);
    };
    expect(show(0)).toBe('Included');
    expect(show(412.5)).toBe('+$412.50 total');
    expect(show(1320)).toBe('+$1,320 total');
  });
});
