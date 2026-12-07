// EZD-1010 (S07 Controls "Option cost detail"; S07 Permissions "See option cost deltas: See company costs. Without it,
// the cost value is hidden; the 'Internal' label stays."; AC-EZD-1010-2; vault/build/assumptions/EZD-1010.md Settled
// "Cost visibility and editing", "Duplicate option"): the project's option cost lines in the browser. The route answers
// them only with See company costs; a 403 means the viewer lacks it, and the cards show no cost value.
import type { CostLine } from './options';

export type CostState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'hidden' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'shown'; readonly lines: readonly CostLine[] };

export type LineInput = { item: string; qty: number; unitCost: number };

export type OptionCosts = {
  get(): CostState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Replaces the option's lines; false when the save was refused or failed (the lines stay as they were). */
  save(optionId: string, lines: readonly LineInput[]): Promise<boolean>;
  /** Duplicate option: copies one option's lines to the new option. */
  copy(from: string, to: string): Promise<boolean>;
};

const LOADING: CostState = { kind: 'loading' };

export function createOptionCosts(projectId: string, fetchImpl: typeof fetch = fetch): OptionCosts {
  const url = `/api/projects/${projectId}/design-options/cost-lines`;
  let state: CostState = LOADING;
  const listeners = new Set<() => void>();
  const set = (s: CostState) => {
    state = s;
    for (const l of [...listeners]) l();
  };
  const read = async (r: Response): Promise<readonly CostLine[] | null> => {
    const body = (await r.json().catch(() => null)) as { lines?: CostLine[] } | null;
    return Array.isArray(body?.lines) ? body.lines : null;
  };
  return {
    get: () => state,
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    async load() {
      try {
        const r = await fetchImpl(url, { cache: 'no-store' });
        if (r.status === 403) return set({ kind: 'hidden' });
        const lines = r.ok ? await read(r) : null;
        set(lines === null ? { kind: 'failed' } : { kind: 'shown', lines });
      } catch {
        set({ kind: 'failed' });
      }
    },
    async save(optionId, lines) {
      try {
        const r = await fetchImpl(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ optionId, lines }),
        });
        const next = r.ok ? await read(r) : null;
        if (next === null) return false;
        set({ kind: 'shown', lines: next });
        return true;
      } catch {
        return false;
      }
    },
    async copy(from, to) {
      try {
        const r = await fetchImpl(`${url}/copy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to }),
        });
        if (!r.ok) return false;
        if (state.kind === 'shown') await this.load();
        return true;
      } catch {
        return false;
      }
    },
  };
}
