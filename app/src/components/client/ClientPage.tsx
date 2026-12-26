'use client';
// EZD-1202 (S18 Layout, States; board S18Client; AC-EZD-1202-1; vault/build/assumptions/EZD-1202.md Settled rows
// "Version label", "Header and tabs", "Parts of the Design tab built later", "Expiring banner day count", "Offline"):
// the client page shell. Header: company name in capitals, project name, "Design approval", the sent version label,
// the menu (Help: Contact {Company}). Tabs: Design, and Plans when the send shares a sheet set (EZD-2032). Banners: link
// expiring, offline "Connect to approve". The Design tab's cards are later tickets and stay hidden until they ship.
// States: expired, not found, unavailable, failed load with Try again, Loading… while it reloads. Dates and the day
// count use the viewer's device clock and time zone, so they render after hydration.
// EZD-1208 (S18 Selections rows; S18b; AC-EZD-1208-1): the Design tab's Selections card; a row opens its choice step
// in place (ChoiceStep), and a saved choice shows on the card when the client comes back.
// EZD-1210 (S18 Signature card; AC-EZD-1210-1): the Signature card under the Selections card, until the send is
// approved.
// EZD-1211 (S18 Approve, States "Approved", "New version sent"; board S18Client footer; AC-EZD-1211-1): the Approve bar
// under the Design tab (enabled when the email is verified, a printed name and a signature are present and one
// selection is chosen; choosing alone is never approval), the confirmation after Approve, and the approved state:
// the Approved card in place of the Signature card, choices read-only, Approve hidden. Comment is EZD-1204 and
// Download selections PDF is EZD-1212.
// EZD-1212 (S18 States "Approved: selections PDF available"): the Approved card and the menu hold Download selections
// PDF once the send is approved.
// EZD-1203 (S18 Layout "Render card"; Render gallery swipe / dots; board S18Client): the render card at the top of the
// Design tab, above the Selections card; it reads its own renders and is absent when the send has none.
// EZD-1207 (S18 Option card, Compare): the option cards choose an option; the render card follows the choice.
// EZD-1204 (S18 Comment "Enters comment mode"; board S18Client footer "Comment" beside "Approve"): the page holds the
// client's comments (ClientCommentsProvider); the Design tab's footer has Comment, also once the send is approved, and
// it is disabled offline.
// EZD-2100 (AC-EZD-2100-1, AC-EZD-2100-3): the Plans tab and the choice step are not on the first screen, so their
// code is downloaded when they are first opened (client-parts.ts), with Loading… and Try again (LazyPart).
// EZD-3135b (2.5D build spec "Selections and materials"; AC-EZD-3135b-1): the Surfaces card under the Selections
// card: the send's surfaces by room with Approve on each (SurfaceApprovals, which reads its own list).
import { useCallback, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useMenuDismiss } from '../../a11y/use-menu-dismiss';
import { Icon } from '../icon/Icon';
import { Disclaimer } from '../disclaimer/Disclaimer';
import { InlineError } from '../states/InlineError';
import { OfflineBannerView } from '../states/OfflineBanner';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network';
import { ApprovedCard, SelectionsPdfButton } from './ApprovedCard';
import { ClientCommentsProvider, CommentButton, MarkupButton } from './ClientComments';
import { choiceStepModule, clientPlansModule } from './client-parts';
import { LazyPart } from './LazyPart';
import { OptionCards, useOptionChoices } from './OptionCards';
import { RenderGallery } from './RenderGallery';
import { SelectionsCard } from './SelectionsCard';
import { SignatureCard, signaturePng, useSignatureState } from './SignatureCard';
import { SurfaceApprovals } from './SurfaceApprovals';
import {
  canApprove,
  expiringBanner,
  longDate,
  nextStep,
  versionLabel,
  type ClientApproval,
  type ClientPageResult,
  type ClientPageView,
  toClientApproval,
} from './client-page-model';
import styles from './ClientPage.module.css';

const noSubscribe = () => () => {};
const NO_GROUPS: NonNullable<ClientPageView['optionGroups']> = [];

// The notice and banner keys (passed as props, so kept here as keys, never typed words).
const KEYS = {
  expired: 'error.share_link_expired',
  unavailable: 'error.share_link_unavailable',
  notFound: 'client.not_found',
  offline: 'client.offline',
} as const;

/** False on the server and during hydration, true after: the device clock and time zone are read only then. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; result: ClientPageResult };

async function fetchClientPage(token: string): Promise<ClientPageResult | null> {
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(`/api/c/${encodeURIComponent(token)}`, {
      cache: 'no-store',
      credentials: 'omit',
    });
    body = await res.json();
  } catch {
    return null;
  }
  const b = body as { page?: ClientPageView; company?: string; error?: { code?: string } } | null;
  if (res.status === 200 && b?.page) return { status: 'active', page: b.page };
  if (res.status === 410 && typeof b?.company === 'string')
    return { status: 'expired', company: b.company };
  if (res.status === 404 && b?.error?.code === 'share_link_unavailable')
    return { status: 'unavailable' };
  if (res.status === 404) return { status: 'not_found' };
  return null;
}

export function ClientPage({
  token,
  initial,
}: {
  token: string;
  initial: ClientPageResult | null;
}) {
  const [load, setLoad] = useState<Load>(
    initial === null ? { kind: 'failed' } : { kind: 'done', result: initial },
  );
  const retry = useCallback(() => {
    setLoad({ kind: 'loading' });
    void fetchClientPage(token).then((r) =>
      setLoad(r === null ? { kind: 'failed' } : { kind: 'done', result: r }),
    );
  }, [token]);

  if (load.kind === 'done' && load.result.status === 'active')
    return <ActivePage token={token} page={load.result.page} />;
  return (
    <div className={styles.frame} data-client-state={stateName(load)}>
      <main className={styles.main}>
        <div className={styles.notice}>
          <Notice load={load} onRetry={retry} />
        </div>
      </main>
      <footer className={styles.footer}>
        <Disclaimer placement="page" />
      </footer>
    </div>
  );
}

function stateName(load: Load): string {
  return load.kind === 'done' ? load.result.status : load.kind;
}

function Notice({ load, onRetry }: { load: Load; onRetry: () => void }) {
  const t = useT();
  if (load.kind === 'loading') {
    return (
      <p role="status" className={styles.message}>
        {t('client.loading')}
      </p>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div role="alert" className={styles.failed}>
        <p className={styles.message}>{t('client.load_failed')}</p>
        <button type="button" className={styles.button} onClick={onRetry}>
          {t('client.try_again')}
        </button>
      </div>
    );
  }
  const r = load.result;
  if (r.status === 'expired') {
    return <InlineError message={KEYS.expired} params={{ company: r.company }} />;
  }
  if (r.status === 'unavailable') return <InlineError message={KEYS.unavailable} />;
  return <InlineError message={KEYS.notFound} />;
}

export type ApproveError =
  | 'error.client_email_mismatch'
  | 'error.client_verify_throttled'
  | 'error.selection_locked'
  | 'client.approve_superseded'
  | 'client.approve_needs_choice'
  | 'client.approve_failed';

const APPROVE_ERRORS: Record<string, ApproveError> = {
  client_email_mismatch: 'error.client_email_mismatch',
  client_verify_throttled: 'error.client_verify_throttled',
  selection_locked: 'error.selection_locked',
  approval_superseded: 'client.approve_superseded',
  approval_needs_choice: 'client.approve_needs_choice',
};

/** POST /api/c/[token]/approve: the approval record, or the message key to show. */
export async function postApprove(
  token: string,
  body: { email: string; printedName: string; signature: string; timeZone?: string },
): Promise<{ ok: true; approval: ClientApproval } | { ok: false; key: ApproveError }> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
    });
    const json = (await res.json()) as { approval?: unknown; error?: { code?: string } } | null;
    const approval = res.status === 200 ? toClientApproval(json?.approval) : null;
    if (approval) return { ok: true, approval };
    const key = APPROVE_ERRORS[json?.error?.code ?? ''];
    if (key) return { ok: false, key };
  } catch {
    // Offline or a failed read: the generic line below.
  }
  return { ok: false, key: 'client.approve_failed' };
}

function deviceTimeZone(): string | undefined {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

type ApproveState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'error'; key: ApproveError };

function ActivePage({ token, page }: { token: string; page: ClientPageView }) {
  const t = useT();
  // EZD-1211: the approval record, from the page read or from Approve just now (then with the thank-you line).
  const [approval, setApproval] = useState<ClientApproval | null>(page.approval ?? null);
  const [confirmed, setConfirmed] = useState(false);
  const [approve, setApprove] = useState<ApproveState>({ kind: 'idle' });
  const locked = page.selectionsLocked || approval !== null;
  const [tab, setTab] = useState<'design' | 'plans'>('design');
  const [selections, setSelections] = useState<Record<string, string>>(page.selections);
  // EZD-1207: the client's option per sent group; a saved choice moves the render card to that option.
  const optionGroups = page.optionGroups ?? NO_GROUPS;
  const options = useOptionChoices(token, optionGroups, locked);
  // The open steps, newest last: Back returns to the previous step, or to the page from the first.
  const [steps, setSteps] = useState<number[]>([]);
  const signature = useSignatureState();
  const hydrated = useHydrated();
  const online = useOnline();
  const label = hydrated ? versionLabel(page.version) : null;
  const expiring = hydrated
    ? expiringBanner(page.expiresAt, page.reminderLeadDays, new Date())
    : null;
  const ready = canApprove({
    verified: signature.verify.kind === 'verified',
    printedName: signature.printedName,
    strokes: signature.strokes.length,
    offers: page.offers,
    selections,
  });
  const onApprove = async () => {
    if (!ready || approve.kind === 'sending') return;
    const png = signaturePng(signature.strokes);
    if (png === null) {
      setApprove({ kind: 'error', key: 'client.approve_failed' });
      return;
    }
    setApprove({ kind: 'sending' });
    const r = await postApprove(token, {
      email: signature.email,
      printedName: signature.printedName.trim(),
      signature: png,
      timeZone: deviceTimeZone(),
    });
    if (r.ok) {
      setApproval(r.approval);
      setConfirmed(true);
      setApprove({ kind: 'idle' });
    } else {
      setApprove({ kind: 'error', key: r.key });
    }
  };
  const stepIndex = steps.at(-1);
  const stepOffer = stepIndex === undefined ? undefined : page.offers[stepIndex];
  if (stepIndex !== undefined && stepOffer) {
    return (
      <LazyPart module={choiceStepModule} page>
        {({ ChoiceStep }) => (
          <ChoiceStep
            key={stepOffer.offerId}
            token={token}
            page={page}
            offer={stepOffer}
            index={stepIndex}
            count={page.offers.length}
            chosenKey={selections[stepOffer.offerId] ?? null}
            locked={locked}
            onBack={() => setSteps((s) => s.slice(0, -1))}
            onChosen={(choice) => {
              setSelections((prev) => ({ ...prev, [stepOffer.offerId]: choice }));
              const next = nextStep(stepIndex, page.offers);
              setSteps((s) => (next === null ? [] : [...s, next]));
            }}
          />
        )}
      </LazyPart>
    );
  }
  return (
    <ClientCommentsProvider token={token} online={online} approved={approval !== null}>
      <div className={styles.frame} data-client-state="active">
        <header className={styles.header}>
          <div className={styles.headerRow}>
            <div className={styles.titleBlock}>
              <p className={styles.company} data-testid="client-company">
                {page.company}
              </p>
              <h1 className={styles.project}>{page.project.name}</h1>
            </div>
            <div className={styles.versionBlock}>
              <p className={styles.approval}>{t('client.design_approval')}</p>
              <p className={styles.version} data-testid="client-version">
                {label ? t(label.key, label.params) : null}
              </p>
            </div>
            <ClientMenu page={page} pdfToken={approval !== null ? token : null} />
          </div>
          <div role="tablist" aria-label={t('client.tabs')} className={styles.tabs}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'design'}
              aria-controls="client-tabpanel"
              id="client-tab-design"
              className={styles.tab}
              onClick={() => setTab('design')}
            >
              {t('client.tab.design')}
            </button>
            {page.sharesSheets ? (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'plans'}
                aria-controls="client-tabpanel"
                id="client-tab-plans"
                className={styles.tab}
                onClick={() => setTab('plans')}
              >
                {t('client.tab.plans')}
              </button>
            ) : null}
          </div>
        </header>
        <main
          className={styles.main}
          role="tabpanel"
          id="client-tabpanel"
          aria-labelledby={`client-tab-${tab}`}
        >
          {expiring || !online ? (
            <div className={styles.banners}>
              {expiring ? (
                <p role="status" className={styles.expiring} data-testid="client-expiring">
                  {t(expiring.key, expiring.params)}
                </p>
              ) : null}
              {!online ? <OfflineBannerView message={KEYS.offline} /> : null}
            </div>
          ) : null}
          {tab === 'design' ? (
            <RenderGallery
              token={token}
              groups={optionGroups}
              choices={options.choices}
              focus={options.focus}
              locked={locked}
              onChoose={options.choose}
            />
          ) : null}
          {tab === 'design' && optionGroups.length > 0 ? (
            <OptionCards
              groups={optionGroups}
              choices={options.choices}
              locked={locked}
              saving={options.saving}
              error={options.error}
              onChoose={options.choose}
            />
          ) : null}
          {tab === 'design' ? (
            <SelectionsCard
              offers={page.offers}
              selections={selections}
              onOpen={(i) => setSteps([i])}
            />
          ) : null}
          {tab === 'design' ? <SurfaceApprovals token={token} online={online} /> : null}
          {tab === 'design' && approval !== null ? (
            <ApprovedCard approval={approval} confirmation={confirmed} token={token} />
          ) : null}
          {tab === 'design' && !locked && page.earlierApprovedAt !== undefined && hydrated ? (
            <p className={styles.earlier} data-testid="client-earlier-approval">
              {t('client.earlier_approval', { date: longDate(page.earlierApprovedAt) })}
            </p>
          ) : null}
          {tab === 'design' && !locked ? (
            <SignatureCard token={token} page={page} selections={selections} state={signature} />
          ) : null}
          {tab === 'plans' && page.sharesSheets ? (
            <LazyPart module={clientPlansModule}>
              {({ ClientPlans }) => <ClientPlans token={token} />}
            </LazyPart>
          ) : null}
        </main>
        {tab === 'design' ? (
          <div className={styles.actions}>
            {approve.kind === 'error' ? (
              <p role="alert" className={styles.approveError} data-testid="client-approve-error">
                {t(approve.key, { company: page.company })}
              </p>
            ) : null}
            <div className={styles.actionRow}>
              <CommentButton className={styles.comment} />
              <MarkupButton className={styles.comment} />
              {!locked ? (
                <button
                  type="button"
                  className={styles.approve}
                  data-testid="client-approve"
                  disabled={!ready || !online || approve.kind === 'sending'}
                  onClick={() => void onApprove()}
                >
                  <Icon name="check" size={19} />
                  {t(approve.kind === 'sending' ? 'client.approving' : 'client.approve')}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <footer className={styles.footer}>
          <Disclaimer placement="page" />
        </footer>
      </div>
    </ClientCommentsProvider>
  );
}

// EZD-1212: once the send is approved the menu also holds Download selections PDF.
// EZD-2126 (a11y audit 2026-12-11 A9; AC-EZD-2126-1): the menu closes on Escape and on a press outside it, and focus
// goes back to its button (a11y/use-menu-dismiss.ts). Its links and the PDF button are its items, so focus moves
// into the menu when it opens and the arrow keys walk them. The Help group lays out as before (display: contents).
function ClientMenu({ page, pdfToken }: { page: ClientPageView; pdfToken: string | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const contactId = useId();
  const close = useCallback(() => {
    setOpen(false);
    // A press outside lands after the menu has closed and takes focus off the button again (to the page body) when
    // it is on plain text; once the press is over, focus goes back to the button. A press on another control keeps
    // focus there.
    setTimeout(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) buttonRef.current?.focus();
    }, 0);
  }, []);
  useMenuDismiss({ open, onClose: close, triggerRef: buttonRef, menuRef });
  const contact = t('client.contact', { company: page.company });
  return (
    <div className={styles.menuWrap}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.menuButton}
        aria-label={t('client.menu')}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more_horiz" size={20} />
      </button>
      {open ? (
        <div
          ref={menuRef}
          className={styles.menu}
          role="menu"
          tabIndex={-1}
          aria-label={t('client.menu')}
          aria-describedby={contactId}
          data-testid="client-menu"
        >
          <div role="group" aria-label={t('client.help')} style={{ display: 'contents' }}>
            <p className={styles.menuHeading}>{t('client.help')}</p>
            <p id={contactId} className={styles.menuLine}>
              {contact}
            </p>
            {page.contact.phone !== '' ? (
              <a
                className={styles.menuLink}
                role="menuitem"
                href={`tel:${page.contact.phone.replace(/[^0-9+]/g, '')}`}
              >
                {page.contact.phone}
              </a>
            ) : null}
            {page.contact.email !== '' ? (
              <a className={styles.menuLink} role="menuitem" href={`mailto:${page.contact.email}`}>
                {page.contact.email}
              </a>
            ) : null}
            {pdfToken !== null ? (
              <SelectionsPdfButton token={pdfToken} className={styles.menuPdf} role="menuitem" />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
