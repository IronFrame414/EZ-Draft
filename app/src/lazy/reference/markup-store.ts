// EZD-907 (vault/build/assumptions/EZD-907.md Settled "Live updates", "The lock rule on the server", "Delete and
// edit"): the reference's markup on the device, without React. It reads the markup route when reference mode opens
// (load) and again after each of the user's own writes; other users' changes are not followed live in v1. Writes go
// to the markup routes; a refused write leaves the list as the server has it and keeps the error code for the note.
// The markup layer's eye (This project row) is view state only.
// Units (Settled "Which coordinates markup is stored in"): the server keeps geometry in the DXF's own units; the
// device holds it in the file's inches (the plan's reference points). setUnits takes the manifest's inchesPerUnit;
// a read multiplies by it and a write divides, so nothing is saved before the units are known.
// EZD-2185 (AC-EZD-2185-1; S11 States "Offline"; 11 Offline; audit 2026-12-17 N14): offline, a cloud, arrow, text or
// dimension the lock holder adds or deletes is written to the device outbox (lib/outbox/markup-queue.ts) instead of
// the route, and the autosave sends it on reconnect, after the model's saves (markup-drain.ts). While any write of the
// project waits, later ones queue behind it, so they go in the order they were made. The list shows the queued adds
// (`queued`) and hides the queued deletes; a queued add deleted before it is sent is taken off the device. A sent
// write reads the list again; one refused for good shows the markup note. Comments stay online. The queue is keyed
// by the viewer and membership the markup route's read answered (`me`, `membership`), so nothing queues before it.
import {
  createMarkupQueue,
  type MarkupOwner,
  type MarkupQueue,
  type QueuedMarkup,
} from '../../lib/outbox/markup-queue';
import { markupQueued, onMarkupSettled } from '../../lib/outbox/markup-signal';
import {
  isPlanSketch,
  needsLock,
  scaleGeometry,
  type Markup,
  type MarkupKind,
  type Pt,
} from './markup';

export type MarkupStoreState = Readonly<{
  referenceId: string | null;
  status: 'idle' | 'loading' | 'ready' | 'failed';
  markups: readonly Markup[];
  canAdd: boolean;
  canEditModel: boolean;
  me: string | null;
  eye: boolean;
  selected: string | null;
  // The last refused write's code (stale_lock_epoch, permission_denied, ...); null after a good one.
  error: string | null;
}>;

export type MarkupInput = {
  kind: MarkupKind;
  geometry: Record<string, unknown>;
  text: string | null;
  lockEpoch: number | null;
};

export type MarkupStore = {
  // EZD-906: the project (the Convert tool's conversion).
  readonly projectId: string;
  get(): MarkupStoreState;
  subscribe(listener: () => void): () => void;
  load(referenceId: string): Promise<void>;
  // The reference file's inches per drawing unit (its manifest's units.inchesPerUnit).
  setUnits(inchesPerUnit: number): void;
  add(input: MarkupInput): Promise<boolean>;
  // A comment's text (its author or Edit model; no lock).
  editText(id: string, text: string): Promise<boolean>;
  remove(id: string, lockEpoch: number | null): Promise<boolean>;
  setEye(on: boolean): void;
  select(id: string | null): void;
  // A row click in the Markup tab: the layer zooms to the point (the plan's handle is the layer's).
  focus(at: Pt): void;
  onFocus(listener: (at: Pt) => void): () => void;
};

type Fetch = typeof fetch;

// EZD-2185: the device's connection and its markup queue (tests pass their own).
export type MarkupStoreOptions = {
  isOnline?: () => boolean;
  queue?: (owner: MarkupOwner) => MarkupQueue;
};

// A queued add's id in the list (never a server id).
const QUEUED_PREFIX = 'queued:';

const INITIAL: MarkupStoreState = {
  referenceId: null,
  status: 'idle',
  markups: [],
  canAdd: false,
  canEditModel: false,
  me: null,
  eye: true,
  selected: null,
  error: null,
};

// The server answers what its own read returned; the editor checks the shape alone (no schema library here).
function listOf(body: unknown):
  | (Pick<MarkupStoreState, 'markups' | 'canAdd' | 'canEditModel' | 'me'> & {
      membership: string | null;
    })
  | null {
  const b = body as {
    markups?: unknown;
    canAdd?: unknown;
    canEditModel?: unknown;
    me?: unknown;
    membership?: unknown;
  } | null;
  if (!b || !Array.isArray(b.markups)) return null;
  const markups = b.markups.filter(
    (m: Partial<Markup>) =>
      typeof m?.id === 'string' &&
      typeof m.kind === 'string' &&
      typeof m.geometry === 'object' &&
      m.geometry !== null,
  ) as Markup[];
  return {
    markups,
    canAdd: b.canAdd === true,
    canEditModel: b.canEditModel === true,
    me: typeof b.me === 'string' ? b.me : null,
    membership: typeof b.membership === 'string' ? b.membership : null,
  };
}

async function codeOf(res: Response): Promise<string> {
  try {
    const b = (await res.json()) as { error?: { code?: unknown } };
    return typeof b.error?.code === 'string' ? b.error.code : 'failed';
  } catch {
    return 'failed';
  }
}

export function createMarkupStore(
  projectId: string,
  fetchImpl: Fetch = (...a) => fetch(...a),
  options: MarkupStoreOptions = {},
): MarkupStore {
  const isOnline = options.isOnline ?? (() => globalThis.navigator?.onLine ?? true);
  const makeQueue = options.queue ?? createMarkupQueue;
  let state: MarkupStoreState = INITIAL;
  const listeners = new Set<() => void>();
  const focusListeners = new Set<(at: Pt) => void>();
  let reads = 0;
  // The server's list in DXF units, and the inches per unit (null until the files are read).
  let stored: readonly Markup[] = [];
  let inchesPerUnit: number | null = null;
  const inInches = (list: readonly Markup[]): Markup[] => {
    const k = inchesPerUnit;
    // EZD-2037: a plan sketch is in model inches already.
    return k === null
      ? []
      : list.map((m) => (isPlanSketch(m) ? m : { ...m, geometry: scaleGeometry(m.geometry, k) }));
  };
  const set = (patch: Partial<MarkupStoreState>) => {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l();
  };
  const base = `/api/projects/${projectId}/markups`;

  // EZD-2185: the device queue (opened once the read named the viewer) and this project's waiting writes.
  let owner: MarkupOwner | null = null;
  let queue: MarkupQueue | null = null;
  let pending: readonly QueuedMarkup[] = [];
  const queueOf = (): MarkupQueue | null => {
    if (queue === null && owner !== null) queue = makeQueue(owner);
    return queue;
  };
  // The list shown: the server's, without the queued deletes, then the queued adds of this reference.
  const shown = (): Markup[] => {
    const deleted = new Set(pending.flatMap((w) => (w.op === 'delete' ? [w.markupId] : [])));
    const adds: Markup[] = pending.flatMap((w) =>
      w.op === 'add' && w.referenceId === state.referenceId
        ? [
            {
              id: `${QUEUED_PREFIX}${w.id}`,
              kind: w.kind as MarkupKind,
              geometry: w.geometry,
              text: w.text,
              number: null,
              authorId: state.me,
              authorName: null,
              createdAt: new Date(w.queuedAt).toISOString(),
              queued: true as const,
            },
          ]
        : [],
    );
    return inInches([...stored.filter((m) => !deleted.has(m.id)), ...adds]);
  };
  const readPending = async () => {
    const q = queueOf();
    if (q === null) return;
    try {
      pending = (await q.list()).filter((w) => w.projectId === projectId);
    } catch {
      pending = [];
    }
    const selected =
      state.selected !== null && !shown().some((m) => m.id === state.selected)
        ? null
        : state.selected;
    set({ markups: shown(), selected });
  };
  // Writes go to the device while offline and while an earlier write of the project still waits.
  const queues = () => !isOnline() || pending.length > 0;
  const enqueue = async (write: Parameters<MarkupQueue['add']>[1]): Promise<boolean> => {
    const q = queueOf();
    if (q === null) {
      set({ error: 'failed' });
      return false;
    }
    try {
      await q.add(projectId, write);
    } catch {
      set({ error: 'failed' });
      return false;
    }
    set({ error: null });
    await readPending();
    markupQueued();
    return true;
  };
  let listening = false;
  const listen = () => {
    if (listening) return;
    listening = true;
    onMarkupSettled((done) => {
      if (done.projectId !== projectId) return;
      if (done.refused !== null) set({ error: done.refused });
      const referenceId = state.referenceId;
      if (referenceId !== null) void read(referenceId);
      else void readPending();
    });
  };

  const read = async (referenceId: string) => {
    const mine = ++reads;
    try {
      const res = await fetchImpl(`${base}?reference=${encodeURIComponent(referenceId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (mine !== reads) return;
      if (res.status !== 200) {
        set({ status: 'failed' });
        return;
      }
      const list = listOf(await res.json());
      if (mine !== reads) return;
      if (list === null) set({ status: 'failed' });
      else {
        const selected =
          state.selected !== null && list.markups.some((m) => m.id === state.selected)
            ? state.selected
            : null;
        stored = list.markups;
        const { membership, ...rest } = list;
        if (owner === null && rest.me !== null && membership !== null) {
          owner = { appUserId: rest.me, membershipId: membership };
        }
        set({ ...rest, markups: shown(), status: 'ready', selected });
        await readPending();
      }
    } catch {
      if (mine === reads) set({ status: 'failed' });
    }
  };

  return {
    projectId,
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load(referenceId) {
      listen();
      if (state.referenceId !== referenceId) {
        set({ ...INITIAL, eye: state.eye, referenceId, status: 'loading' });
      } else if (state.status !== 'ready') set({ status: 'loading' });
      await read(referenceId);
      // EZD-2185: writes left from an earlier page go out now (the autosave sends them when online).
      if (pending.length > 0) markupQueued();
    },
    setUnits(k) {
      if (!(k > 0) || !Number.isFinite(k) || k === inchesPerUnit) return;
      inchesPerUnit = k;
      set({ markups: shown() });
    },
    async add(input) {
      const referenceId = state.referenceId;
      if (referenceId === null || inchesPerUnit === null) return false;
      const geometry = scaleGeometry(input.geometry, 1 / inchesPerUnit);
      // EZD-2185: offline (or behind a waiting write), the lock's kinds go to the device; comments need connection.
      if (queues() && needsLock(input.kind) && input.lockEpoch !== null) {
        return enqueue({
          op: 'add',
          referenceId,
          kind: input.kind,
          geometry,
          text: input.text,
          lockEpoch: input.lockEpoch,
        });
      }
      if (!isOnline()) {
        set({ error: 'failed' });
        return false;
      }
      let ok = false;
      try {
        const res = await fetchImpl(base, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ referenceId, ...input, geometry }),
        });
        ok = res.status === 201;
        set({ error: ok ? null : await codeOf(res) });
      } catch {
        set({ error: 'failed' });
      }
      await read(referenceId);
      return ok;
    },
    async remove(id, lockEpoch) {
      const referenceId = state.referenceId;
      if (referenceId === null) return false;
      // EZD-2185: a queued add is taken off the device (nothing is sent); a server markup deleted offline queues.
      if (id.startsWith(QUEUED_PREFIX)) {
        const row = pending.find((w) => `${QUEUED_PREFIX}${w.id}` === id);
        const q = queueOf();
        if (row === undefined || q === null) return false;
        try {
          await q.remove(row);
        } catch {
          set({ error: 'failed' });
          return false;
        }
        set({ error: null, selected: null });
        await readPending();
        return true;
      }
      const kind = stored.find((m) => m.id === id)?.kind;
      if (queues() && kind !== undefined && kind !== 'comment' && lockEpoch !== null) {
        const ok = await enqueue({ op: 'delete', markupId: id, lockEpoch });
        if (ok) set({ selected: null });
        return ok;
      }
      if (!isOnline()) {
        set({ error: 'failed' });
        return false;
      }
      let ok = false;
      try {
        const res = await fetchImpl(`${base}/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lockEpoch }),
        });
        ok = res.status === 200;
        set({ error: ok ? null : await codeOf(res), ...(ok ? { selected: null } : {}) });
      } catch {
        set({ error: 'failed' });
      }
      await read(referenceId);
      return ok;
    },
    async editText(id, text) {
      const referenceId = state.referenceId;
      if (referenceId === null) return false;
      let ok = false;
      try {
        const res = await fetchImpl(`${base}/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
        ok = res.status === 200;
        set({ error: ok ? null : await codeOf(res) });
      } catch {
        set({ error: 'failed' });
      }
      await read(referenceId);
      return ok;
    },
    setEye(on) {
      if (state.eye !== on) set({ eye: on });
    },
    select(id) {
      if (state.selected !== id) set({ selected: id });
    },
    focus(at) {
      for (const l of [...focusListeners]) l(at);
    },
    onFocus(listener) {
      focusListeners.add(listener);
      return () => focusListeners.delete(listener);
    },
  };
}
