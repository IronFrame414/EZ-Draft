'use client';
// EZD-417 (S04b Layout "Inspector: ... Edge profile; offered list; Edit offered edges"; S04b Controls "Edge profile
// card | Pick profile from library: eased, bevel, half bullnose, full bullnose, ogee, mitered apron, custom | Applied
// to exposed edges only", "Offered profile rows | Display offered profiles with the price difference as a total for
// this top (price per lf × exposed edge length) | Price hidden without See sell prices", "Edge profile status pill
// ("Edge profile: client choosing") | Canvas header | Scrolls inspector to Edge profile | Shows Open, Chosen states";
// S04b States "Edge profile open (client choosing), chosen, or not offered"; R24 #33 "Edge profile price shows as a
// total"; board S04bCountertops inspector "Edge profile", "Exposed edges only", "Client choosing", "Open", "Offered to
// client", "Included"; AC-EZD-417-1; vault/build/assumptions.md EZD-417): the selected top's edge profile card, its
// offered list, the canvas pill, and the project's edge offers shared by the inspector and the canvas.
import { useEffect, type ReactElement } from 'react';
import { useParams } from 'next/navigation';
import { countertopPieceProfileId, edgeOfferTotal, type CountertopPieceData } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import { createListeners, type Listeners } from '../../editor/shared/value-store';
import { sameId } from '../../editor/shared/ids';
import { useStoreValue } from '../../editor/shared/use-store-value';
import { formatDollars } from '../../lib/render-settings/models';
import {
  chosenProfile,
  edgeOfferState,
  fetchEdgeChoices,
  fetchEdgeOffers,
  fetchEdgeProfiles,
  withEdgeChoices,
  type EdgeChoices,
  type EdgeChoicesLoad,
  type EdgeOffer,
  type EdgeOfferState,
  type EdgeOffersLoad,
  type EdgeProfile,
  type EdgeProfilesLoad,
} from '../../editor/countertops/edge-profile';
import styles from './CountertopPieceInspector.module.css';

// The project the editor shows: the one passed, else the editor route's [id].
export function useProjectId(given?: string | null): string | null {
  const params = useParams<{ id?: string }>();
  if (given !== undefined) return given;
  const id = params?.id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

// The project's edge offers, read once and shared by the inspector and the canvas pill; a save replaces its top's
// offer for both.
// EZD-1209 (AC-EZD-1209-1; vault/build/assumptions/EZD-1209.md Settled "Where the edge choice shows in the editor"):
// the client's choices (the newest selection row per offer across the project's client sends) are read beside the
// offers and laid on them: an offer the client chose from reads chosen with the profile key. They are read again
// whenever selection.option_chosen arrives on project:<id>, so the pill, the card's offered list and the top schedule
// follow the client while another member holds the lock. Nothing is written to the model.
type Entry = {
  raw: readonly EdgeOffer[] | null;
  choices: EdgeChoices | null;
  // The offers with the choices on them, rebuilt only when either changes (useStoreValue needs the same reference).
  offers: readonly EdgeOffer[] | null;
  listeners: Listeners;
  started: boolean;
  choicesStarted: boolean;
  choicesSeq: number;
  readers: number;
  stopListening: (() => void) | null;
};
const entries = new Map<string, Entry>();
const entryFor = (projectId: string): Entry => {
  let e = entries.get(projectId);
  if (e === undefined) {
    e = {
      raw: null,
      choices: null,
      offers: null,
      listeners: createListeners(),
      started: false,
      choicesStarted: false,
      choicesSeq: 0,
      readers: 0,
      stopListening: null,
    };
    entries.set(projectId, e);
  }
  return e;
};
const notify = (e: Entry) => {
  e.offers = e.raw === null ? null : withEdgeChoices(e.raw, e.choices);
  e.listeners.notify();
};

export function setEdgeOffers(projectId: string, offers: readonly EdgeOffer[]): void {
  const e = entryFor(projectId);
  e.raw = offers;
  e.started = true;
  notify(e);
}

// EZD-1209: the client's choices for the project, as last read.
export function setEdgeChoices(projectId: string, choices: EdgeChoices): void {
  const e = entryFor(projectId);
  e.choices = choices;
  e.choicesStarted = true;
  notify(e);
}

export function replaceEdgeOffer(projectId: string, pieceId: string, offer: EdgeOffer | null): void {
  const e = entryFor(projectId);
  const rest = (e.raw ?? []).filter((o) => !sameId(o.pieceId, pieceId));
  e.raw = offer === null ? rest : [...rest, offer];
  notify(e);
}

// Calls `cb` on each selection.option_chosen pushed on project:<id>; the returned function stops listening. The
// Realtime code loads only here (this file is in the lazy countertops chunk).
export type EdgeChoiceListen = (projectId: string, cb: () => void) => () => void;

export const hubEdgeChoices: EdgeChoiceListen = (projectId, cb) => {
  let release: (() => void) | null = null;
  let closed = false;
  if (typeof window === 'undefined') return () => {};
  void import('../../lib/realtime')
    .then(({ getRealtimeHub }) => {
      if (closed) return;
      const handle = getRealtimeHub().project(projectId);
      const off = handle.on('selection.option_chosen', () => cb());
      release = () => {
        off();
        handle.release();
      };
    })
    .catch(() => {
      /* no hub: the choices read on open stay */
    });
  return () => {
    closed = true;
    release?.();
  };
};

// Reads the choices; an answer that arrives after a newer read's is dropped.
function readChoices(projectId: string, loadChoices: EdgeChoicesLoad): void {
  const en = entryFor(projectId);
  const seq = (en.choicesSeq += 1);
  loadChoices(projectId).then(
    (c) => {
      if (seq === en.choicesSeq) setEdgeChoices(projectId, c);
    },
    () => {
      if (seq === en.choicesSeq && en.choices === null) en.choicesStarted = false;
    },
  );
}

// The project's offers and choices as last read (null until the offers are read).
export function edgeOffersOf(projectId: string): readonly EdgeOffer[] | null {
  return entryFor(projectId).offers;
}

// One reader of the project's offers: the first reads the offers and the choices, and while any reader stays, a
// pushed selection.option_chosen reads the choices again. The returned function ends this reader.
export function startEdgeOffers(
  projectId: string,
  load: EdgeOffersLoad,
  loadChoices: EdgeChoicesLoad,
  listen: EdgeChoiceListen,
): () => void {
  const en = entryFor(projectId);
  if (!en.started) {
    en.started = true;
    load(projectId).then(
      (o) => setEdgeOffers(projectId, o),
      () => {
        en.started = false;
      },
    );
  }
  if (!en.choicesStarted) {
    en.choicesStarted = true;
    readChoices(projectId, loadChoices);
  }
  en.readers += 1;
  if (en.readers === 1) en.stopListening = listen(projectId, () => readChoices(projectId, loadChoices));
  return () => {
    en.readers -= 1;
    if (en.readers === 0) {
      en.stopListening?.();
      en.stopListening = null;
    }
  };
}

export function useEdgeOffers(
  projectId: string | null,
  load: EdgeOffersLoad = fetchEdgeOffers,
  loadChoices: EdgeChoicesLoad = fetchEdgeChoices,
  listen: EdgeChoiceListen = hubEdgeChoices,
): readonly EdgeOffer[] | null {
  const e = projectId === null ? null : entryFor(projectId);
  const offers = useStoreValue(
    e === null ? null : { subscribe: e.listeners.add },
    () => e!.offers,
    null,
  );
  useEffect(
    () => (projectId === null ? undefined : startEdgeOffers(projectId, load, loadChoices, listen)),
    [projectId, load, loadChoices, listen],
  );
  return offers;
}

// EZD-1209: the company's profile library, read once for the canvas pill's profile name (only once some top on the
// floor has a client choice, so an unchosen project makes no extra read).
let libraryProfiles: readonly EdgeProfile[] | null = null;
let libraryStarted = false;
const libraryListeners = createListeners();
const librarySource = { subscribe: libraryListeners.add };

export function useEdgeProfileLibrary(
  needed: boolean,
  load: EdgeProfilesLoad = fetchEdgeProfiles,
): readonly EdgeProfile[] | null {
  const profiles = useStoreValue(librarySource, () => libraryProfiles, null);
  useEffect(() => {
    if (!needed || libraryStarted) return;
    libraryStarted = true;
    load().then(
      (p) => {
        libraryProfiles = p;
        libraryListeners.notify();
      },
      () => {
        libraryStarted = false;
      },
    );
  }, [needed, load]);
  return profiles;
}

// A profile's section drawing, shown as an image so its markup never runs in the page.
export function ProfileDrawing({ profile, size = 'small' }: { profile: EdgeProfile | null; size?: 'small' | 'large' }) {
  const cls = size === 'large' ? styles.profileDrawingLarge : styles.profileDrawing;
  if (profile === null) return <span className={cls} aria-hidden="true" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a data URL drawing; there is nothing to optimise
    <img
      className={cls}
      src={`data:image/svg+xml;utf8,${encodeURIComponent(profile.sectionSvg)}`}
      alt=""
      aria-hidden="true"
      data-testid="edge-profile-drawing"
      data-key={profile.key}
    />
  );
}

const PILL_KEY = {
  open: 'office.countertops.edge.pill_open',
  chosen: 'office.countertops.edge.pill_chosen',
  not_offered: 'office.countertops.edge.pill_not_offered',
} as const;

// The canvas pill (board "Edge profile: client choosing"); a click brings the inspector's card into view.
// EZD-1209: with `name` (the client's chosen profile) the chosen pill reads "Edge profile: {name}".
export function EdgeProfilePill({ state, name }: { state: EdgeOfferState; name?: string | null }): ReactElement {
  const t = useT();
  return (
    <button
      type="button"
      className={state === 'open' ? styles.pillOpen : styles.pill}
      data-testid="edge-profile-pill"
      data-state={state}
      onClick={() => {
        const card = document.querySelector('[data-testid="edge-profile-card"]');
        if (card instanceof HTMLElement) card.scrollIntoView({ block: 'nearest' });
      }}
    >
      {state === 'chosen' && name ? t('office.countertops.edge.pill_profile', { name }) : t(PILL_KEY[state])}
    </button>
  );
}

export type EdgeProfileCardProps = {
  piece: CountertopPieceData;
  profiles: readonly EdgeProfile[] | null;
  offer: EdgeOffer | null;
  // Edit model and the lock: the profile picker works.
  canEdit: boolean;
  // See sell prices: the offered rows show their totals.
  canSeePrices: boolean;
  onPick(profileId: string): void;
};

export function EdgeProfileCard({
  piece,
  profiles,
  offer,
  canEdit,
  canSeePrices,
  onPick,
}: EdgeProfileCardProps): ReactElement {
  const t = useT();
  const state = edgeOfferState(offer);
  const currentId = countertopPieceProfileId(piece);
  // EZD-1209: the client's choice names the top's profile; the model's own profile otherwise.
  const chosen = chosenProfile(offer, profiles);
  const current =
    chosen ?? (currentId === null ? null : (profiles?.find((p) => sameId(p.id, currentId)) ?? null));
  const modelProfile =
    currentId === null ? null : (profiles?.find((p) => sameId(p.id, currentId)) ?? null);
  const byId = (id: string) => profiles?.find((p) => sameId(p.id, id)) ?? null;
  const heading =
    state === 'open'
      ? t('office.countertops.edge.client_choosing')
      : current !== null
        ? current.name
        : t('office.countertops.edge.none');
  return (
    <section className={styles.edgeSection} data-testid="edge-profile-card" data-state={state}>
      <div className={styles.edgeHead}>
        <h3 className={styles.lbl}>{t('office.countertops.edge.title')}</h3>
        <span className={styles.edgeNote}>{t('office.countertops.edge.exposed_only')}</span>
      </div>
      <div className={styles.edgeCard}>
        <ProfileDrawing profile={state === 'open' ? null : current} size="large" />
        <div className={styles.edgeCardText}>
          <span className={styles.edgeName} data-testid="edge-profile-name">
            {heading}
          </span>
          {state === 'open' ? (
            <span className={styles.edgeSub}>
              {t('office.countertops.edge.offered_count', { count: offer!.choices.length })}
            </span>
          ) : null}
        </div>
        {state !== 'not_offered' ? (
          <span
            className={state === 'open' ? styles.edgeBadgeOpen : styles.edgeBadge}
            data-testid="edge-profile-state"
          >
            {t(state === 'open' ? 'office.countertops.edge.state_open' : 'office.countertops.edge.state_chosen')}
          </span>
        ) : null}
      </div>
      {canEdit && profiles !== null ? (
        <label className={styles.edgePick}>
          <span>{t('office.countertops.edge.pick')}</span>
          <select
            className={styles.edgeSelect}
            data-testid="edge-profile-select"
            value={modelProfile?.id ?? ''}
            onChange={(e) => {
              if (e.target.value !== '') onPick(e.target.value);
            }}
          >
            {modelProfile === null ? <option value="">{t('office.countertops.edge.pick_placeholder')}</option> : null}
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {offer !== null ? (
        <div className={styles.offered}>
          <h4 className={styles.offeredTitle}>{t('office.countertops.edge.offered')}</h4>
          <ul className={styles.offeredList}>
            {offer.choices.map((c) => {
              const p = byId(c.profileId);
              const price =
                !canSeePrices || c.ratePerLf === undefined
                  ? null
                  : c.ratePerLf === 0
                    ? t('office.countertops.edge.included')
                    : t('office.countertops.edge.total', {
                        amount: formatDollars(edgeOfferTotal(c.ratePerLf, piece)),
                      });
              const isChosen = chosen !== null && sameId(chosen.id, c.profileId);
              return (
                <li
                  key={c.profileId}
                  className={styles.offeredRow}
                  data-testid="edge-offered-row"
                  data-id={c.profileId}
                  data-chosen={isChosen ? 'true' : undefined}
                >
                  <ProfileDrawing profile={p} />
                  <span className={styles.offeredName}>{p?.name ?? ''}</span>
                  {isChosen ? (
                    <span className={styles.edgeBadge} data-testid="edge-offered-chosen">
                      {t('office.countertops.edge.state_chosen')}
                    </span>
                  ) : null}
                  {price !== null ? (
                    <span className={styles.offeredPrice} data-testid="edge-offered-price">
                      {price}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
