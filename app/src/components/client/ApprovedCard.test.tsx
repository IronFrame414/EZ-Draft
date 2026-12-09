// EZD-1211 (S18 States "Approved: read-only; shows signer, date, approved options and still-open items";
// vault/build/assumptions/EZD-1211.md Settled "Approved state and confirmation", wording rows). The server render of
// the Approved card. The date is the approval's own in the time zone the client approved in: 2026-10-12T03:30Z is
// Oct 11, 2026 in America/Chicago.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ApprovedCard } from './ApprovedCard';
import type { ClientApproval } from './client-page-model';

const APPROVAL: ClientApproval = {
  printedName: 'Jo Hendricks',
  approvedAt: '2026-10-12T03:30:00+00:00',
  timeZone: 'America/Chicago',
  items: [
    { label: 'Cabinet', choice: 'Shaker White' },
    { label: 'Hardware', choice: null },
    { label: 'Grout', choice: null },
  ],
};

const render = (approval: ClientApproval, confirmation = false) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <ApprovedCard approval={approval} confirmation={confirmation} />
    </MessagesProvider>,
  );

describe('EZD-1211 the Approved card', () => {
  it('shows the signer, the date, the approved items and the still-open items', () => {
    const html = render(APPROVAL);
    expect(html).toContain('>Approved<');
    expect(html).toContain('Signed by Jo Hendricks · Oct 11, 2026');
    expect(html).toMatch(/Cabinet<\/span><span[^>]*>Shaker White</);
    expect(html).toContain('Still open: Hardware, Grout');
    expect(html).not.toContain('Thank you');
    // Download selections PDF is EZD-1212.
    expect(html).not.toContain('Download selections PDF');
  });

  it('the confirmation right after Approve adds the thank-you line', () => {
    expect(render(APPROVAL, true)).toContain('Thank you. Your approval is recorded.');
  });

  it('with nothing open or nothing chosen, that part is left out', () => {
    const all = render({ ...APPROVAL, items: [{ label: 'Cabinet', choice: 'Shaker White' }] });
    expect(all).not.toContain('Still open');
    const none = render({ ...APPROVAL, items: [] });
    expect(none).not.toContain('client-approved-item');
    expect(none).toContain('Signed by Jo Hendricks');
  });
});
