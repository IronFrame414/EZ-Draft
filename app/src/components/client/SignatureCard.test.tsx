// EZD-1210 (AC-EZD-1210-1 "A wrong email keeps the pad locked"; S18 Signature card; States "Not verified: signature
// pad locked"; board S18Client; vault/build/assumptions/EZD-1210.md Settled rows). The server render of the card in
// each verify state and the read of POST /api/c/<token>/verify-email. Expected text: S18 ("That email doesn't match
// our records. Contact [Company].", "Still open: Hardware", "You can approve now and choose these later."), the board
// ("Sign to approve", "Printed name", "Signature", "Clear", "Verified: j••••@…") and the approved wording rows of
// assumptions EZD-1202 ("Your email", "Verify", "Too many tries. Try again in an hour.", "Your full name"). Typing,
// verifying and drawing in a real browser: app/e2e/client-signature.spec.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SignatureCard, postVerify, type SignatureState, type Verify } from './SignatureCard';
import type { ClientOffer, ClientPageView } from './client-page-model';

const CABINET: ClientOffer = {
  offerId: '22222222-2222-4222-8222-222222222222',
  kind: 'finish',
  label: 'Cabinet',
  choices: [
    { key: 'shaker_midnight', label: 'Shaker Midnight' },
    { key: 'shaker_white', label: 'Shaker White' },
  ],
};
const HARDWARE: ClientOffer = {
  offerId: '33333333-3333-4333-8333-333333333333',
  kind: 'finish',
  label: 'Hardware',
  choices: [
    { key: 'pull', label: '5" pull' },
    { key: 'knob', label: 'Knob' },
  ],
};

const PAGE: Pick<ClientPageView, 'company' | 'version' | 'offers'> = {
  company: 'Worth Properties',
  version: { kind: 'version', no: 3, sentAt: '2026-09-26T16:00:00Z' },
  offers: [CABINET, HARDWARE],
};

const state = (verify: Verify, more: Partial<SignatureState> = {}): SignatureState => ({
  email: 'jo@exampel.com',
  setEmail: () => {},
  verify,
  setVerify: () => {},
  printedName: '',
  setPrintedName: () => {},
  strokes: [],
  setStrokes: () => {},
  ...more,
});

const render = (s: SignatureState, selections: Record<string, string> = {}) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <SignatureCard token="t" page={PAGE} selections={selections} state={s} />
    </MessagesProvider>,
  );

describe('EZD-1210 Signature card', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('before verifying: the email box and Verify show and the pad is locked', () => {
    const html = render(state({ kind: 'idle' }));
    expect(html).toContain('Sign to approve');
    expect(html).toContain('Your email');
    expect(html).toContain('>Verify</button>');
    expect(html).toContain('Printed name');
    expect(html).toContain('placeholder="Your full name"');
    expect(html).toContain('Signature');
    expect(html).toContain('data-locked="true"');
    expect(html).not.toContain('Verified:');
  });

  it('AC-EZD-1210-1 @smoke a wrong email shows the spec text and keeps the pad locked', () => {
    const html = render(state({ kind: 'error', key: 'error.client_email_mismatch' }));
    expect(html).toContain('That email doesn&#x27;t match our records. Contact Worth Properties.');
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-locked="true"');
    expect(html).not.toContain('Verified:');
    // Clear does nothing while the pad is locked.
    expect(html).toMatch(/<button type="button"[^>]*disabled=""[^>]*>Clear<\/button>/);
  });

  it('past five wrong tries the lockout text shows and the pad stays locked', () => {
    const html = render(state({ kind: 'error', key: 'error.client_verify_throttled' }));
    expect(html).toContain('Too many tries. Try again in an hour.');
    expect(html).toContain('data-locked="true"');
  });

  it('after a match the card shows "Verified: j••••@example.com" and the pad unlocks', () => {
    const html = render(state({ kind: 'verified', maskedEmail: 'j••••@example.com', name: 'Jo Hendricks' }));
    expect(html).toContain('Verified: j••••@example.com');
    expect(html).toContain('data-locked="false"');
    expect(html).not.toContain('Your email');
  });

  it('the open-items note lists the offers with no choice', () => {
    const html = render(state({ kind: 'idle' }), { [CABINET.offerId]: 'shaker_white' });
    expect(html).toContain('Still open: Hardware');
    expect(html).toContain('You can approve now and choose these later.');
    const none = render(state({ kind: 'idle' }), { [CABINET.offerId]: 'shaker_white', [HARDWARE.offerId]: 'knob' });
    expect(none).not.toContain('Still open');
  });

  it('posts the typed email to /api/c/<token>/verify-email and reads each answer', async () => {
    const ok = vi.fn(async () =>
      Response.json({ verified: { maskedEmail: 'j••••@example.com', name: 'Jo Hendricks' } }),
    );
    vi.stubGlobal('fetch', ok);
    expect(await postVerify('tok', ' Jo@Example.com ')).toEqual({
      kind: 'verified',
      maskedEmail: 'j••••@example.com',
      name: 'Jo Hendricks',
    });
    expect(ok).toHaveBeenCalledWith('/api/c/tok/verify-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ' Jo@Example.com ' }),
      cache: 'no-store',
      credentials: 'omit',
    });
    const answer = (status: number, code: string) =>
      vi.fn(async () => Response.json({ error: { code } }, { status }));
    vi.stubGlobal('fetch', answer(403, 'client_email_mismatch'));
    expect(await postVerify('tok', 'jo@exampel.com')).toEqual({ kind: 'error', key: 'error.client_email_mismatch' });
    vi.stubGlobal('fetch', answer(429, 'client_verify_throttled'));
    expect(await postVerify('tok', 'x@y.z')).toEqual({ kind: 'error', key: 'error.client_verify_throttled' });
    vi.stubGlobal('fetch', answer(500, 'db_unavailable'));
    expect(await postVerify('tok', 'x@y.z')).toEqual({ kind: 'error', key: 'client.verify_failed' });
  });
});

// EZD-734 (Q-0782 "1 signature"; vault/build/assumptions/EZD-734.md Settled "One signature or two": the line
// "Includes the tile layout (sheet A7.0)." on the signature card when the send shares the tile layout sheet).
describe('EZD-734 the signature card names the tile layout it signs off', () => {
  const renderPage = (sheets: string[] | undefined) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
        <SignatureCard token="t" page={{ ...PAGE, sheets }} selections={{}} state={state({ kind: 'idle' })} />
      </MessagesProvider>,
    );

  it('shows the line when the shared sheets include A7.0', () => {
    const h = renderPage(['A0.0', 'A1.0', 'A7.0']);
    expect(h).toContain('data-testid="client-signature-tile"');
    expect(h).toContain('Includes the tile layout (sheet A7.0).');
  });

  it('has no line when the send shares no tile sheet, or no sheet list', () => {
    for (const sheets of [['A0.0', 'A4.0'], [], undefined]) {
      expect(renderPage(sheets)).not.toContain('client-signature-tile');
    }
  });
});
