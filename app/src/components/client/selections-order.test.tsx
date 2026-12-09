// EZD-1215 (AC-EZD-1215-1; vault/build/assumptions/EZD-1215.md Settled "Test for AC-EZD-1215-1": "the Selections card
// shows the three rows in that order"; S18b Step indicator "Order set by the contractor"). The three groups a composer
// send freezes (sent_package.shared.offers, in the contractor's order: Hardware, Countertop edge, Cabinet doors), read
// as the page reads them (toClientOffers) and drawn by the Selections card: three rows, in that order. The database
// half (the client data route returns exactly those offers in that order) is server/sends/composer.db.test.ts.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SelectionsCard } from './SelectionsCard';
import { toClientOffers, toClientSheetNumbers } from './client-page-model';

const PULLS = '33333333-3333-4333-8333-333333333333';
const EDGE = '11111111-1111-4111-8111-111111111111';
const DOORS = '22222222-2222-4222-8222-222222222222';

// As server/sends/composer.ts freezes them.
const FROZEN = [
  {
    offerId: PULLS,
    kind: 'finish',
    label: 'Hardware',
    choices: [
      { key: 'a1', label: 'Bar pull', catalogItemId: 'a1', brand: 'Top Knobs', finish: 'Brass' },
      { key: 'a2', label: 'Cup pull', catalogItemId: 'a2', finish: 'Black' },
    ],
  },
  {
    offerId: EDGE,
    kind: 'edge_profile',
    label: 'Countertop edge',
    pieceId: '44444444-4444-4444-8444-444444444444',
    choices: [
      { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
      { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 427.08 },
    ],
  },
  {
    offerId: DOORS,
    kind: 'finish',
    label: 'Cabinet doors',
    choices: [
      { key: 'b1', label: 'Shaker door', catalogItemId: 'b1' },
      { key: 'b2', label: 'Slab door', catalogItemId: 'b2' },
    ],
  },
];

describe('EZD-1215 the Selections card keeps the send’s order', () => {
  it('AC-EZD-1215-1 three groups show as three rows, in the order sent', () => {
    const offers = toClientOffers(FROZEN);
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
        <SelectionsCard offers={offers} selections={{}} onOpen={() => {}} />
      </MessagesProvider>,
    );
    const ids = [...html.matchAll(/data-offer-id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual([PULLS, EDGE, DOORS]);
    const labels = [...html.matchAll(/<span class="[^"]*rowLabel[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(['Hardware', 'Countertop edge', 'Cabinet doors']);
  });

  it('the ticked sheet numbers pass as sent; a send without the list has none', () => {
    expect(toClientSheetNumbers(['A1.0', 'A3.0'])).toEqual(['A1.0', 'A3.0']);
    expect(toClientSheetNumbers(undefined)).toBeNull();
    expect(toClientSheetNumbers(['A1.0', 7, ''])).toEqual(['A1.0']);
  });
});
