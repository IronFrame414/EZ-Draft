'use client';
// EZD-2035 (Q-0914 "B"; AC-EZD-2035-1 "On the cabinet run elevation ... the Detail callout tool draws a section line; a
// two-point line opens New detail with Cut from model chosen, as the plan cut does (EZD-811). Cutting needs Edit model
// and the edit lock"; AC-EZD-2035-3 "The elevation keeps a section callout linked to the new detail, '{n}' before
// placement and '{n} / {sheet}' after; clicking it opens the detail, read-only where editing is not allowed";
// vault/build/assumptions/EZD-2035.md): the Detail callout tool on the cabinet run elevation.
// - With the tool on (the rail's Detail button or X while the Cabinets tool is on; editor/details/elevation-section.ts)
//   a press, drag and lift on the elevation draws a vertical section line at the press, and opens New detail with
//   Cut from model chosen; the detail page stores the callout with its detail (EZD-811's way).
// - The elevation draws the section callouts cut from its wall face: the line, and the bubble on its first point.
//   A click on a bubble opens its detail for anyone (the detail page is read-only where editing is not allowed).
import { appNavigate } from '../../lib/nav/app-navigate';
import { useMemo, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import type { ModelObject } from '@ezdraft/geometry';
import {
  CALLOUT_RADIUS_PAPER_IN,
  calloutLabelOf,
  detailCalloutText,
  isElevationCalloutOf,
} from '@ezdraft/geometry/detail';
import { calloutHref, detailHref } from '../../editor/details/detail-rail';
import type { CabinetView } from '../../editor/cabinets/cabinet-view';

/** A press that moves less than this (screen px) before its lift is a click, as the plan tool (EZD-811). */
export const SECTION_DRAG_PX = 6;
/** The bubble's radius on the elevation: its 1/4" paper radius at the elevations' 1/2" = 1'-0" (09h), in inches. */
export const SECTION_BUBBLE_IN = CALLOUT_RADIUS_PAPER_IN * 24;

/** A section callout on this elevation, in the run's x (inches along the run) and heights above the floor. */
export type ShownSection = { id: string; detailId: string; x: number; from: number; to: number; label: string };

export type CabinetSectionProps = {
  /** The Detail callout tool is on over the elevation. */
  armed: boolean;
  /** Edit model and the lock: a drawn line opens New detail. */
  canCut: boolean;
  callouts: ShownSection[];
  /** A vertical section at `x` along the run from height `from` to `to`. */
  onCut: (x: number, from: number, to: number) => void;
  onOpen: (detailId: string) => void;
};

/** The project of the editor page (/projects/<id>), or null outside it. */
function pageProject(): string | null {
  if (typeof window === 'undefined') return null;
  const m = /^\/projects\/([^/?#]+)/.exec(window.location.pathname);
  return m === null ? null : decodeURIComponent(m[1]!);
}

/** The section callouts of the run's wall face, in the run's frame. */
export function shownSections(view: CabinetView, objects: readonly ModelObject[]): ShownSection[] {
  const face = view.layout.face;
  if (face === null) return [];
  const details = new Map(objects.filter((o) => o.type === 'detail').map((o) => [o.id.toLowerCase(), o.data]));
  const out: ShownSection[] = [];
  for (const o of objects) {
    if (o.type !== 'detail_callout' || !isElevationCalloutOf(o.data, face)) continue;
    const [a, b] = o.data.geometry.points;
    if (a === undefined || b === undefined) continue;
    const detailId = o.data.attributes.detailId;
    out.push({
      id: o.id,
      detailId,
      x: face.offset + face.along * a.x,
      from: a.y,
      to: b.y,
      label: detailCalloutText(calloutLabelOf(details.get(detailId.toLowerCase()))),
    });
  }
  return out;
}

/** The section tool's handlers for the run screen: a cut opens New detail, a bubble its detail. */
export function useCabinetSection(
  view: CabinetView | null,
  objects: readonly ModelObject[],
  armed: boolean,
  canCut: boolean,
  open: (href: string) => void = appNavigate,
): CabinetSectionProps | undefined {
  return useMemo(() => {
    if (view === null) return undefined;
    const face = view.layout.face;
    const level = view.run.data.level;
    return {
      armed,
      canCut: canCut && face !== null,
      callouts: shownSections(view, objects),
      onCut: (x, from, to) => {
        const project = pageProject();
        if (face === null || project === null || !canCut) return;
        const s = (x - face.offset) / face.along;
        open(
          calloutHref(project, {
            kind: 'section',
            points: [
              { x: s, y: from },
              { x: s, y: to },
            ],
            level,
            elevation: { wallId: face.wallId, side: face.side },
          }),
        );
      },
      onOpen: (detailId) => {
        const project = pageProject();
        if (project !== null) open(detailHref(project, detailId));
      },
    };
  }, [view, objects, armed, canCut, open]);
}

type Press = { x: number; y: number; clientX: number; clientY: number; pointer: number };

/**
 * Inside the run drawing's SVG: the section callouts and, with the tool on, a catch over the elevation that turns a
 * press, drag and lift into a vertical section line (the catch holds the pointer while it is down). `yAt` gives the
 * drawing's y of a height; `toPoint` a pointer's drawing point.
 */
export function ElevationSectionLayer({
  section,
  left,
  width,
  top,
  floorY,
  yAt,
  toPoint,
}: {
  section: CabinetSectionProps;
  left: number;
  width: number;
  top: number;
  floorY: number;
  yAt: (h: number) => number;
  toPoint: (e: { clientX: number; clientY: number }) => { x: number; y: number };
}): ReactElement {
  const [press, setPress] = useState<Press | null>(null);
  const [to, setTo] = useState<number | null>(null);
  const r = SECTION_BUBBLE_IN;
  const heightOf = (y: number) => Math.max(0, yAt(0) - y);
  const end = (e: ReactPointerEvent) => {
    const p = press;
    setPress(null);
    setTo(null);
    if (p === null || e.pointerId !== p.pointer) return;
    e.stopPropagation();
    if (Math.hypot(e.clientX - p.clientX, e.clientY - p.clientY) < SECTION_DRAG_PX) return;
    section.onCut(p.x, heightOf(p.y), heightOf(toPoint(e).y));
  };
  return (
    <g data-testid="cabinet-sections">
      {/* Under the bubbles, so a click on a bubble still opens its detail while the tool is on. */}
      {section.armed ? (
        <rect
          data-testid="cabinet-section-catch"
          x={left}
          y={top}
          width={width}
          height={Math.max(floorY - top, 0)}
          fill="transparent"
          style={{ cursor: section.canCut ? 'crosshair' : 'default' }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            if (e.button !== 0 || !section.canCut) return;
            e.stopPropagation();
            const p = toPoint(e);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // A pointer that already ended cannot be captured.
            }
            setPress({ x: p.x, y: p.y, clientX: e.clientX, clientY: e.clientY, pointer: e.pointerId });
            setTo(p.y);
          }}
          onPointerMove={(e) => {
            if (press === null || e.pointerId !== press.pointer) return;
            e.stopPropagation();
            setTo(toPoint(e).y);
          }}
          onPointerUp={end}
          onPointerCancel={() => {
            setPress(null);
            setTo(null);
          }}
        />
      ) : null}
      {section.callouts.map((c) => {
        const y0 = yAt(c.from);
        const y1 = yAt(c.to);
        const dir = y1 >= y0 ? 1 : -1;
        const [number, sheet] = c.label.split(' / ');
        return (
          <g
            key={c.id}
            data-testid="cabinet-section-callout"
            data-detail-id={c.detailId}
            data-label={c.label}
            stroke="currentColor"
            fill="none"
            strokeWidth={0.35}
          >
            {Math.abs(y1 - y0) > r ? <line x1={c.x} y1={y0 + dir * r} x2={c.x} y2={y1} /> : null}
            <g
              role="button"
              aria-label={c.label}
              style={{ cursor: 'pointer' }}
              data-testid="cabinet-section-bubble"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                section.onOpen(c.detailId);
              }}
            >
              <circle cx={c.x} cy={y0} r={r} fill="white" />
              <line x1={c.x - r} y1={y0} x2={c.x + r} y2={y0} />
              <text x={c.x} y={y0 - r / 2} fontSize={r * 0.7} textAnchor="middle" dominantBaseline="central" stroke="none" fill="currentColor">
                {number}
              </text>
              {sheet !== undefined ? (
                <text x={c.x} y={y0 + r / 2} fontSize={r * 0.55} textAnchor="middle" dominantBaseline="central" stroke="none" fill="currentColor">
                  {sheet}
                </text>
              ) : null}
            </g>
          </g>
        );
      })}
      {press !== null && to !== null ? (
        <line
          data-testid="cabinet-section-draft"
          x1={press.x}
          y1={press.y}
          x2={press.x}
          y2={to}
          stroke="currentColor"
          strokeWidth={0.35}
          strokeDasharray="2 1"
          pointerEvents="none"
        />
      ) : null}
    </g>
  );
}
