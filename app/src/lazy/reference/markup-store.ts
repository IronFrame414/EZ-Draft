// EZD-907 (vault/build/assumptions/EZD-907.md Settled "Live updates", "The lock rule on the server", "Delete and
// edit"): the reference's markup on the device, without React. It reads the markup route when reference mode opens
// (load) and again after each of the user's own writes; other users' changes are not followed live in v1. Writes go
// to the markup routes; a refused write leaves the list as the server has it and keeps the error code for the note.
// The markup layer's eye (This project row) is view state only.
// Units (Settled "Which coordinates markup is stored in"): the server keeps geometry in the DXF's own units; the
// device holds it in the file's inches (the plan's reference points). setUnits takes the manifest's inchesPerUnit;
// a read multiplies by it and a write divides, so nothing is saved before the units are known.
import { isPlanSketch, scaleGeometry, type Markup, type MarkupKind, type Pt } from './markup';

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
function listOf(
  body: unknown,
): Pick<MarkupStoreState, 'markups' | 'canAdd' | 'canEditModel' | 'me'> | null {
  const b = body as {
    markups?: unknown;
    canAdd?: unknown;
    canEditModel?: unknown;
    me?: unknown;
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
): MarkupStore {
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
        set({ ...list, markups: inInches(stored), status: 'ready', selected });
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
      if (state.referenceId !== referenceId) {
        set({ ...INITIAL, eye: state.eye, referenceId, status: 'loading' });
      } else if (state.status !== 'ready') set({ status: 'loading' });
      await read(referenceId);
    },
    setUnits(k) {
      if (!(k > 0) || !Number.isFinite(k) || k === inchesPerUnit) return;
      inchesPerUnit = k;
      set({ markups: inInches(stored) });
    },
    async add(input) {
      const referenceId = state.referenceId;
      if (referenceId === null || inchesPerUnit === null) return false;
      const geometry = scaleGeometry(input.geometry, 1 / inchesPerUnit);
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
