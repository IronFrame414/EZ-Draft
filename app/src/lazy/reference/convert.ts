// EZD-906 (S11 Convert layer, Convert all, Tool: Convert; vault/build/assumptions/EZD-906.md Settled "What a layer can
// convert to", "Convert all and Convert none", "Convert tool", "How a conversion starts"): the browser side of a
// reference conversion, without React. The conversion runs on the server (the browser never parses the DXF): this
// posts the chosen layers or picked records to the convert route and answers Import review's address for the job.
// - Roles are the detector's four (walls, doors, windows, rooms); a layer starts with the role its name suggests.
// - Picks are record indexes in each layer's model-space buffer, sent as inclusive ranges.
// - "Convert all" takes every layer whose name suggests a role and is not converted yet.
import { appNavigate } from '../../lib/nav/app-navigate';
import {
  guessLayerRole,
  suggestsRole,
  type DxfLayerChoice,
  type DxfLayerRole,
} from '../../lib/imports/dxf-layers';

export type ConvertPick = { layer: string; role: DxfLayerRole; ranges: Array<[number, number]> };
export type ConvertBody = { layers: DxfLayerChoice[]; picks: ConvertPick[] };

/** Given only with Edit model. `may`: not view only now. `start` sends to Import review (or throws). */
export type ReferenceConvert = { may: boolean; start: (body: ConvertBody) => Promise<void> };

/** The Convert tool's picks: by layer, each record with its segments (x0 y0 x1 y1, the file's inches) to highlight. */
export type ConvertPicks = ReadonlyMap<string, ReadonlyMap<number, readonly number[]>>;

/**
 * Adds what a click or a box picked. A click (`toggle`) on a record already picked drops it; a box adds every record
 * in it. Hits without a record index (a layer that keeps none) are skipped.
 */
export function addPicks(
  prev: ConvertPicks,
  hits: ReadonlyArray<{ layer: string; record?: number; segments: readonly number[] }>,
  toggle: boolean,
): ConvertPicks {
  const next = new Map([...prev].map(([layer, m]) => [layer, new Map(m)]));
  for (const h of hits) {
    if (h.record === undefined) continue;
    const m = next.get(h.layer) ?? new Map<number, readonly number[]>();
    if (toggle && m.has(h.record)) m.delete(h.record);
    else m.set(h.record, h.segments);
    if (m.size === 0) next.delete(h.layer);
    else next.set(h.layer, m);
  }
  return next;
}

/** How many entities are picked. */
export const pickedCount = (picks: ConvertPicks): number =>
  [...picks.values()].reduce((n, m) => n + m.size, 0);

/** Compresses record indexes into sorted inclusive ranges. */
export function toRanges(indices: Iterable<number>): Array<[number, number]> {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const out: Array<[number, number]> = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i === last[1] + 1) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

/** Picked records by layer to the route's picks; each layer takes the role its name suggests. */
export function picksBody(
  picked: ReadonlyMap<string, { size: number; keys(): Iterable<number> }>,
): ConvertBody {
  const picks: ConvertPick[] = [];
  for (const [layer, records] of picked) {
    if (records.size === 0) continue;
    picks.push({ layer, role: guessLayerRole(layer), ranges: toRanges(records.keys()) });
  }
  return { layers: [], picks };
}

/** Convert all: every layer not converted yet whose name suggests a role, with that role. */
export function convertAllLayers(
  layers: ReadonlyArray<{ name: string; converted: boolean }>,
): DxfLayerChoice[] {
  return layers
    .filter((l) => !l.converted && suggestsRole(l.name))
    .map((l) => ({ name: l.name, role: guessLayerRole(l.name) }));
}

/** Import review of one import (EZD-307's address). */
export const importReviewPath = (projectId: string, jobId: string): string =>
  `/projects/${projectId}/import/${jobId}`;

export class ConvertFailed extends Error {
  constructor(readonly status: number) {
    super(`convert_failed_${status}`);
    this.name = 'ConvertFailed';
  }
}

/** Starts the conversion; answers the import job's id. */
export async function startConvert(
  projectId: string,
  referenceId: string,
  body: ConvertBody,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const res = await fetcher(`/api/projects/${projectId}/references/${referenceId}/convert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  if (res.status !== 202) throw new ConvertFailed(res.status);
  const json = (await res.json()) as { jobId?: unknown };
  if (typeof json.jobId !== 'string') throw new ConvertFailed(res.status);
  return json.jobId;
}

/**
 * What the panel and the tool bar are given: from the editor, whether the viewer may edit now (only with Edit model;
 * null or absent without it), so the editor's first download builds nothing; a ready conversion in tests.
 */
export type ConvertProp = ReferenceConvert | boolean | null | undefined;

/** The conversion a ConvertProp stands for (null: no Convert). */
export function asConvert(
  c: ConvertProp,
  projectId: string | undefined,
  view: { get(): { referenceId: string | null } },
): ReferenceConvert | null {
  if (c === null || c === undefined) return null;
  if (typeof c !== 'boolean') return c;
  return projectId === undefined ? null : referenceConvert(projectId, view, c);
}

/**
 * The panel's and the Convert tool's conversion of the reference the view shows: on 202 the browser goes to Import
 * review; a refusal throws (the caller shows the failed line).
 */
export function referenceConvert(
  projectId: string,
  view: { get(): { referenceId: string | null } },
  may: boolean,
  go: (href: string) => void = appNavigate,
): ReferenceConvert {
  return {
    may,
    async start(body) {
      const referenceId = view.get().referenceId;
      if (referenceId === null) throw new ConvertFailed(0);
      const jobId = await startConvert(projectId, referenceId, body);
      go(importReviewPath(projectId, jobId));
    },
  };
}
