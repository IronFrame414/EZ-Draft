// EZD-811 (S10 Entry points "Tapping a detail callout bubble on a plan, elevation or sheet opens the detail";
// vault/build/assumptions/EZD-811.md Settled "Sheet callouts": "A click on a detail's title bubble or an EZD-704
// callout naming it opens the detail"): which detail a sheet click opens. A placed detail is drawn on its sheet inside
// `<g data-detail-id>` (workers/sheet-job.ts), so a click on its drawing or title bubble names it. An EZD-704 callout
// names the detail whose number is its label and which is placed on its target sheet. Pure.
import type { Objects } from '../../editor/model/patches';

export function detailNamedBy(
  objects: Objects,
  callout: { label: string; target: string },
): string | null {
  const label = callout.label.trim();
  if (!/^\d+$/.test(label)) return null;
  const number = Number(label);
  for (const [id, v] of objects) {
    if (v.type !== 'detail') continue;
    const d = v.data as { number?: unknown; placement?: { sheet?: unknown } | null };
    if (d.number === number && d.placement != null && d.placement.sheet === callout.target) return id;
  }
  return null;
}

/**
 * EZD-2035 (AC-EZD-2035-3 "clicking it opens the detail"): the detail a model detail callout links to (a section
 * callout drawn on an elevation view carries its object id), or null when the id is no callout.
 */
export function detailOfCallout(objects: Objects, objectId: string): string | null {
  const key = objectId.toLowerCase();
  for (const [id, v] of objects) {
    if (id.toLowerCase() !== key || v.type !== 'detail_callout') continue;
    const detailId = (v.data as { attributes?: { detailId?: unknown } }).attributes?.detailId;
    return typeof detailId === 'string' ? detailId : null;
  }
  return null;
}

/**
 * The placed detail a click at (clientX, clientY) lands on: the `data-detail-id` group the press target is in, else
 * the group whose box on screen holds the point (a title bubble or a line is drawn as a thin stroke, so a click
 * between strokes still opens it). Null when none.
 */
export function detailAt(
  root: ParentNode | null,
  target: EventTarget | null,
  clientX: number,
  clientY: number,
): string | null {
  const el = (target as Element | null)?.closest?.('[data-detail-id]');
  if (el != null) return el.getAttribute('data-detail-id');
  if (root === null) return null;
  for (const g of root.querySelectorAll('[data-detail-id]')) {
    const r = g.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom)
      return g.getAttribute('data-detail-id');
  }
  return null;
}
