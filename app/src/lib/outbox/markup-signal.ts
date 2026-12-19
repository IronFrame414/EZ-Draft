// EZD-2185: the page's word between the markup store (reference module) and the autosave (outbox-sync.ts), kept
// tiny so the autosave can listen without loading the markup code (11 Budgets). `queued`: markup writes wait on the
// device (the autosave sends them when it can). `settled`: the autosave sent a project's writes (the store reads the
// list again) or the server refused one for good (the store shows the note).
export type MarkupSettled = { projectId: string; sent: number; refused: string | null };

const queuedListeners = new Set<() => void>();
const settledListeners = new Set<(s: MarkupSettled) => void>();

export function markupQueued(): void {
  for (const l of [...queuedListeners]) l();
}

export function onMarkupQueued(listener: () => void): () => void {
  queuedListeners.add(listener);
  return () => queuedListeners.delete(listener);
}

export function markupSettled(s: MarkupSettled): void {
  for (const l of [...settledListeners]) l(s);
}

export function onMarkupSettled(listener: (s: MarkupSettled) => void): () => void {
  settledListeners.add(listener);
  return () => settledListeners.delete(listener);
}
