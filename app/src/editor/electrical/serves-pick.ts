// EZD-668 (phase-58 EZD-668 "Serves (set by clicking an air handler or condenser (EZD-731) or a fixture after choosing
// Serves)"; vault/build/assumptions/EZD-668.md Open "Serves pick"): the disconnect whose Serves is being chosen, set
// by the inspector's Choose and read by electrical mode's device tools, which take the next plan click for it
// (serves-pick-tool.ts). `available` is true while electrical mode's tools can take that click, so the
// inspector offers Choose only then. Lasts while the page is open; never saved. Tiny and depending only on
// shared/value-store, like circuit-view, so the inspector carries it without the electrical chunk.
import { createValueStore } from '../shared/value-store';

export type ServesPickState = { disconnect: string | null; available: boolean };

const store = createValueStore<ServesPickState>(
  { disconnect: null, available: false },
  (a, b) => a.disconnect === b.disconnect && a.available === b.available,
);

export const servesPick = {
  get: store.get,
  set: (patch: Partial<ServesPickState>): void => store.set({ ...store.get(), ...patch }),
  subscribe: store.subscribe,
};
