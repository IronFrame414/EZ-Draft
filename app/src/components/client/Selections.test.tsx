// EZD-1208 (AC-EZD-1208-1; S18 Selections rows; S18b Layout, Controls, States; boards S18Client, S18bClientEdge;
// vault/build/assumptions/EZD-1208.md Settled rows "Selections card and steps", "Generic choice page", "S18b header").
// The server render of the Selections card and of a choice step. Expected text: the boards ("Selections", "Not all
// shown in render", "Half bullnose", "Your kitchen selections", "Worth Properties · Hendricks kitchen · Version 3",
// "2 of 4"-style "n of m", "Choose your countertop edge", "Included", "Choose Half bullnose") and the Settled rows.
// Tapping, choosing and coming back: app/e2e/client-page.spec.ts.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ChoiceStep } from './ChoiceStep';
import { SelectionsCard } from './SelectionsCard';
import type { ClientOffer, ClientPageView } from './client-page-model';

const EDGE: ClientOffer = {
  offerId: '11111111-1111-4111-8111-111111111111',
  kind: 'edge_profile',
  label: 'Countertop edge',
  choices: [
    { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
    { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 412.5 },
  ],
};
const CABINET: ClientOffer = {
  offerId: '22222222-2222-4222-8222-222222222222',
  kind: 'finish',
  label: 'Cabinet',
  choices: [
    { key: 'shaker_midnight', label: 'Shaker Midnight', brand: 'Acme', finish: 'Midnight' },
    { key: 'shaker_white', label: 'Shaker White', brand: 'Acme', finish: 'White' },
  ],
};
const HARDWARE: ClientOffer = {
  offerId: '33333333-3333-4333-8333-333333333333',
  kind: 'finish',
  label: 'Hardware',
  choices: [{ key: 'pull', label: '[Brand] 5" pull · satin brass' }],
};

const PAGE: ClientPageView = {
  company: 'Worth Properties',
  contact: { phone: '', email: '' },
  project: { name: 'Hendricks kitchen', type: 'kitchen' },
  version: { kind: 'version', no: 3, sentAt: '2026-09-26T16:00:00Z' },
  expiresAt: '2026-10-26T16:00:00Z',
  reminderLeadDays: 7,
  sharesSheets: false,
  offers: [EDGE, CABINET, HARDWARE],
  selections: {},
  selectionsLocked: false,
};

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      {node}
    </MessagesProvider>,
  );

const card = (selections: Record<string, string>) =>
  wrap(<SelectionsCard offers={PAGE.offers} selections={selections} onOpen={() => {}} />);

const step = (offer: ClientOffer, index: number, chosenKey: string | null, page: Partial<ClientPageView> = {}) =>
  wrap(
    <ChoiceStep
      token="t"
      page={{ ...PAGE, ...page }}
      offer={offer}
      index={index}
      count={3}
      chosenKey={chosenKey}
      locked={page.selectionsLocked ?? false}
      onBack={() => {}}
      onChosen={() => {}}
    />,
  );

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('EZD-1208 Selections card', () => {
  it('shows "Selections", the note "Not all shown in render" and one row per offer in the send order', () => {
    const t = text(card({}));
    expect(t).toContain('Selections');
    expect(t).toContain('Not all shown in render');
    expect(t.indexOf('Countertop edge')).toBeLessThan(t.indexOf('Cabinet'));
    expect(t.indexOf('Cabinet')).toBeLessThan(t.indexOf('Hardware'));
  });

  it('AC-EZD-1208-1 a chosen row shows the choice; open rows show "Choose"', () => {
    const html = card({ [EDGE.offerId]: 'half_bullnose' });
    expect(text(html)).toMatch(/Countertop edge\s+Half bullnose/);
    expect(text(html)).toMatch(/Cabinet\s+Choose/);
  });

  it('a one-item finish offer shows its item as chosen, with no Choose and no step to open', () => {
    const html = card({});
    expect(text(html)).toContain('Hardware [Brand] 5" pull · satin brass');
    const hardwareRow = html.slice(html.indexOf(`data-offer-id="${HARDWARE.offerId}"`));
    expect(hardwareRow.slice(0, hardwareRow.indexOf('</li>'))).not.toContain('<button');
    expect(html.match(/<button/g)?.length).toBe(2);
  });

  it('a send with no offers shows no Selections card', () => {
    expect(wrap(<SelectionsCard offers={[]} selections={{}} onOpen={() => {}} />)).not.toContain('Selections');
  });
});

describe('EZD-1208 choice step', () => {
  it('has the S18b header: back arrow, "Your kitchen selections", company · project · version, "n of m"', () => {
    const html = step(EDGE, 0, null);
    expect(html).toContain('aria-label="Back"');
    const t = text(html);
    expect(t).toContain('Your kitchen selections');
    expect(t).toContain('Worth Properties · Hendricks kitchen · Version 3');
    expect(t).toContain('1 of 3');
  });

  it('a bath project reads "Your bath selections"; a whole home interior "Your selections"; after Rev 0 "Rev N"', () => {
    expect(text(step(CABINET, 1, null, { project: { name: 'Lee bath', type: 'bath' } }))).toContain(
      'Your bath selections',
    );
    const t = text(
      step(CABINET, 1, null, {
        project: { name: 'Lee house', type: 'whole_home_interior' },
        version: { kind: 'rev', no: 1, sentAt: '2026-09-26T16:00:00Z' },
      }),
    );
    expect(t).toContain('Your selections');
    expect(t).not.toContain('Your whole');
    expect(t).toContain('Worth Properties · Lee house · Rev 1');
  });

  it('the edge step: "Choose your countertop edge", radio rows with "Included" and the total, Choose disabled', () => {
    const html = step(EDGE, 0, null);
    const t = text(html);
    expect(t).toContain('Choose your countertop edge');
    expect(html.match(/type="radio"/g)?.length).toBe(2);
    expect(t).toMatch(/Eased\s+Included/);
    expect(t).toMatch(/Half bullnose\s+\+\$412\.50 total/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Choose<\/button>/);
  });

  it('a finish step: "Choose your cabinet", name and "brand · finish", no price', () => {
    const t = text(step(CABINET, 1, null));
    expect(t).toContain('Choose your cabinet');
    expect(t).toMatch(/Shaker Midnight\s+Acme · Midnight/);
    expect(t).not.toMatch(/\$|Included|total/);
  });

  it('with the saved choice picked, the row is checked and the button reads "Chosen"', () => {
    const html = step(CABINET, 1, 'shaker_white');
    expect(html).toMatch(/<input(?=[^>]*value="shaker_white")(?=[^>]*checked="")[^>]*>/);
    expect(html).toMatch(/<button[^>]*>Chosen<\/button>/);
  });

  it('after approval the step is read-only: radios disabled, no Choose', () => {
    const html = step(CABINET, 1, 'shaker_white', { selectionsLocked: true });
    expect(html).toMatch(/<input(?=[^>]*value="shaker_white")(?=[^>]*checked="")(?=[^>]*disabled="")[^>]*>/);
    expect(html).not.toContain('>Chosen<');
    expect(text(html)).toContain('This design is approved. Choices can no longer change.');
  });
});

// EZD-1709c (S18b States "chosen (check on the chosen row, button reads 'Chosen')"; Q-0790): the saved choice's row
// carries the check, the other rows none. Offline (Choose off, the connect line) is in
// app/e2e/screen-states-phone-client/client.ts.
describe('EZD-1709c chosen check', () => {
  it('only the saved choice row carries the check', () => {
    const html = step(CABINET, 1, 'shaker_white');
    expect(html.match(/data-testid="client-chosen-check"/g)).toHaveLength(1);
    const rows = html.split('<label').slice(1);
    const white = rows.find((r) => r.includes('value="shaker_white"')) ?? '';
    const midnight = rows.find((r) => r.includes('value="shaker_midnight"')) ?? '';
    expect(white).toContain('data-testid="client-chosen-check"');
    expect(midnight).not.toContain('client-chosen-check');
  });

  it('a step with nothing saved shows no check', () => {
    expect(step(CABINET, 1, null)).not.toContain('client-chosen-check');
  });
});
