// EZD-612 (S03 "click a warning to zoom to the object"), EZD-1008, EZD-3120: the code check's Go to, moved unchanged
// out of use-editor-check.tsx by EZD-2227 (CLAUDE.md rule 11; AC-EZD-2227-2). Only the check list and the check
// markers call it, and both are lazy, so it loads on the first Go to and not with the editor's first download.
import type { EditorCheckDeps } from './use-editor-check';
import { codeAsk } from './check-status';

// EZD-3120: frames Go to keeps trying to select an object not yet in the selection's index (about one second).
const SELECT_TRIES = 60;

export type GoToDeps = Pick<EditorCheckDeps, 'session' | 'layers' | 'selection' | 'page'> & {
  readonly plan: NonNullable<EditorCheckDeps['plan']>;
};

/** Selects the object and zooms to it, from Plan or another tab (a hidden phase is shown). */
export function goToObject(
  { plan, session, layers, selection, page }: GoToDeps,
  id: string,
  ask?: { ruleId: string; need: string | null },
): void {
  // EZD-3120: a Needs a value result asks the inspector's Code section to open at its field (check-status.ts
  // codeAsk); any other Go to drops an ask not yet taken.
  codeAsk.set(ask === undefined ? null : { objectId: id, ruleId: ask.ruleId, need: ask.need });
  const status = (
    session?.store.getState().objects.get(id)?.data as { status?: string } | undefined
  )?.status;
  if (layers !== null && status !== undefined) {
    const eyes = layers.eyes() as Record<string, boolean>;
    if (eyes[status] === false) layers.setEye(status as never, true);
  }
  // EZD-1008 (vault/build/assumptions/EZD-1008.md Settled "Check results on 3D"): from another tab, Plan opens
  // with the object selected, and shown once Plan draws (as the 3D inspector's Edit in plan, EZD-1007).
  const switched = page !== undefined && page.view.get() !== 'plan';
  if (switched) {
    page.viewPressed.notify('plan');
    page.view.set('plan');
  }
  // EZD-3120: Show before select. Show turns on the eye of a phase the view hides (EZD-214), which puts the object
  // in the selection's index; selecting first missed a New object under the Existing view until a second Go to.
  // From another tab Plan shows it again once drawn.
  // A wall-hosted device the view hid joins the index only once its pick place is worked out (a module the index
  // loads on first need, EZD-3013), so the select is tried again on the next frames until it holds, for about a
  // second at most.
  plan.handle.showObject(id);
  const want = id.toLowerCase();
  const select = (tries: number) => {
    if (selection === null) return;
    selection.select([id]);
    if (tries > 0 && !selection.getUi().ids.some((x) => x.toLowerCase() === want))
      requestAnimationFrame(() => select(tries - 1));
  };
  select(SELECT_TRIES);
  if (switched) requestAnimationFrame(() => plan.handle.showObject(id));
}
