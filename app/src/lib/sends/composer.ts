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
export type Composer = { renders: ComposerRender[]; sets: ComposerSet[]; offers: ComposerOffer[] };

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
