// EZD-1202 (S18 Layout, States; AC-EZD-1202-1; vault/build/assumptions/EZD-1202.md Settled rows): the client link
// page, /c/<token>, in the client entry (no editor or 3D code; 11 Budgets 200 KB). Signed out: the link is the only
// key. The server reads the page's fixed field list (server/sends/client-page.ts, no cost data) and records
// share_link.viewed for the open. A failed read shows "Couldn't load this page." with Try again, never a blank
// screen (Q-0214). English only (architecture Messages and language).
// EZD-919 (vault/build/assumptions/EZD-919.md Settled "Copy link"): a supplier link (Keep plan, flag to supplier) opens
// the read-only supplier note instead, read first by its own definer function; any other token goes on as before.
// EZD-1213 (vault/build/assumptions/EZD-1213.md Settled "What the link is"): a token that is no send's link is tried as
// a render-only link (Send image, Copy link): a live one answers its labelled image (GET /api/c/<token>, the same
// no-store, no-referrer headers); an expired or revoked one, or one whose render is no longer client-ready, shows the
// expired page.
// EZD-2101: the page open itself takes a slot of the client links' per-address count (client-link-throttle.ts).
// EZD-2108 (audit 2026-12-11 X15; Q-0814): the page sends only the messages it shows (signed-out-messages.ts).
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { MessagesProvider } from '../../../../lib/messages';
import { signedOutMessages } from '../../../../server/messages/signed-out-messages';
import { StateHost } from '../../../../components/states/StateHost';
import { ClientPage } from '../../../../components/client/ClientPage';
import type { ClientPageResult } from '../../../../components/client/client-page-model';
import { clientLinkAllows } from '../../../../server/errors/client-link-throttle';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { loadClientPage } from '../../../../server/sends/client-page';
import { resolveRenderLink } from '../../../../server/sends/resolve';
import { loadSupplierNote, type SupplierNoteView } from '../../../../server/sends/supplier-note';
import { SupplierNote } from '../../../../components/client/SupplierNote';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // EZD-2101: the page open takes one slot of the client links' per-address count before any read of the link. Past
  // the limit, or when the count cannot be taken (fail closed), nothing is read and the page shows its failed-load
  // state with Try again (whose call answers 429 until a slot frees).
  let allowed = false;
  try {
    allowed = await clientLinkAllows(await headers());
  } catch (e) {
    await reportRouteFailure(e, '/c/[token]');
  }
  if (!allowed) return <ClientShell token={token} initial={null} />;
  let supplierNote: SupplierNoteView | null = null;
  try {
    supplierNote = await loadSupplierNote(token);
  } catch (e) {
    await reportRouteFailure(e, '/c/[token]');
  }
  if (supplierNote !== null) {
    return (
      <MessagesProvider language="en" messages={signedOutMessages('client', 'en')}>
        <SupplierNote note={supplierNote} />
      </MessagesProvider>
    );
  }
  let initial: ClientPageResult | null;
  try {
    initial = await loadClientPage(token, { view: true });
  } catch (e) {
    await reportRouteFailure(e, '/c/[token]');
    initial = null;
  }
  let renderLive = false;
  if (initial?.status === 'not_found') {
    try {
      const render = await resolveRenderLink(token);
      if (render.status === 'expired') initial = { status: 'expired', company: render.company };
      // Q-0795: a locked company's link shows "This link isn't available".
      if (render.status === 'unavailable') initial = { status: 'unavailable' };
      renderLive = render.status === 'live';
    } catch (e) {
      await reportRouteFailure(e, '/c/[token]');
      initial = null;
    }
  }
  if (renderLive) redirect(`/api/c/${encodeURIComponent(token)}`);
  return <ClientShell token={token} initial={initial} />;
}

function ClientShell({ token, initial }: { token: string; initial: ClientPageResult | null }) {
  return (
    <MessagesProvider language="en" messages={signedOutMessages('client', 'en')}>
      <StateHost>
        <ClientPage token={token} initial={initial} />
      </StateHost>
    </MessagesProvider>
  );
}
