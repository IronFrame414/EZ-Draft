// EZD-2035 (Q-0914 "B"; S04 Layout "The rail is the full standard rail, including ... Detail callout"; S10 Entry points
// "cut from model (section line on a plan or elevation)"; vault/build/assumptions/EZD-2035.md): whether the Detail
// callout tool is on over the cabinet run elevation. The cabinet run screen covers the plan while the Cabinets tool is
// on, so there the rail's Detail button and its key (X) arm the section line on the elevation instead of leaving the
// screen for the plan's Detail callout tool. Esc or leaving the Cabinets tool turns it off. Tiny, with no imports: the
// rail reads it in the editor's first download.

let armed = false;
const listeners = new Set<() => void>();

export const elevationSection = {
  get: (): boolean => armed,
  set(on: boolean): void {
    if (armed === on) return;
    armed = on;
    for (const l of [...listeners]) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
