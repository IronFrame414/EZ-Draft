// EZD-1209 (S18b Layout, Controls "Cross-section drawing", "Option row", "Mini plan", "Render note", "Choose
// <profile>"; board S18bClientEdge; vault/build/assumptions/EZD-1209.md Settled rows "Edge price total and LF numbers",
// "Cross-section, material line and mini plan", "Render note"). The server render of the countertop edge step. Expected
// text: the board ("Choose your countertop edge", "Quartz · … · 3 cm thick", "3 cm", "1 1/2"", "Half bullnose",
// "Rounded top, flat underside", "Included", "+$[ ] total", "Applies to the blue edges: about 36 linear ft.", the
// render note, "Choose Half bullnose"). The top is client-edge-top.test.ts's 154" × 25 1/2" top (205" exposed = about
// 17 LF; $25/LF → +$427.08 total, $40/LF → 205 × 40 / 12 = $683.33).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ChoiceStep } from './ChoiceStep';
import type { ClientEdgeTop, ClientOffer, ClientPageView } from './client-page-model';

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="${d}"/></svg>`;
const TOP: ClientEdgeTop = {
  materialName: 'Quartz',
  thicknessCm: '3',
  overhang: '1 1/2',
  exposedLf: 17,
  plan: {
    width: 64,
    height: 16,
    outline: 'M3 12.6 L61 12.6 L61 3 L3 3 Z',
    exposed: 'M61 12.6 L61 3 M61 3 L3 3 M3 3 L3 12.6',
  },
};
const EDGE: ClientOffer = {
  offerId: '11111111-1111-4111-8111-111111111111',
  kind: 'edge_profile',
  label: 'Countertop edge · A',
  choices: [
    { key: 'eased', label: 'Eased', priceDeltaTotal: 0, sectionSvg: svg('M0 10 H60 V30 H0 Z') },
    { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 427.08, sectionSvg: svg('M0 10 H50 Z') },
    { key: 'ogee', label: 'Ogee', priceDeltaTotal: 683.33, sectionSvg: svg('M0 10 H55 Z') },
  ],
  top: TOP,
};

const PAGE: ClientPageView = {
  company: 'Worth Properties',
  contact: { phone: '', email: '' },
  project: { name: 'Hendricks kitchen', type: 'kitchen' },
  version: { kind: 'version', no: 3, sentAt: '2026-09-26T16:00:00Z' },
  expiresAt: '2026-10-26T16:00:00Z',
  reminderLeadDays: 7,
  sharesSheets: false,
  offers: [EDGE],
  selections: {},
  selectionsLocked: false,
};

const step = (offer: ClientOffer, chosenKey: string | null) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <ChoiceStep
        token="t"
        page={PAGE}
        offer={offer}
        index={1}
        count={4}
        chosenKey={chosenKey}
        locked={false}
        onBack={() => {}}
        onChosen={() => {}}
      />
    </MessagesProvider>,
  );

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ');
const testid = (html: string, id: string) => {
  const m = html.match(new RegExp(`<([a-z]+)[^>]*data-testid="${id}"[^>]*>([\\s\\S]*?)</\\1>`));
  return m ? text(m[2]!).trim() : null;
};

describe('EZD-1209 countertop edge step', () => {
  it('title, material line, and the cross-section of the saved choice with its dims, name and description', () => {
    const html = step(EDGE, 'half_bullnose');
    expect(html).toMatch(/<h1[^>]*>Choose your countertop edge<\/h1>/);
    expect(testid(html, 'edge-material')).toBe('Quartz · 3 cm thick');
    expect(html).toMatch(/data-testid="edge-section" data-key="half_bullnose"/);
    expect(testid(html, 'edge-dim-thickness')).toBe('3 cm');
    expect(testid(html, 'edge-dim-overhang')).toBe('1 1/2"');
    expect(testid(html, 'edge-section-name')).toBe('Half bullnose');
    expect(text(html)).toContain('Rounded top, flat underside');
    expect(html).toMatch(/<button[^>]*>Chosen<\/button>/);
  });

  it('each option shows its section drawing and the price as a total; Eased is "Included"', () => {
    const html = step(EDGE, null);
    const t = text(html);
    expect(t).toMatch(/Eased\s+Included/);
    expect(t).toMatch(/Half bullnose\s+\+\$427\.08 total/);
    expect(t).toMatch(/Ogee\s+\+\$683\.33 total/);
    // Three option thumbnails plus the large section: each a data URL image, never inline markup.
    const drawings = [...html.matchAll(/<img[^>]*data-testid="edge-section-drawing"[^>]*>/g)].map((m) => m[0]);
    expect(drawings).toHaveLength(4);
    for (const d of drawings) expect(d).toMatch(/src="data:image\/svg\+xml;utf8,%3Csvg/);
    expect(html).not.toMatch(/<svg[^>]*viewBox="0 0 60 40"/);
  });

  it('with nothing picked the card shows the first offered profile and Choose is disabled', () => {
    const html = step(EDGE, null);
    expect(html).toMatch(/data-testid="edge-section" data-key="eased"/);
    expect(text(html)).toContain('Square edge with softened corners');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Choose<\/button>/);
  });

  it('the mini plan draws the exposed edges in blue with "about 17 linear ft", then the render note', () => {
    const html = step(EDGE, null);
    expect(testid(html, 'edge-applies')).toBe('Applies to the blue edges: about 17 linear ft.');
    expect(html).toContain('viewBox="0 0 64 16"');
    expect(html).toContain('d="M3 12.6 L61 12.6 L61 3 L3 3 Z"');
    expect(html).toMatch(/d="M61 12.6 L61 3 M61 3 L3 3 M3 3 L3 12.6"[^>]*data-testid="edge-plan-exposed"/);
    expect(testid(html, 'edge-render-note')).toBe(
      'Your renderings show a square edge. The edge you pick is listed beside each rendering. Choosing is not approval; you sign on the last step.',
    );
    const t = text(html);
    expect(t.indexOf('Ogee')).toBeLessThan(t.indexOf('Applies to the blue edges'));
  });

  it('a top with no material reads "3 cm thick"', () => {
    const html = step({ ...EDGE, top: { ...TOP, materialName: null } }, null);
    expect(testid(html, 'edge-material')).toBe('3 cm thick');
  });

  it('an edge offer whose top the send does not carry shows the options alone', () => {
    const bare: ClientOffer = { ...EDGE, top: undefined };
    const html = step(bare, null);
    expect(html).toMatch(/<h1[^>]*>Choose your countertop edge<\/h1>/);
    expect(html).not.toContain('data-testid="edge-section"');
    expect(html).not.toContain('data-testid="edge-plan"');
    expect(html.match(/type="radio"/g)?.length).toBe(3);
  });
});
