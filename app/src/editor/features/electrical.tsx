// EZD-1913b (editor plan 5.3 "features plug in"; S06 Layout): electrical mode as a registry feature, moved unchanged
// out of ProjectEditor. On while the Electrical tool is, on the floor plan (a switch to Ceiling or Both ends the tool):
// - EZD-601 (S06 Entry points "Left panel tabs Circuits / Devices / Panel once in electrical mode"): the electrical
//   panel takes the left panel's floor tabs' place; EZD-604 New circuit, rename and the circuit fields with Edit
//   model, paused while view only; EZD-606 the project the Existing panel dialog reads panel photos for;
// - EZD-601: the electrical status items, at the electrical place of the status bar;
// - EZD-602: the device toolbar with Edit model, paused (not hidden) in view only or while a version is open; over
//   the plan on a desktop, and (EZD-1979, audit F4) the last row of the state column under a coarse pointer, below
//   the edit bar and every banner, so it covers none of them.
// - EZD-608 (S06 Layout "Inspector: Panel load calc (top) ..."; vault/build/assumptions/EZD-608.md): the inspector
//   place shows the main panel's load calc, except while one object is selected, when the selection inspector shows
//   it (EZD-603's height note toggle "Inspector, on a selected device"). A circuit chosen selects its devices, so with
//   two or more the load calc stays. Recomputed in the browser while on screen.
// EZD-3040b (2.5D build spec "Tools by view"; audit reversal 5 "modes become layers"; decision row 2 "keep all of
// them"; AC-EZD-3040b-1, -2): also on while the Plan's Devices tool is, with the device toolbar's placing items only.
// The left panel's electrical tabs, the load calc and the electrical status items stay Electrical mode's, so the
// Devices tool places devices without entering the mode. Arming an item turns its Electrical or Lighting layer on.
import type { ReactNode } from 'react';
import { Skeleton, SkeletonGroup } from '../../components/states/Skeleton';
import { useT } from '../../lib/messages';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { lazyPart } from '../shared/lazy-part';
import { useStoreValue } from '../shared/use-store-value';
import type { EditorFeature, EditorFeatureContext } from './types';
import type { HostedToolbarItem } from '../electrical/toolbar-items';

// EZD-601 (11 Budgets editor download size): electrical mode's panel and status items load when it is first on.
// EZD-1910: through the lazy facade, so the entry contents check (EZD-120c B11) covers them.
const electricalModule = lazyModule(() => import('../../lazy/electrical'));

// EZD-1709b (S06 States Loading "list and canvas skeletons"; Q-0790): the circuit list's skeleton rows while the
// electrical chunk downloads.
function PanelLoading(): ReactNode {
  return (
    <div data-testid="electrical-panel-loading" style={{ padding: '14px' }}>
      <SkeletonGroup count={4}>
        <div style={{ padding: '6px 0' }}>
          <Skeleton height="28px" />
        </div>
      </SkeletonGroup>
    </div>
  );
}
const LazyElectricalPanel = lazyPart(electricalModule, 'ElectricalPanel', { fallback: PanelLoading });
const LazyDeviceTools = lazyPart(electricalModule, 'DeviceTools');
const LazyElectricalStatus = lazyPart(electricalModule, 'ElectricalStatus');

// EZD-608 (S06 States Loading "load calc "Calculating""): shown while the electrical chunk downloads.
function Calculating(): ReactNode {
  const t = useT();
  return (
    <p data-testid="load-calc-calculating" style={{ padding: '18px' }}>
      {t('office.electrical.load_calc.calculating')}
    </p>
  );
}
const LazyLoadCalcInspector = lazyPart(electricalModule, 'LoadCalcInspector', {
  fallback: Calculating,
});

/**
 * What the Electrical feature's page hook keeps: the plan's surface is Floor; EZD-608: exactly one object is
 * selected (the selection inspector shows in place of the load calc).
 */
type ElectricalOwn = { readonly floor: boolean; readonly oneSelected: boolean };

function useElectricalPage(ctx: EditorFeatureContext): ElectricalOwn {
  const floor = useStoreValue(ctx.page?.surface, (s) => s.get().surface === 'floor', true);
  const oneSelected = useStoreValue(
    ctx.ready?.controllers.selection,
    (s) => s.getUi().ids.length === 1,
    false,
  );
  return { floor, oneSelected };
}

// EZD-3040b: Electrical mode, as opposed to the Plan's Devices tool.
const mode = (ctx: EditorFeatureContext): boolean => ctx.tool === 'electrical';

// EZD-3061: the Plan's Ceiling light and Floor and ceiling items tools, each the device toolbar's one hosted item.
const HOSTED_ITEM: Readonly<Record<string, HostedToolbarItem>> = {
  'ceiling-light': 'ceiling-light',
  'floor-ceiling-items': 'floor-ceiling',
};
const hostedItemOf = (ctx: EditorFeatureContext): HostedToolbarItem | undefined =>
  ctx.tool !== null && Object.hasOwn(HOSTED_ITEM, ctx.tool)
    ? HOSTED_ITEM[ctx.tool]
    : undefined;

const on = (ctx: EditorFeatureContext): boolean =>
  (ctx.tool === 'electrical' || ctx.tool === 'devices' || hostedItemOf(ctx) !== undefined) &&
  ctx.ready !== undefined &&
  (ctx.own?.get('electrical') as ElectricalOwn | undefined)?.floor === true;

// EZD-602: the device toolbar, with Edit model only.
function deviceTools(ctx: EditorFeatureContext): ReactNode {
  const ready = ctx.ready;
  const slot = ctx.page?.deviceSlot;
  if (ready === undefined || slot === undefined || !ready.canEditModel) return null;
  const placingOnly = !mode(ctx);
  const hostedItem = hostedItemOf(ctx);
  return (
    <LazyDeviceTools
      // EZD-3040b: a new toolbar on each switch between the mode and the Devices tool, so no mode item stays armed.
      // EZD-3061: and on each switch to or between the Ceiling light and Floor and ceiling items tools.
      key={hostedItem ?? (placingOnly ? 'devices' : 'electrical')}
      placingOnly={placingOnly}
      {...(hostedItem === undefined ? {} : { hostedItem })}
      layers={ready.controllers.layers}
      slot={slot}
      paused={!ctx.mayEdit}
      handle={ready.controllers.plan.handle}
      selection={ready.controllers.selection}
      // EZD-3022: the Defaults whose mounting heights a placed device stores.
      defaults={ctx.defaults}
    />
  );
}

export const feature: EditorFeature = {
  id: 'electrical',
  order: 400,
  active: on,
  usePage: useElectricalPage,
  leftPanelProps: (ctx) => {
    const ready = ctx.ready;
    const slot = ctx.page?.deviceSlot;
    if (ready === undefined || slot === undefined || !mode(ctx)) return {};
    const { selection, plan, layers } = ready.controllers;
    return {
      electrical: (
        <LazyElectricalPanel
          store={ready.session.store}
          selection={selection}
          showObject={plan.handle.showObject}
          layers={layers}
          floors={ctx.floors}
          // EZD-610: the Defaults the Selected circuit block's voltage drop threshold is read from.
          projectDefaults={ctx.defaults}
          // EZD-604: New circuit, rename and the circuit fields with Edit model, paused while view only.
          // EZD-606: the project the Existing panel dialog reads panel photos for.
          edit={
            ready.canEditModel
              ? { slot, paused: !ctx.mayEdit, projectId: ctx.projectId }
              : undefined
          }
        />
      ),
    };
  },
  // EZD-608: the load calc, unless one object is selected.
  inspector: (ctx) => {
    const ready = ctx.ready;
    if (ready === undefined || !mode(ctx)) return null;
    if ((ctx.own?.get('electrical') as ElectricalOwn | undefined)?.oneSelected === true) return null;
    const slot = ctx.page?.deviceSlot;
    return (
      <LazyLoadCalcInspector
        store={ready.session.store}
        projectDefaults={ctx.defaults}
        edit={
          ready.canEditModel && slot !== undefined ? { slot, paused: !ctx.mayEdit } : undefined
        }
      />
    );
  },
  statusStart: (ctx) =>
    ctx.ready === undefined || !mode(ctx) ? null : (
      // EZD-2118: the defaults carry the project's code edition.
      <LazyElectricalStatus store={ctx.ready.session.store} projectDefaults={ctx.defaults} />
    ),
  planLayer: (ctx) => (ctx.ready?.coarse === false ? deviceTools(ctx) : null),
  stateRow: (ctx) => (ctx.ready?.coarse === true ? deviceTools(ctx) : null),
};
