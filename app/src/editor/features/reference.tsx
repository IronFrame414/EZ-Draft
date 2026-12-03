// EZD-901b (S11 Canvas; 11 rules 5, 7; AC-EZD-901b-1, AC-EZD-901b-2; vault/build/assumptions/EZD-901b.md Settled
// "Loading and the worker", "Units readout"): the architect reference drawing as a registry feature. Once the plan is
// up it reads the project's references (plan/ReferenceDrawing.tsx); its part (the drawing's state, the failed note)
// is the plan's state row, and its Units and "Loading layers {n} of {m}" items come before Cursor in the status bar.
// Both load with the reference module, only for a project that has a reference.
// EZD-904 (S11 Entry points, Layout; vault/build/assumptions/EZD-904.md Settled "Reference mode shell"): while a
// reference is drawn the rail shows the Reference button (Shift+R), which turns reference mode on and off; in the mode
// the reference panel takes the left panel's floor tabs' place and the status bar adds File and Layers.
import { useReferenceDrawing } from '../plan/ReferenceDrawing';
import type { EditorFeature, EditorFeatureContext } from './types';

type ReferenceOwn = ReturnType<typeof useReferenceDrawing>;

const ownOf = (ctx: EditorFeatureContext): ReferenceOwn | undefined =>
  ctx.own?.get('reference') as ReferenceOwn | undefined;

export const feature: EditorFeature = {
  id: 'reference',
  // Before the plan's own status end (STATUS_END_ORDER.planEnd 500), so before Cursor.
  order: 450,
  active: (ctx) => ctx.ready !== undefined,
  usePage: (ctx) =>
    useReferenceDrawing({
      projectId: ctx.projectId,
      plan: ctx.ready?.controllers.plan ?? null,
      // EZD-902: the Architect DXF overlay row.
      layers: ctx.ready?.controllers.layers ?? null,
      // EZD-904: the EZ model row's object count.
      store: ctx.store,
      // EZD-903: the Files tab's alignment, with Upload references; the open floor.
      canAlign: ctx.props?.canUploadReferences === true,
      floors: ctx.floors ?? null,
    }),
  railProps: (ctx) => {
    const own = ownOf(ctx);
    if (own === undefined || !own.drawn) return {};
    return { reference: { on: own.mode, onToggle: () => own.setMode(!own.mode) } };
  },
  leftPanelProps: (ctx) => {
    const panel = ownOf(ctx)?.panel ?? null;
    return panel === null ? {} : { reference: panel };
  },
  stateRow: (ctx) => ownOf(ctx)?.part ?? null,
  statusEnd: (ctx) => ownOf(ctx)?.statusItems ?? null,
};
