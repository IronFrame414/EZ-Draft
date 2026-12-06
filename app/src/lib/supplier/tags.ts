// EZD-917 (S12 Controls Tool: Tag, Tool: Link, Amber "Not in plan" tag, Plan card box click, Linked / flagged counts;
// S12 Validation "typed size (W x H x D)"; vault/build/assumptions/EZD-917.md Settled "Tag code validation", "Linking
// and status", "The ghost box for Not in plan", "Plan card", "Flagged in the tag list"): what the Supplier markup
// screen reads about tags and the plan card, shared by the server and the browser. Pure: no React, no DOM.

export type TagStatus = 'unlinked' | 'linked' | 'mismatch' | 'not_in_plan';

/** One cabinet tag: where it sits in its view (fractions 0..1 of the view), its code and its plan box. */
export type SupplierTag = {
  id: string;
  view: number;
  x: number;
  y: number;
  code: string;
  status: TagStatus;
  boxId: string | null;
};

export type PlanRow = 'base' | 'upper';

/** One member of a run in the plan card, in run inches: x along the run from its start, depth out from the wall. */
export type PlanBox = {
  id: string;
  code: string;
  row: PlanRow;
  // A cabinet box can take a tag; fillers, panels and the rest are drawn but cannot (S12 Plan card box click).
  isBox: boolean;
  // Appliance panels are drawn as "Appliance, not tagged" (board S12 legend).
  appliance: boolean;
  x: number;
  width: number;
  depth: number;
  // EZD-919 (S12 Data shown "Plan boxes: run, box index, code, W x D x H, finish, face"): for the linked box card and
  // the comparison table. Fillers and other members have no face layout.
  height?: number;
  faceLayout?: string | null;
  finish?: string | null;
};

// EZD-919 (S12 mismatch actions "Recompute run total vs wall length"; EZD-407 fit chip): the run's fit against its
// wall, as packages/geometry cabinetRunFit answers it. Null for a run off every wall.
export type PlanRunFit = {
  fits: boolean;
  total: number;
  wallLength: number;
  scribe: number;
  gap: number;
};

export type PlanRun = {
  id: string;
  name: string;
  wall: { from: number; to: number } | null;
  boxes: PlanBox[];
  fit?: PlanRunFit | null;
};

export type SupplierPlan = { runs: PlanRun[] };

/** A typed size "W x H x D" in inches, each part above 0 (x or × between, spaces allowed); null otherwise. */
export function parseTypedSize(text: string): { width: number; height: number; depth: number } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[x×X]\s*(\d+(?:\.\d+)?)\s*[x×X]\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const [width, height, depth] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!(width > 0 && height > 0 && depth > 0)) return null;
  return { width, height, depth };
}

/** Flagged = mismatch or not in plan (Settled "Flagged in the tag list"). */
export const isFlagged = (t: SupplierTag): boolean => t.status === 'mismatch' || t.status === 'not_in_plan';

/** The footer counts: tags linked (codes agree or not) and tags flagged. */
export function tagCounts(tags: readonly SupplierTag[]): { linked: number; flagged: number } {
  return {
    linked: tags.filter((t) => t.status === 'linked').length,
    flagged: tags.filter(isFlagged).length,
  };
}

// The row and width a code names: W codes are upper boxes; B, DB and SB base (EZD-915 parser rules). A typed size is
// a base box unless it is 12" deep or less (a wall box's depth, EZD-401).
export function codeShape(code: string): { row: PlanRow; width: number } | null {
  const c = code.trim().toUpperCase();
  const base = /^(SB|DB|B)([1-9]\d?)$/.exec(c);
  if (base) return { row: 'base', width: Number(base[2]) };
  const wall = /^W([1-9]\d?)([1-9]\d)?$/.exec(c);
  if (wall) return { row: 'upper', width: Number(wall[1]) };
  const size = parseTypedSize(code);
  if (size) return { row: size.depth <= 12 ? 'upper' : 'base', width: size.width };
  return null;
}

export type GhostBox = { runId: string; row: PlanRow; x: number; width: number; depth: number; code: string };

/**
 * Settled "The ghost box for Not in plan": a not-in-plan tag is drawn dashed at the plan position of the box linked to
 * the nearest tag in the same view whose box is in the same row (upper for W codes), sized by the code. Null when the
 * code has no size or no tag of that row is linked yet. Never written to the model.
 */
export function ghostBox(
  tag: SupplierTag,
  tags: readonly SupplierTag[],
  plan: SupplierPlan,
): GhostBox | null {
  if (tag.status !== 'not_in_plan') return null;
  const shape = codeShape(tag.code);
  if (shape === null) return null;
  const where = new Map<string, { run: PlanRun; box: PlanBox }>();
  for (const run of plan.runs) for (const box of run.boxes) where.set(box.id.toLowerCase(), { run, box });
  let best: { d: number; run: PlanRun; box: PlanBox } | null = null;
  for (const t of tags) {
    if (t.id === tag.id || t.view !== tag.view || t.boxId === null) continue;
    const hit = where.get(t.boxId.toLowerCase());
    if (hit === undefined || hit.box.row !== shape.row) continue;
    const d = Math.hypot(t.x - tag.x, t.y - tag.y);
    if (best === null || d < best.d) best = { d, ...hit };
  }
  if (best === null) return null;
  return {
    runId: best.run.id,
    row: shape.row,
    x: best.box.x,
    width: shape.width,
    depth: best.box.depth,
    code: tag.code,
  };
}

export type TagSelection = { tagId: string | null; boxId: string | null };

/**
 * The tag and box shown selected (AC-EZD-917-1 "A tag linked to a box highlights both"; S12 Tag row "Click selects the
 * tag in rendering, plan box"): a selected tag brings its box, a selected box brings the tag linked to it in the file.
 */
export function selectionOf(tags: readonly SupplierTag[], picked: TagSelection): TagSelection {
  if (picked.tagId !== null) {
    const tag = tags.find((t) => t.id === picked.tagId);
    if (tag !== undefined) return { tagId: tag.id, boxId: tag.boxId };
  }
  if (picked.boxId !== null) {
    const want = picked.boxId.toLowerCase();
    const tag = tags.find((t) => t.boxId !== null && t.boxId.toLowerCase() === want);
    return { tagId: tag?.id ?? null, boxId: picked.boxId };
  }
  return { tagId: null, boxId: null };
}

/** Each box's tag status in the file, by box id in lower case (the plan card's tint). */
export function boxStatuses(tags: readonly SupplierTag[]): Map<string, TagStatus> {
  const out = new Map<string, TagStatus>();
  for (const t of tags) if (t.boxId !== null) out.set(t.boxId.toLowerCase(), t.status);
  return out;
}

/**
 * Where a linked tag's box sits: its run's name and its place among the boxes of its row, fillers not counted (board
 * S12 "Back wall run · box 3" for SB36 after B15 and DW24), or null.
 */
export function boxPlace(plan: SupplierPlan, boxId: string | null): { run: string; n: number } | null {
  if (boxId === null) return null;
  const want = boxId.toLowerCase();
  for (const run of plan.runs) {
    const box = run.boxes.find((b) => b.id.toLowerCase() === want);
    if (box === undefined) continue;
    const row = run.boxes.filter((b) => b.isBox && b.row === box.row);
    return { run: run.name, n: row.indexOf(box) + 1 };
  }
  return null;
}

// EZD-918 (S12 Controls Tool: Read codes "AI reads codes and positions; results shown as suggested tags to confirm";
// Decisions 3 "they show as dashed suggested tags and each needs Confirm"; AC-EZD-918-1; vault/build/assumptions/
// EZD-918.md Settled "Where suggested tags live until Confirm"): one suggested tag of a Read codes job, never a tag
// until Confirm. `index` is its place in the job's result; `orderLineNo` the order report line it was matched to.
export type SuggestedTag = {
  index: number;
  x: number;
  y: number;
  code: string;
  orderLineNo: number | null;
};

/**
 * The Read codes state of a supplier file (GET /api/projects/[id]/supplier-tags/read-codes): no read yet, a read
 * running, a read that failed, or a finished read with its suggestions still to Confirm or Skip and how many it found.
 */
export type ReadCodesState =
  | { status: 'none' }
  | { status: 'running'; jobId: string }
  | { status: 'failed'; jobId: string }
  | { status: 'done'; jobId: string; found: number; suggestions: SuggestedTag[] };
