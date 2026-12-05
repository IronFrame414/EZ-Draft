// EZD-811: the Detail callout tool (detail-callout-tool.ts): a click on a bubble opens its detail; a click elsewhere
// places a bubble and a press, drag and lift draws a section line, each opening New detail on the detail page, which
// stores the callout with its detail. It never changes the model here. Opening a bubble needs no Edit model; placing
// needs editing on (Edit model and the lock).
import { detailCalloutDataSchema, type DetailCalloutData } from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { calloutHref, detailHref } from '../../details/detail-rail';
import {
  initialCalloutState,
  reduceCallout,
  type CalloutAsk,
  type CalloutInput,
  type CalloutToolState,
} from '../detail-callout-tool';
import { EMPTY_FRAME, type DrawingCore } from './core';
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

function hrefOf(projectId: string, level: string, ask: CalloutAsk): string {
  if (ask.kind === 'open') return detailHref(projectId, ask.detailId);
  if (ask.kind === 'bubble') return calloutHref(projectId, { kind: 'bubble', points: [ask.at], level });
  return calloutHref(projectId, { kind: 'section', points: [ask.a, ask.b], level });
}

/** The plan page's own project (/projects/<id>) and the browser's navigation. */
function pageTarget(): { projectId: string; open: (href: string) => void } | null {
  if (typeof window === 'undefined') return null;
  const m = /^\/projects\/([^/?#]+)/.exec(window.location.pathname);
  return m === null
    ? null
    : { projectId: decodeURIComponent(m[1]!), open: (href) => window.location.assign(href) };
}

function onCalloutPointer(c: DrawingCore, event: PlanPointerEvent): void {
  const kind = event.kind;
  const i: CalloutInput | null =
    kind === 'down' || kind === 'up'
      ? { type: kind, at: event.model, screen: event.screen }
      : kind === 'move'
        ? { type: 'move', at: event.model }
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
  if (step.ask !== null && target !== null) target.open(hrefOf(target.projectId, level, step.ask));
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
