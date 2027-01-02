// EZD-229 (Q-0704 03-data-model row 2; AC-EZD-229-1, -2, -4; 09q Transitions; vault/build/assumptions.md EZD-229):
// the plan marks of the existing details and of the derived floor transitions, passed to buildDrawingList as
// `options.extraItems` by the plan controller once the room-fields lazy module loads (11 Budgets; EZD-120c B11). Pure.
// EZD-708a: the existing details' and devices' marks are editor/ceiling/detail-marks.ts (shared with the RCP sheet).
// EZD-743 (AC-EZD-743-1; vault/build/assumptions/EZD-743.md Settled "Duct run data, drawing and wording"): the duct
// runs, each a double line at the duct's plan width in the hidden-line weight, with its size label centred on its
// longest segment (`ductRunItems`).
// EZD-811 (Settled "Plan bubble data"): the plan's detail callouts (@ezdraft/geometry/detail), each reading its
// detail's number and sheet from the model (`opts.circuits.all`, the whole model the plan passes), at the plan's
// 1/4" = 1'-0" sheet scale, where the tool's bubble hit size is taken (detail-callout-tool.ts CALLOUT_HIT_IN).
import {
  DRAWING_FONTS,
  measureTextPt,
  type DrawingItem,
  type ModelObject,
} from '@ezdraft/geometry';
import { detailCalloutPlanItems } from '@ezdraft/geometry/detail';
import { planAnnotation } from '../../editor/plan/batches';
import { circuitItems, type CircuitDrawOpts } from '../../editor/electrical/circuit-drawing';
import { switchLegItems } from '../../editor/electrical/switch-legs';
import { roomTransitions } from '../../editor/layers/floor-transitions';
import { DETECTOR_RADIUS_IN, FAN_RADIUS_IN, existingDetailItems } from '../../editor/ceiling/detail-marks';
// EZD-738: the duct runs' drawing moved to editor/mechanical/duct-drawing.ts (EZD-3091 removed the M1.0 sheet).
import { ductRunItems } from '../../editor/mechanical/duct-drawing';

export { ductRunItems } from '../../editor/mechanical/duct-drawing';

export * from '../../editor/ceiling/detail-marks';

// EZD-662 (AC-EZD-662-3; 11 Budgets; EZD-120c B11): the valves' marks and tags, which the plan adds to these details at
// its annotation scale, so their code is not in the editor's first download.
export { valvePlanItems } from '@ezdraft/geometry';

// A transition is a line on the rooms layer (so the Rooms eye hides it) with its level step as text at its middle,
// along the line. Its items carry the first room's id: transitions are not model objects.
export function transitionItems(
  objects: readonly ModelObject[],
  level: string,
  textPt: number,
): DrawingItem[] {
  const out: DrawingItem[] = [];
  const font = DRAWING_FONTS['dm-mono-400'];
  for (const t of roomTransitions(objects, level)) {
    const base = { layer: 'rooms' as const, objectId: t.roomIds[0] };
    out.push({ ...base, kind: 'line', role: 'beyond', from: t.from, to: t.to });
    if (t.label === null) continue;
    let rotationDeg = (Math.atan2(t.to.y - t.from.y, t.to.x - t.from.x) * 180) / Math.PI;
    if (rotationDeg <= -90) rotationDeg += 180;
    else if (rotationDeg > 90) rotationDeg -= 180;
    out.push({
      ...base,
      kind: 'text',
      text: t.label,
      font: 'dm-mono-400',
      sizePt: textPt,
      widthPt: measureTextPt(font, t.label, textPt),
      at: { x: (t.from.x + t.to.x) / 2, y: (t.from.y + t.to.y) / 2 },
      rotationDeg,
      align: 'center',
    });
  }
  return out;
}

// Both, as the plan's `extraItems`.
// EZD-603: `opts.heightNotes` is the left panel's Height notes switch (on when absent).
// EZD-604: `opts.circuits` adds the circuit tags, lines and home runs (circuit-drawing.ts); none when absent.
// EZD-605: with its `switchLegs` on, the switch legs too (switch-legs.ts).
export function planDetailItems(
  objects: readonly ModelObject[],
  level: string,
  textPt: number,
  opts: {
    heightNotes?: boolean;
    circuits?: Omit<CircuitDrawOpts, 'radiusOf'>;
  } = {},
): DrawingItem[] {
  return [
    ...existingDetailItems(objects, textPt, opts),
    ...ductRunItems(objects, level, textPt),
    ...transitionItems(objects, level, textPt),
    ...detailCalloutPlanItems(objects, (id) => opts.circuits?.all.get(id)?.data, planAnnotation(0.25)),
    ...(opts.circuits === undefined
      ? []
      : circuitItems(objects, textPt, { ...opts.circuits, radiusOf: deviceRadius })),
    // EZD-605: the switch legs, dashed, while the Switch legs chip is on.
    ...(opts.circuits?.switchLegs === true
      ? switchLegItems(objects, opts.circuits.all, deviceRadius)
      : []),
  ];
}

// EZD-604: the radius of a device's symbol, as drawn above.
export const deviceRadius = (kind: string): number =>
  kind === 'ceiling_fan' ? FAN_RADIUS_IN : DETECTOR_RADIUS_IN;
