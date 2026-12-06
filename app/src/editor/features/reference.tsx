// EZD-901b (S11 Canvas; 11 rules 5, 7; AC-EZD-901b-1, AC-EZD-901b-2; vault/build/assumptions/EZD-901b.md Settled
// "Loading and the worker", "Units readout"): the architect reference drawing as a registry feature. Once the plan is
// up it reads the project's references (plan/ReferenceDrawing.tsx); its part (the drawing's state, the failed note)
// is the plan's state row, and its Units and "Loading layers {n} of {m}" items come before Cursor in the status bar.
// Both load with the reference module, only for a project that has a reference.
// EZD-904 (S11 Entry points, Layout; vault/build/assumptions/EZD-904.md Settled "Reference mode shell"): while a
// reference is drawn the rail shows the Reference button (Shift+R), which turns reference mode on and off; in the mode
// the reference panel takes the left panel's floor tabs' place and the status bar adds File and Layers.
// EZD-907 (S11 Markup tools, Decision 6): in reference mode the markup layer and its tool bar draw over the plan
// (planLayer), with the viewer's edit lock (held now, and the epoch at the moment of a write).
// EZD-909b (S11 Layout "Inspector: Reference version ..."): in reference mode the inspector is the reference diff view.
// EZD-911 (S11 Export markup "Requires Export"): with Export it holds Send markup back (alone with one version).
// EZD-906 (S11 Permissions "Convert needs Edit model", States view-only): Convert in the panel and the tool bar.
// EZD-922a (S11 States "Empty"; vault/build/assumptions/EZD-904.md Settled "Reference mode shell"): the Reference
// button shows once the plan is up, with or without a reference; with Upload references the empty canvas offers
// Upload DXF (and Upload again after an unreadable file).
import { useReferenceDrawing } from '../plan/ReferenceDrawing';
import { holdsLock } from './lock';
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
      // EZD-903: the Files tab's alignment, with Upload references; the open floor. EZD-922a: also Upload DXF.
      canAlign: ctx.props?.canUploadReferences === true,
      floors: ctx.floors ?? null,
      // EZD-909b: the diff view's "Set in Defaults" link.
      canManageDefaults: ctx.canManageDefaults,
      // EZD-911: Send markup back, with Export.
      canExport: ctx.props?.canExport === true,
      // EZD-906: Convert shows with Edit model (null without) and is on while the viewer may edit (not view only).
      convert: ctx.ready?.canEditModel ? ctx.mayEdit : null,
    }),
  railProps: (ctx) => {
    const own = ownOf(ctx);
    if (own === undefined) return {};
    return { reference: { on: own.mode, onToggle: () => own.setMode(!own.mode) } };
  },
  leftPanelProps: (ctx) => {
    const panel = ownOf(ctx)?.panel ?? null;
    return panel === null ? {} : { reference: panel };
  },
  stateRow: (ctx) => ownOf(ctx)?.part ?? null,
  inspector: (ctx) => ownOf(ctx)?.inspector ?? null,
  planLayer: (ctx) => {
    const layer = ownOf(ctx)?.markupLayer ?? null;
    const session = ctx.ready?.session ?? null;
    if (layer === null || session === null) return null;
    return layer({ holds: holdsLock(ctx), epoch: () => session.model.lockEpoch });
  },
  statusEnd: (ctx) => ownOf(ctx)?.statusItems ?? null,
};
