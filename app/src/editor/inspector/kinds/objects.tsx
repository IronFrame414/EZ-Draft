'use client';
// EZD-213a/b/c (editor plan 2.5 "otherwise wall / opening / bulk ... with CeilingFlags"): the last kind, shown when no
// kind before it names the selection. Nothing selected is the empty inspector (EZD-214). EZD-515: one other hosted
// ceiling item alone (detector, low voltage, access panel, register) shows its flag above its inspector (S05
// Validation "Hosted ceiling item left off any ceiling surface: red flag"; Q-0630 "the words show in the inspector
// on click"). EZD-1915: moved out of InspectorPanel.tsx unchanged; InspectorPanel.tsx re-exports InspectorContent.
// EZD-2044: one shower head or handle alone shows its height (and its "Not on a wall" flag) above it the same way.
// EZD-630: one electric utility point alone shows its Circuit and GFCI/AFCI above it the same way.
// EZD-652: one glass block wall or one window alone shows its glass block fields (Infill, Code) below it.
// EZD-661: one floor drain alone shows its Code fields (outlet size, removable strainer, trap seal protection) below it.
// EZD-666: one microwave or wall oven alone shows its Width, Depth, Mount (microwave) and Connection below it.
import type { ReactElement } from 'react';
import { InspectorEmpty } from '../InspectorEmpty';
import { BulkPanel } from './BulkPanel';
import { CeilingFlags } from './DevicePanel';
import { OpeningPanel } from './OpeningPanel';
import type { InspectorContentProps, InspectorKind, InspectorKindProps } from './types';
import { ElectricPointSection } from './electric-point';
import { FloorDrainSection } from './floor-drain';
import { GlassBlockSection } from './glass-block';
import { MicrowaveOvenSection } from './microwave-oven';
import { WallFixtureSection } from './wall-fixture';
import { WallPanel } from './WallPanel';

export function InspectorContent(props: InspectorContentProps): ReactElement {
  const { view } = props;
  if (view.kind === 'empty') return <InspectorEmpty coarse={props.coarse} />;
  if (view.kind === 'wall') return <WallPanel {...props} view={view} />;
  if (view.kind === 'opening') return <OpeningPanel {...props} view={view} />;
  return <BulkPanel {...props} view={view} />;
}

function Panel({ ctx, content }: InspectorKindProps) {
  const shown = <InspectorContent key={ctx.idsKey} {...content} />;
  if (ctx.ids.length !== 1) return shown;
  return (
    <>
      <CeilingFlags
        objects={ctx.objects}
        id={ctx.ids[0]!}
        canEdit={ctx.canEdit}
        fanClearance={ctx.fanClearance}
      />
      <WallFixtureSection ctx={ctx} id={ctx.ids[0]!} />
      <ElectricPointSection ctx={ctx} id={ctx.ids[0]!} />
      {shown}
      <MicrowaveOvenSection ctx={ctx} id={ctx.ids[0]!} />
      <GlassBlockSection ctx={ctx} id={ctx.ids[0]!} />
      <FloorDrainSection ctx={ctx} id={ctx.ids[0]!} />
    </>
  );
}

export const kind: InspectorKind = {
  id: 'wall_opening_bulk',
  order: 80,
  // Always shown when reached: the selection's wall, opening or bulk view, or the empty inspector.
  match: (ctx) => ctx.idsKey,
  Panel,
};
