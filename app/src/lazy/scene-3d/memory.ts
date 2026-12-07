// EZD-1015 (S07 States "Error: WebGL unavailable or out of memory (iPad Safari limits); show message and a lighter
// display mode"; S07 Validation "Large scene on iPad: warn and offer lighter mode when memory is low"; 11 rule 4;
// vault/build/assumptions/EZD-1015.md Settled "Context loss on the shared renderer also stops Plan", "What 'lighter
// mode' is"): the editor's one memory guard, one per plan controller (so one per editor session), kept for the
// session.
// - `lost` is true from the shared canvas's webglcontextlost until its webglcontextrestored, or until Retry starts a
//   new canvas; while it is true Plan shows its inline error with Retry (PlanContextLost.tsx).
// - `lighter` is the 3D's lighter mode: turned on by a context loss (the canvas's handler, or the 3D test hook, which
//   takes the same path), and kept for the session until the 3D's control turns it off.
// The whole guard is in the lazy scene-3d chunk, which the editor fetches at the first idle moment after the first
// input (EZD-2009): the editor's first download has 76 bytes of room under its 500,000 (11 Budgets; CLAUDE.md rule
// 11). So the one handler pair is on the document, in the capture phase (the events do not bubble), and acts only
// for the plan's canvas; a canvas taken out of the page (leaving, Retry) is never heard.

export type ContextGuard = {
  lost(): boolean;
  lighter(): boolean;
  // The shared canvas lost its WebGL context: Plan stops, and the 3D goes to lighter mode.
  contextLost(): void;
  contextRestored(): void;
  // The 3D's control (back to full detail), or lighter mode turned on again.
  setLighter(on: boolean): void;
  subscribe(listener: () => void): () => void;
};

export function createContextGuard(): ContextGuard {
  let lost = false;
  let lighter = false;
  const listeners = new Set<() => void>();
  const set = (nextLost: boolean, nextLighter: boolean) => {
    if (nextLost === lost && nextLighter === lighter) return;
    lost = nextLost;
    lighter = nextLighter;
    for (const l of [...listeners]) l();
  };
  return {
    lost: () => lost,
    lighter: () => lighter,
    contextLost: () => set(true, true),
    contextRestored: () => set(false, lighter),
    setLighter: (on) => set(lost, on),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// The plan's canvas in the page (editor/plan/PlanCanvas.tsx).
export const PLAN_CANVAS = '[data-testid="plan-canvas"] canvas';

// What the guard needs of the plan controller.
export type GuardedPlan = {
  attachCanvas(canvas: HTMLCanvasElement): Promise<'ready' | 'failed' | 'detached'>;
  setCanvasRect(rect: { left: number; top: number; width: number; height: number }): void;
};

export type MemoryGuard = ContextGuard & {
  // Listens for the plan canvas's context loss and restore until the returned function is called.
  watch(doc?: Document): () => void;
  // Plan's Retry (EZD-207a's: a new canvas and context); the loss ends when the new canvas is up.
  retry(doc?: Document): Promise<void>;
};

// Capture as an options object: Node's EventTarget reads a bare `true` on remove as no capture (lazy-part.tsx).
const CAPTURE = { capture: true } as const;

const guards = new WeakMap<object, MemoryGuard>();

/** The session's guard: the same one for the same plan controller. */
export function memoryGuardFor(plan: GuardedPlan): MemoryGuard {
  let guard = guards.get(plan);
  if (guard !== undefined) return guard;
  const base = createContextGuard();
  let watchers = 0;
  let unlisten: (() => void) | null = null;
  guard = {
    ...base,
    watch(doc = document) {
      if (watchers++ === 0) {
        const on = (e: Event) => {
          const canvas = e.target as HTMLCanvasElement | null;
          if (canvas?.matches?.(PLAN_CANVAS) !== true) return;
          if (e.type === 'webglcontextlost') return base.contextLost();
          base.contextRestored();
          // three has its context again; the same size asks the renderer for one frame.
          const box = canvas.parentElement?.getBoundingClientRect();
          if (box !== undefined) plan.setCanvasRect(box);
        };
        doc.addEventListener('webglcontextlost', on, CAPTURE);
        doc.addEventListener('webglcontextrestored', on, CAPTURE);
        unlisten = () => {
          doc.removeEventListener('webglcontextlost', on, CAPTURE);
          doc.removeEventListener('webglcontextrestored', on, CAPTURE);
        };
      }
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        if (--watchers === 0) {
          unlisten?.();
          unlisten = null;
        }
      };
    },
    async retry(doc = document) {
      const old = doc.querySelector<HTMLCanvasElement>(PLAN_CANVAS);
      if (old === null) return;
      // A fresh element, so the new renderer never reuses the lost context (as PlanCanvas does per mount).
      const fresh = doc.createElement('canvas');
      fresh.className = old.className;
      old.replaceWith(fresh);
      if ((await plan.attachCanvas(fresh)) === 'ready') base.contextRestored();
    },
  };
  guards.set(plan, guard);
  return guard;
}
