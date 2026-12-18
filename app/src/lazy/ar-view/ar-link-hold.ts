// EZD-2192 (audit 2026-12-17 T7, vault/plans/audit-flaky-tests-2026-12-17.md section 2 row 7): which View in AR links
// are kept and when a USDZ built in the browser is let go. A link already handed to AR Quick Look stays valid until
// the next link is handed out or the screen closes; a model change only marks the prepared link out of date, so the
// next tap prepares a new one. A local object URL is revoked only when no one holds it any more.
import type { ArSource } from './ar-link';
import type { ArModel } from './ViewInAr';

export type ArLinkHold = {
  /** The link prepared for the model as it is now, or null (none yet, or the model changed since). */
  ready(): ArSource | null;
  /** A link was prepared for the model as it is now. */
  prepared(source: ArSource | null): void;
  /** The model changed: the prepared link is out of date (one already handed out stays valid). */
  outOfDate(): void;
  /** A link made for a model that has since changed, never handed out: let it go. */
  discard(source: ArSource | null): void;
  /** The link is handed to AR Quick Look; the one handed out before it is let go. */
  handOut(source: ArSource): void;
  /** Calls `changed` after marking the prepared link out of date, each time the model's object list changes. */
  follow(model: ArModel, changed?: () => void): () => void;
  /** The screen closes: every link is let go. */
  close(): void;
};

export function createArLinkHold(revoke: (url: string) => void = (url) => URL.revokeObjectURL(url)): ArLinkHold {
  let ready: ArSource | null = null;
  let given: ArSource | null = null;
  const free = (s: ArSource | null) => {
    if (s !== null && s.local && s !== ready && s !== given) revoke(s.url);
  };
  const hold: ArLinkHold = {
    ready: () => ready,
    prepared(source) {
      const old = ready;
      ready = source;
      free(old);
    },
    outOfDate() {
      hold.prepared(null);
    },
    discard: free,
    handOut(source) {
      const old = given;
      given = source;
      free(old);
    },
    follow(model, changed) {
      let last = model.getState().objects;
      return model.subscribe(() => {
        const now = model.getState().objects;
        if (now === last) return;
        last = now;
        hold.outOfDate();
        changed?.();
      });
    },
    close() {
      const r = ready;
      const g = given;
      ready = null;
      given = null;
      free(r);
      if (g !== r) free(g);
    },
  };
  return hold;
}
