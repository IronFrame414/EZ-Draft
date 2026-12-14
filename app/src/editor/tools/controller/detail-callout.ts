// EZD-811: the Detail callout tool (detail-callout-tool.ts): a click on a bubble opens its detail; a click elsewhere
// places a bubble and a press, drag and lift draws a section line, each opening New detail on the detail page, which
// stores the callout with its detail. It never changes the model here. Opening a bubble needs no Edit model; placing
// needs editing on (Edit model and the lock).
// EZD-912 (S11 "Cut section / callout from reference"; vault/build/assumptions/EZD-912.md Settled "What 'from
// reference' means"): with the architect reference shown, the tool's points snap to its linework (EZD-902's endpoint,
// middle and nearest-on-line snaps, the same capture), and a section line or bubble whose first point is on the
// reference keeps a copy of the reference lines around it in the new detail (detail-reference-copy.ts, Q-0786).
import { appNavigate } from '../../../lib/nav/app-navigate';
import { detailCalloutDataSchema, type DetailCalloutData, type Point } from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { calloutHref, detailHref } from '../../details/detail-rail';
import {
  referenceCopyFor,
  stashReferenceCopy,
  withReferenceCopyKey,
} from '../../details/detail-reference-copy';
import { unplaceReferencePoint } from '../../plan/scene';
import {
  CALLOUT_HIT_IN,
  initialCalloutState,
  reduceCallout,
  type CalloutAsk,
  type CalloutInput,
  type CalloutToolState,
} from '../detail-callout-tool';
import { captureIn, EMPTY_FRAME, referenceSnap, type DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type DetailCalloutTool = { id: 'detail-callout'; state: CalloutToolState };

/** The open floor's detail callouts. */
function calloutsOf(c: DrawingCore): { id: string; data: DetailCalloutData }[] {
  const out: { id: string; data: DetailCalloutData }[] = [];
  for (const [id, v] of c.objects) {
    if (v.type !== 'detail_callout') continue;
    const parsed = detailCalloutDataSchema.safeParse(v.data);
    // EZD-2035: a section cut from an elevation lives on that elevation, not on the plan.
    if (
      parsed.success &&
      parsed.data.attributes.elevation === undefined &&
      parsed.data.level.toLowerCase() === c.level?.toLowerCase()
    )
      out.push({ id, data: parsed.data });
  }
  return out;
}

function hrefOf(projectId: string, level: string, ask: CalloutAsk, reference: string | null): string {
  if (ask.kind === 'open') return detailHref(projectId, ask.detailId);
  const href =
    ask.kind === 'bubble'
      ? calloutHref(projectId, { kind: 'bubble', points: [ask.at], level })
      : calloutHref(projectId, { kind: 'section', points: [ask.a, ask.b], level });
  return withReferenceCopyKey(href, reference);
}

/** EZD-912: a point snapped to the shown reference's linework (endpoint, then middle, then nearest on a line). */
export function snapToReference(c: DrawingCore, p: Point): Point {
  const index = referenceSnap(c);
  if (index === null) return p;
  const k = index.candidates(p, captureIn(c), { endpoints: true, midpoints: true, faces: true });
  const best = k.endpoint ?? k.midpoint ?? k.nearest;
  return best === null ? p : { x: best.point.x, y: best.point.y };
}

/** EZD-912: the kept copy's key for a bubble or section placed on the reference; null otherwise. */
function referenceKey(c: DrawingCore, ask: CalloutAsk): string | null {
  if (ask.kind === 'open') return null;
  // EZD-903: the reference's alignment, undone for the clip.
  const copy = referenceCopyFor(ask, referenceSnap(c), captureIn(c), CALLOUT_HIT_IN, unplaceReferencePoint);
  return copy === null ? null : stashReferenceCopy(copy);
}

/** The plan page's own project (/projects/<id>) and the browser's navigation. */
function pageTarget(): { projectId: string; open: (href: string) => void } | null {
  if (typeof window === 'undefined') return null;
  const m = /^\/projects\/([^/?#]+)/.exec(window.location.pathname);
  return m === null
    ? null
    : { projectId: decodeURIComponent(m[1]!), open: appNavigate };
}

function onCalloutPointer(c: DrawingCore, event: PlanPointerEvent): void {
  const kind = event.kind;
  const i: CalloutInput | null =
    kind === 'down' || kind === 'up'
      ? { type: kind, at: snapToReference(c, event.model), screen: event.screen }
      : kind === 'move'
        ? { type: 'move', at: snapToReference(c, event.model) }
        : kind === 'cancel'
          ? { type: 'cancel' }
          : null;
  if (i !== null) calloutInput(c, i);
}

function calloutInput(c: DrawingCore, i: CalloutInput): void {
  const t = c.tool;
  const level = c.level;
  if (t === null || t.id !== 'detail-callout' || level === null) return;
  const step = reduceCallout(t.state, i, {
    callouts: calloutsOf(c),
    canPlace: c.enabled && c.deps.viewer.canEdit,
  });
  if (step.exit) {
    c.selectTool(null);
    return;
  }
  c.tool = { id: 'detail-callout', state: step.state };
  const target = c.deps.detailCallout ?? pageTarget();
  if (step.ask !== null && target !== null)
    target.open(hrefOf(target.projectId, level, step.ask, referenceKey(c, step.ask)));
  c.emitFrame();
}

export const detailCalloutDriver: ToolDriver<DetailCalloutTool> = {
  viewOnly: true,
  pointerWithoutEdit: true,
  init: () => initialCalloutState(),
  pointer: (c, _t, event) => onCalloutPointer(c, event),
  // The section line from its press to the pointer while the press is down.
  frame(_c, t) {
    const press = t.state.press;
    return { ...EMPTY_FRAME, from: press?.at ?? null, to: press === null ? null : t.state.at, opening: null };
  },
  escape(c) {
    calloutInput(c, { type: 'escape' });
  },
  floorSwitch(c) {
    c.tool = { id: 'detail-callout', state: initialCalloutState() };
  },
};
