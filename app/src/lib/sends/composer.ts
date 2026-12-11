// EZD-1215 (vault/build/assumptions/EZD-1215.md Settled "Where the composer lives", "Finish offers"): the Send
// composer's data as GET /api/projects/[id]/send-composer answers it, and the browser calls for it and for finish
// offers (POST, PUT and DELETE /api/projects/[id]/finish-offers). Names only: no rate, total, cost or sell field. A
// thrown fetch or an unreadable body is status 0 `network`.
export type ComposerRender = { id: string; code: string | null; name: string | null };
export type ComposerSheet = { number: string; title: string };
export type ComposerSet = { kind: 'permit' | 'client'; id: string | null; sheets: ComposerSheet[] };
export type ComposerOffer = {
  id: string;
  kind: 'edge_profile' | 'finish';
  label: string;
  // The offer's choices by name: edge profiles, or a finish offer's catalog items.
  items: { id: string; name: string }[];
};
// EZD-1206 (assumptions EZD-1206 Settled "One send path"): an option group of the working copy that is not approved or
// archived, with its option letters in order.
export type ComposerOptionGroup = { id: string; name: string; labels: string[]; optionIds: string[] };
export type Composer = {
  renders: ComposerRender[];
  sets: ComposerSet[];
  offers: ComposerOffer[];
  // EZD-1206: absent from an answer made before EZD-1206.
  optionGroups?: ComposerOptionGroup[];
  // EZD-1206: each client-ready render's design option (renders of a ticked group are ticked with it).
  renderOptions?: Record<string, string | null>;
  // EZD-1609: true when the member may add the allowance summary (See sell prices); absent otherwise.
  allowanceSummary?: boolean;
};

// Settled "Finish offers": a label of 1 to 60 characters and 1 to 4 catalog items.
export const FINISH_LABEL_MAX = 60;
export const FINISH_ITEMS_MAX = 4;

export type ComposerResult = { ok: true; composer: Composer } | { ok: false; status: number; code: string };
export type FinishOfferSaved = { id: string; label: string; items: string[] };
export type FinishOfferResult = { ok: true; offer: FinishOfferSaved } | { ok: false; status: number; code: string };

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}`;

const codeOf = (body: unknown): string => {
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === 'string' ? code : 'network';
};

async function call(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<{ status: number; body: unknown } | null> {
  try {
    const res = await fetchImpl(url, { credentials: 'same-origin', ...init });
    return { status: res.status, body: await res.json() };
  } catch {
    return null;
  }
}

export async function fetchComposer(projectId: string, opts?: { fetchImpl?: typeof fetch }): Promise<ComposerResult> {
  const r = await call(`${base(projectId)}/send-composer`, {}, opts?.fetchImpl ?? fetch);
  if (r === null) return { ok: false, status: 0, code: 'network' };
  const composer = (r.body as { composer?: Composer } | null)?.composer;
  if (r.status === 200 && composer) return { ok: true, composer };
  return { ok: false, status: r.status, code: codeOf(r.body) };
}

export async function saveFinishOffer(
  projectId: string,
  input: { offerId: string | null; label: string; items: string[] },
  opts?: { fetchImpl?: typeof fetch },
): Promise<FinishOfferResult> {
  const r = await call(
    `${base(projectId)}/finish-offers`,
    {
      method: input.offerId === null ? 'POST' : 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(
        input.offerId === null
          ? { label: input.label, items: input.items }
          : { offerId: input.offerId, label: input.label, items: input.items },
      ),
    },
    opts?.fetchImpl ?? fetch,
  );
  if (r === null) return { ok: false, status: 0, code: 'network' };
  const offer = (r.body as { offer?: FinishOfferSaved } | null)?.offer;
  if ((r.status === 200 || r.status === 201) && offer) return { ok: true, offer };
  return { ok: false, status: r.status, code: codeOf(r.body) };
}

export async function deleteFinishOffer(
  projectId: string,
  offerId: string,
  opts?: { fetchImpl?: typeof fetch },
): Promise<{ ok: true } | { ok: false; status: number; code: string }> {
  const r = await call(
    `${base(projectId)}/finish-offers`,
    { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offerId }) },
    opts?.fetchImpl ?? fetch,
  );
  if (r === null) return { ok: false, status: 0, code: 'network' };
  if (r.status === 200) return { ok: true };
  return { ok: false, status: r.status, code: codeOf(r.body) };
}

/** Moves the item at `from` to `to` (drag handles and the keyboard's move buttons). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item as T);
  return out;
}

// EZD-1206 (S07 Controls "Send options to client", "Copy link"; assumptions EZD-1206 Settled "One send path", "The 3D
// layout snapshot per option", "Copy link beside Send options to client"): what the 3D inspector and the Send dialog
// share. The 3D part registers `optionCapturer` while its scene shows the options; Send options to client sets
// `optionSendRequest` (the group to tick) and opens the dialog; a send that carried that group leaves its link in
// `optionSendLink` for the inspector's Copy link (raw tokens are kept nowhere else, Q-0700).

/** One option drawn for the send: its 1600 px long-edge JPEG, 400 px thumb and card spec line. */
export type OptionShot = { label: string; full: Blob; thumb: Blob; spec: string | null };
/** Draws each option of the group: 'current' from the 3D camera, 'home' from the 3D Home view; null on failure. */
export type OptionCapturer = (groupId: string, view: 'current' | 'home') => Promise<OptionShot[] | null>;
export type OptionSendRequest = { groupId: string };
// `copy` copies the link and says "Link copied" (the Send dialog's, which holds the toast).
export type OptionSendLink = { groupId: string; link: string; copy: () => void };

// One value with its listeners (lib code may not import the editor's value store, EZD-020).
function valueStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: (): T => value,
    set(next: T): void {
      if (Object.is(next, value)) return;
      value = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const optionCapturer = valueStore<OptionCapturer | null>(null);
export const optionSendRequest = valueStore<OptionSendRequest | null>(null);
export const optionSendLink = valueStore<OptionSendLink | null>(null);

// Snapshot uploads (POST /api/projects/[id]/option-snapshots): the form's fields are `<label>-1600` and `<label>-400`.
export const OPTION_SNAPSHOT_FULL = 1600;
export const OPTION_SNAPSHOT_THUMB = 400;

export async function uploadOptionSnapshots(
  projectId: string,
  shots: readonly OptionShot[],
  opts?: { fetchImpl?: typeof fetch },
): Promise<{ ok: true; uploadId: string } | { ok: false; status: number; code: string }> {
  const form = new FormData();
  for (const s of shots) {
    form.append(`${s.label}-${OPTION_SNAPSHOT_FULL}`, s.full, `${s.label}-${OPTION_SNAPSHOT_FULL}.jpg`);
    form.append(`${s.label}-${OPTION_SNAPSHOT_THUMB}`, s.thumb, `${s.label}-${OPTION_SNAPSHOT_THUMB}.jpg`);
  }
  const r = await call(`${base(projectId)}/option-snapshots`, { method: 'POST', body: form }, opts?.fetchImpl ?? fetch);
  if (r === null) return { ok: false, status: 0, code: 'network' };
  const uploadId = (r.body as { uploadId?: unknown } | null)?.uploadId;
  if (r.status === 201 && typeof uploadId === 'string') return { ok: true, uploadId };
  return { ok: false, status: r.status, code: codeOf(r.body) };
}

export type OptionStatus = {
  groupId: string;
  versionNo: number;
  /** EZD-1214: present once a signed approval chose one of the group's options: each sent option's status. */
  options?: { optionId: string; label: string; status: 'approved' | 'archived' }[];
};

/** EZD-1214: the project's option statuses as the 3D inspector last read them (GET design-options). */
export const optionStatuses = valueStore<readonly OptionStatus[]>([]);

/** EZD-1214: the decided statuses of a group by option id (lower case), or null when the group is not decided. */
export function decidedStatuses(
  statuses: readonly OptionStatus[],
  groupId: string,
): ReadonlyMap<string, 'approved' | 'archived'> | null {
  const s = statuses.find((x) => x.groupId.toLowerCase() === groupId.toLowerCase());
  if (s?.options === undefined) return null;
  return new Map(s.options.map((o) => [o.optionId.toLowerCase(), o.status]));
}

/** GET /api/projects/[id]/design-options: per option group, the Version N of its newest client send. */
export async function fetchOptionStatus(
  projectId: string,
  opts?: { fetchImpl?: typeof fetch },
): Promise<OptionStatus[] | null> {
  const r = await call(`${base(projectId)}/design-options`, { cache: 'no-store' }, opts?.fetchImpl ?? fetch);
  if (r === null || r.status !== 200) return null;
  const sent = (r.body as { sent?: unknown } | null)?.sent;
  return Array.isArray(sent) ? (sent as OptionStatus[]) : null;
}
