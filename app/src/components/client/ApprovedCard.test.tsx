// EZD-1211 (S18 States "Approved: read-only; shows signer, date, approved options and still-open items";
// vault/build/assumptions/EZD-1211.md Settled "Approved state and confirmation", wording rows). The server render of
// the Approved card. The date is the approval's own in the time zone the client approved in: 2026-10-12T03:30Z is
// Oct 11, 2026 in America/Chicago.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ApprovedCard, openSelectionsPdf } from './ApprovedCard';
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

// EZD-1212 (S18 States "Approved: selections PDF available"; assumptions EZD-1202 wording row "Download selections
// PDF" (spec text); assumptions EZD-1212 Open wording rows): the card's Download selections PDF and its read of
// GET /api/c/<token>/selections-pdf.
describe('EZD-1212 Download selections PDF', () => {
  const withToken = (token?: string) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
        <ApprovedCard approval={APPROVAL} token={token} />
      </MessagesProvider>,
    );

  it('an approved card with the link shows the button; the client messages hold its words', () => {
    expect(withToken('tok_abc')).toContain('Download selections PDF');
    expect(withToken('tok_abc')).toContain('data-testid="client-selections-pdf"');
    const messages = catalogFor('client', 'en') as Record<string, string>;
    expect(messages['client.pdf_preparing']).toBe('Your PDF is being made. Try again in a minute.');
    expect(messages['client.pdf_failed']).toBe("Couldn't download the PDF. Try again.");
  });

  it('opens the signed link when ready, and says preparing or failed otherwise', async () => {
    const open = vi.fn();
    const answer = (status: number, body: unknown) =>
      vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

    const ready = answer(200, { status: 'ready', url: 'https://storage.test/s.pdf?token=x' });
    expect(await openSelectionsPdf('a/b', { fetch: ready, open })).toBe('opened');
    expect(vi.mocked(ready).mock.calls[0]![0]).toBe('/api/c/a%2Fb/selections-pdf');
    expect(open).toHaveBeenCalledWith('https://storage.test/s.pdf?token=x');

    open.mockClear();
    expect(await openSelectionsPdf('t', { fetch: answer(200, { status: 'preparing' }), open })).toBe('preparing');
    expect(await openSelectionsPdf('t', { fetch: answer(404, { error: { code: 'share_link_not_found' } }), open })).toBe(
      'failed',
    );
    expect(await openSelectionsPdf('t', { fetch: answer(200, { status: 'ready' }), open })).toBe('failed');
    const down = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await openSelectionsPdf('t', { fetch: down, open })).toBe('failed');
    expect(open).not.toHaveBeenCalled();
  });
});
