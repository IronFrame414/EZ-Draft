// EZD-716 (S13 Controls "Issue checklist row: Shows gate or warning status with detail; link (Review / Open) to fix.
// Green check, amber warning, red gate"; S13 Validation "Issue gates (Round 12): code check reviewed (warnings fixed or
// noted), no red/orphan flags (e.g. "not on a wall"), title block complete"; phase-07 EZD-716 row; Q-0205; Q-0234;
// AC-EZD-716-1 "An orphan 'Not on a wall' flag blocks Issue"): the issue checklist. Pure: the browser shows it and the
// server (server/sheets/issue-checklist.ts) works it out, so the Issue step (EZD-717) refuses with the same answer.
// - orphanFlags: the model's red flags. An opening with no host wall, or whose host wall is gone or no longer under
//   it, is "Not on a wall" (as the inspector and the plan drawing read it); a cabinet run off its host wall
//   (cabinetRunHostProblem, EZD-410); a hosted ceiling item off every ceiling (offCeilingIds, EZD-515).
// - issueChecklist: the rows in board order and whether Issue is blocked (any red gate).
// EZD-724 (S13 Decision 3; 13a #10 "'All dimensions typed' ... means some dimensions still come from a scan or scaled
// PDF rather than typed or laser entry. The user can dismiss it with one click, and it clears when the set is issued";
// AC-EZD-724-1, -2; vault/build/assumptions/EZD-724.md): the "All dimensions typed" warning row.
// - drawnOnlyDimensions: the model's dimensions whose value is read off a scan or scaled PDF: no typed override and
//   measuring a wall whose length came from one (the wall's lengthSource, written by an import and removed when the
//   length is typed).
// - The row shows while a drawn-only dimension is not in the permit set's acknowledgedDimensions (Dismiss stores the
//   ones shown; Issue adds the ones still shown), amber, never a gate.
// EZD-727 (S15c Minimum scale check "The issue checklist warns when a viewport is below it", Max file size "issue warns
// when it cannot be [split]"; Q-0771; vault/build/assumptions/EZD-727.md): the "Plan scale" row lists each plan
// viewport of the permit set below the submittal profile's minimum, and the "File size" row each file of the set's
// latest export over the profile's max file size that could not be split (one sheet over it). Both amber, never a
// gate, shown only when they warn, after the board's rows.
import {
  cabinetRunHostProblem,
  offCeilingIds,
  openingOnWall,
  type ModelObject,
  type SheetSetData,
  type WallObject,
} from '@ezdraft/geometry';
import type { TitleBlockField } from '../title-block/title-block';
import { ELECTRICAL_PLAN_SHEET, FINISH_RENDERS_SHEET, electricalStep } from './sheet-set';
import type { BelowScale, FileSizeWarning } from '../submittal-profiles/enforcement';
import type { SheetSize, ViewportScale } from '@ezdraft/geometry';

export type OrphanFlagKind = 'not_on_wall' | 'off_ceiling';
export type OrphanFlag = { objectId: string; kind: OrphanFlagKind };

const lower = (s: string) => s.toLowerCase();

export function orphanFlags(objects: readonly ModelObject[]): OrphanFlag[] {
  const walls = new Map<string, WallObject>();
  for (const o of objects) if (o.type === 'wall') walls.set(lower(o.id), o);
  const out: OrphanFlag[] = [];
  for (const o of objects) {
    if (o.type === 'opening') {
      const hostId = o.data.geometry.hostWallId;
      const host = hostId === null ? undefined : walls.get(lower(hostId));
      if (host === undefined || !openingOnWall(o, host)) out.push({ objectId: o.id, kind: 'not_on_wall' });
    } else if (o.type === 'cabinet_run') {
      if (cabinetRunHostProblem(o, objects) !== null) out.push({ objectId: o.id, kind: 'not_on_wall' });
    }
  }
  for (const id of offCeilingIds(objects)) out.push({ objectId: id, kind: 'off_ceiling' });
  return out;
}

// Q-0205: an "Engineer required" warning stays on the checklist until "Engineer letter on file" is ticked.
export function engineerLettersMissing(objects: readonly ModelObject[]): number {
  return objects.filter((o) => o.type === 'engineer_note' && !o.data.attributes.letterOnFile).length;
}

// The drawn-only dimensions, by id, sorted. Auto dimensions measure rooms and floors, not one wall, and are left out.
// Reads plain stored data (not parsed objects), so the Sheets screen can run it on the live model at each change.
type Plain = { readonly id: string; readonly type: string; readonly data: unknown };
type PlainWall = { attributes?: { lengthSource?: unknown } };
type PlainDimension = {
  geometry?: { kind?: unknown; wallId?: unknown; wallIds?: unknown };
  attributes?: { override?: unknown };
};

export function drawnOnlyDimensions(objects: Iterable<Plain>): string[] {
  const scaled = new Set<string>();
  const dims: Plain[] = [];
  for (const o of objects) {
    if (o.type === 'wall') {
      const src = (o.data as PlainWall | null)?.attributes?.lengthSource;
      if (src === 'scan' || src === 'pdf') scaled.add(lower(o.id));
    } else if (o.type === 'dimension') dims.push(o);
  }
  if (scaled.size === 0) return [];
  const out: string[] = [];
  for (const o of dims) {
    const d = o.data as PlainDimension | null;
    if (d?.attributes?.override !== null) continue;
    const g = d.geometry;
    const walls = g?.kind === 'wall_face' ? [g.wallId] : g?.kind === 'walls' && Array.isArray(g.wallIds) ? g.wallIds : [];
    if (walls.some((w) => typeof w === 'string' && scaled.has(lower(w)))) out.push(o.id);
  }
  return out.sort();
}

// The permit set object the model holds (the lowest id, as the set selector reads it), or null while it is the
// unchanged default.
export function livePermitSet(objects: readonly ModelObject[]): { id: string; data: SheetSetData } | null {
  let hit: { id: string; data: SheetSetData } | null = null;
  for (const o of objects)
    if (o.type === 'sheet_set' && o.data.kind === 'permit' && (hit === null || o.id < hit.id))
      hit = { id: o.id, data: o.data };
  return hit;
}

export type DimensionFacts = {
  // The drawn-only dimensions, sorted.
  drawnOnly: readonly string[];
  // The permit set's acknowledgedDimensions.
  acknowledged: readonly string[];
};

// The drawn-only dimensions the warning shows: those the set has not acknowledged.
export function unacknowledgedDimensions(f: DimensionFacts): string[] {
  const seen = new Set(f.acknowledged.map(lower));
  return f.drawnOnly.filter((id) => !seen.has(lower(id)));
}

// The set's data with `ids` acknowledged too (kept in order, no repeats).
export function acknowledgeDimensions(data: SheetSetData, ids: readonly string[]): SheetSetData {
  const list = [...(data.acknowledgedDimensions ?? [])];
  const seen = new Set(list.map(lower));
  for (const id of ids)
    if (!seen.has(lower(id))) {
      seen.add(lower(id));
      list.push(id);
    }
  return { ...data, acknowledgedDimensions: list };
}

export type CodeCheckFacts =
  // No run yet, or the model changed after the last one: Issue runs it (S13 "Issuing runs the code check
  // automatically"), so this warns and does not hold Issue (assumptions EZD-716).
  | { state: 'not_run' }
  | { state: 'stale'; at: string }
  | { state: 'run'; at: string; open: number; accepted: number };

export type LoadCalcFacts =
  | { state: 'none' }
  | { state: 'error' }
  | { state: 'done'; edition: string; serviceAmps: number | null; pass: boolean | null };

export type IssueFacts = {
  // The set's sheet numbers (permit set), for "on N sheets" and whether E2.0 is in it.
  sheets: readonly string[];
  titleBlockMissing: readonly TitleBlockField[];
  codeCheck: CodeCheckFacts;
  orphans: readonly OrphanFlag[];
  // Null while not worked out: the load calc is read from the live model in the browser (editor/electrical), so the
  // server's answer leaves it out and the Sheets screen adds it.
  loadCalc: LoadCalcFacts | null;
  engineerLettersMissing: number;
  rendersAwaiting: number;
  // EZD-724: absent from an answer that does not carry it (no row).
  dimensions?: DimensionFacts;
  // EZD-727: absent when the project's profile sets no minimum scale (no row).
  scale?: ScaleFacts;
  // EZD-727: the latest permit set export's files over the profile's max file size; absent or empty, no row.
  fileSize?: readonly FileSizeWarning[];
};

export type ScaleFacts = {
  // The submittal profile's department name and minimum (inches per foot).
  profile: string;
  minimum: number;
  // The plan viewports below it, in set order.
  below: readonly BelowScale[];
  // EZD-2246: each default plan viewport's scale as its sheet prints it (fitted to its column) on each paper size, by
  // sheet and its index among the sheet's viewports; absent from an older answer.
  fitted?: readonly { size: SheetSize; sheet: string; index: number; scale: ViewportScale }[];
};

// What the server reads for the checklist: every fact but the load calc, with the project's code edition for it.
export type ProjectIssueFacts = Omit<IssueFacts, 'loadCalc'> & { edition: string };

export const CHECKLIST_ROWS = [
  'title_block',
  'dimensions',
  'code_check',
  'orphan_flags',
  'load_calc',
  'engineer_letter',
  'renders',
  'plan_scale',
  'file_size',
] as const;
export type ChecklistRowId = (typeof CHECKLIST_ROWS)[number];

// pass: green check; warning: amber, never holds Issue; gate: red, holds Issue.
export type RowStatus = 'pass' | 'warning' | 'gate';

export type ChecklistRow = {
  id: ChecklistRowId;
  status: RowStatus;
  // Values the row's detail line reads (its wording is the screen's).
  detail: Record<string, string | number | readonly string[]>;
  // Review: the open code warnings, accepted with a note here; Open: the page or view that fixes it; Show: the plan,
  // where the dimension is (EZD-724, with Dismiss beside it).
  // EZD-1119: Renders: the Render tab's renders list, where a render is approved.
  link: 'review' | 'open' | 'show' | 'renders' | null;
};

export type IssueChecklist = { rows: ChecklistRow[]; blocked: boolean; gates: ChecklistRowId[] };

export const LOAD_CALC_SHEET = 'E-2';

// EZD-708c (Q-0763 "the panel schedule and load calc go on the sheet after the last layout sheet"): the set's panel
// sheet, its last electrical sheet (E2.0 with one floor, E3.0 with two); null when the set has no electrical sheet.
export function loadCalcSheetOf(sheets: readonly string[]): string | null {
  const last = sheets.filter((s) => electricalStep(s) !== null).at(-1);
  return last === undefined || last === ELECTRICAL_PLAN_SHEET ? null : last;
}

export function issueChecklist(f: IssueFacts): IssueChecklist {
  const rows: ChecklistRow[] = [];
  rows.push(
    f.titleBlockMissing.length === 0
      ? { id: 'title_block', status: 'pass', detail: {}, link: null }
      : { id: 'title_block', status: 'gate', detail: { missing: [...f.titleBlockMissing] }, link: 'open' },
  );

  // EZD-724: second, as on the board; a warning only.
  const drawnOnly = f.dimensions === undefined ? [] : unacknowledgedDimensions(f.dimensions);
  if (drawnOnly.length > 0)
    rows.push({
      id: 'dimensions',
      status: 'warning',
      detail: { count: drawnOnly.length, ids: drawnOnly },
      link: 'show',
    });

  const c = f.codeCheck;
  if (c.state === 'run')
    rows.push({
      id: 'code_check',
      status: c.open > 0 ? 'gate' : 'pass',
      detail: { at: c.at, open: c.open, accepted: c.accepted },
      link: c.open > 0 || c.accepted > 0 ? 'review' : null,
    });
  else rows.push({ id: 'code_check', status: 'warning', detail: c.state === 'stale' ? { at: c.at } : {}, link: 'review' });

  rows.push({
    id: 'orphan_flags',
    status: f.orphans.length > 0 ? 'gate' : 'pass',
    detail: { open: f.orphans.length, sheets: f.sheets.length },
    link: f.orphans.length > 0 ? 'open' : null,
  });

  // Phase-07 EZD-716: "Load calc complete" only when the set contains E2.0 (EZD-708c: its panel sheet, E3.0 with two
  // floors).
  // EZD-2181 (audit 2026-12-17 N8): the detail names the set's real panel sheet number as `sheet`.
  const panelSheet = loadCalcSheetOf(f.sheets);
  if (f.loadCalc !== null && panelSheet !== null) {
    const l = f.loadCalc;
    const done = l.state === 'done' && l.pass !== false;
    rows.push({
      id: 'load_calc',
      status: done ? 'pass' : 'gate',
      detail:
        l.state === 'done'
          ? {
              state: l.pass === false ? 'over' : 'done',
              edition: l.edition,
              service: l.serviceAmps ?? '',
              sheet: panelSheet,
            }
          : { state: l.state, sheet: panelSheet },
      link: done ? null : 'open',
    });
  }

  if (f.engineerLettersMissing > 0)
    rows.push({ id: 'engineer_letter', status: 'warning', detail: { count: f.engineerLettersMissing }, link: 'open' });

  // EZD-1119 (S13 Validation "renders awaiting approval"; assumptions EZD-1119 Settled "The renders awaiting approval
  // count"): the renders in needs review, only when the set holds R1.0; a warning only. Review opens the Render tab's
  // renders list.
  if (f.rendersAwaiting > 0 && f.sheets.includes(FINISH_RENDERS_SHEET))
    rows.push({ id: 'renders', status: 'warning', detail: { count: f.rendersAwaiting }, link: 'renders' });

  if (f.scale !== undefined && f.scale.below.length > 0)
    rows.push({
      id: 'plan_scale',
      status: 'warning',
      detail: {
        profile: f.scale.profile,
        minimum: f.scale.minimum,
        sheets: f.scale.below.map((b) => b.sheet),
        scales: f.scale.below.map((b) => b.scale),
      },
      link: null,
    });

  if (f.fileSize !== undefined && f.fileSize.length > 0)
    rows.push({
      id: 'file_size',
      status: 'warning',
      detail: {
        files: f.fileSize.map((w) => w.file),
        sizes: f.fileSize.map((w) => String(w.mb)),
        limits: f.fileSize.map((w) => String(w.limitMb)),
        profiles: f.fileSize.map((w) => w.profile),
      },
      link: null,
    });

  const gates = rows.filter((r) => r.status === 'gate').map((r) => r.id);
  return { rows, blocked: gates.length > 0, gates };
}
