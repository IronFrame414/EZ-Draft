// EZD-405 (S04 Controls "Drag box side edge | Resizes width in the run increment (3") | Code updates (e.g. B15 to
// B18)", "Drag box | Reorders within the run; others shift", "Delete / Backspace | Removes selected box(es)",
// "Right-click box | ... Duplicate, Delete"; S04 Validation "Box widths in standard 3" increments; custom boxes
// allowed outside increments"; AC-EZD-405-1; vault/build/assumptions.md EZD-405): the edits the cabinet run screen
// makes, as pure functions over run members and runs. Where a member stands follows from its row order (EZD-402), so
// a wider box shifts the ones after it.
import {
  CABINET_CODE_MAX,
  CABINET_RUN_ROW_MAX,
  type CabinetRow,
  type ModelObject,
} from '../schema';
import { wallCabinetHeights } from '../walls/wall';
import { cabinetHasCounter, hostedCabinetHeights } from './heights';
import { cabinetGroup } from './hosting';
import { objectLookup, type CabinetRun, type CabinetRunMember } from './run';

// The run increment (S04 "3""; EZD-408 "the Defaults increment (3")").
export const CABINET_WIDTH_STEP = 3;

const EPS = 1e-6;
const onGrid = (n: number) =>
  Math.abs(n / CABINET_WIDTH_STEP - Math.round(n / CABINET_WIDTH_STEP)) < EPS;

// The width after `steps` 3" steps (positive wider, negative narrower). Each step lands on the 3" grid: a box on the
// grid moves 3" a step; a custom box's first step takes it to the grid line on that side (16 1/2" + 1 = 18",
// 16 1/2" - 1 = 15"). Never narrower than one step.
export function cabinetSteppedWidth(width: number, steps: number): number {
  const s = Math.trunc(steps);
  if (s === 0) return width;
  const q = width / CABINET_WIDTH_STEP;
  const base = onGrid(width) ? Math.round(q) : s > 0 ? Math.floor(q) : Math.ceil(q);
  return Math.max(CABINET_WIDTH_STEP, (base + s) * CABINET_WIDTH_STEP);
}

// How many steps a side-edge drag of `dx` inches (along the run) makes: the nearest whole step. The right edge
// grows to the right; the left edge grows to the left.
export function cabinetEdgeSteps(edge: 'left' | 'right', dx: number): number {
  const steps = Math.round((edge === 'right' ? dx : -dx) / CABINET_WIDTH_STEP);
  return steps === 0 ? 0 : steps; // no -0
}

const inchText = (n: number) => String(Math.round(n * 1000) / 1000);

// The code after a width change: the code's letters, then its number; when the number starts with the old width
// (B15, W1530 = width 15 then height 30, F3) the width part is swapped for the new one (B18, W1830, F6). A code
// that does not carry its width (a custom name) is kept.
export function cabinetCodeForWidth(code: string, oldWidth: number, newWidth: number): string {
  const m = /^([A-Za-z]+)(\d+(?:\.\d+)?)(.*)$/.exec(code);
  if (m === null) return code;
  const [, letters, digits, rest] = m;
  const old = inchText(oldWidth);
  if (!digits.startsWith(old)) return code;
  const next = `${letters}${inchText(newWidth)}${digits.slice(old.length)}${rest}`;
  return next.length > CABINET_CODE_MAX ? code : next;
}

// The member at its new width and code; null when nothing changes. A filler's scribe allowance is cut to its width
// (a filler cannot be scribed more than it is wide, EZD-402).
export function resizeCabinetMember(
  member: CabinetRunMember,
  width: number,
): CabinetRunMember | null {
  const a = member.data.attributes;
  if (!(width > 0) || Math.abs(width - a.width) < EPS) return null;
  const code = cabinetCodeForWidth(a.code, a.width, width);
  const attributes =
    member.type === 'cabinet_filler'
      ? { ...a, width, code, scribe: Math.min(member.data.attributes.scribe, width) }
      : { ...a, width, code };
  return { ...member, data: { ...member.data, attributes } } as CabinetRunMember;
}

// The member at a new height; null when nothing changes (S04 "Height dimension text ... Click to type upper height,
// base height").
export function reheightCabinetMember(
  member: CabinetRunMember,
  height: number,
): CabinetRunMember | null {
  const a = member.data.attributes;
  if (!(height > 0) || Math.abs(height - a.height) < EPS) return null;
  return { ...member, data: { ...member.data, attributes: { ...a, height } } } as CabinetRunMember;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function cabinetRowOf(run: CabinetRun, id: string): CabinetRow | null {
  for (const row of ['base', 'upper'] as const) {
    if (run.data.attributes[row].some((x) => same(x, id))) return row;
  }
  return null;
}

const withRow = (run: CabinetRun, row: CabinetRow, ids: string[]): CabinetRun => ({
  ...run,
  data: { ...run.data, attributes: { ...run.data.attributes, [row]: ids } },
});

// The run with `id` moved to place `toIndex` (0-based, among its row after it is taken out); null when it is not in
// the run or does not move. The others shift (S04 "Reorders within the run; others shift").
export function moveInCabinetRow(run: CabinetRun, id: string, toIndex: number): CabinetRun | null {
  const row = cabinetRowOf(run, id);
  if (row === null) return null;
  const ids = run.data.attributes[row];
  const from = ids.findIndex((x) => same(x, id));
  const rest = ids.filter((_, i) => i !== from);
  const to = Math.max(0, Math.min(rest.length, Math.trunc(toIndex)));
  if (to === from) return null;
  return withRow(run, row, [...rest.slice(0, to), ids[from], ...rest.slice(to)]);
}

// The run without `ids`; null when none of them is in it.
export function removeFromCabinetRun(run: CabinetRun, ids: readonly string[]): CabinetRun | null {
  const gone = (x: string) => ids.some((id) => same(id, x));
  const { base, upper } = run.data.attributes;
  if (!base.some(gone) && !upper.some(gone)) return null;
  return {
    ...run,
    data: {
      ...run.data,
      attributes: {
        ...run.data.attributes,
        base: base.filter((x) => !gone(x)),
        upper: upper.filter((x) => !gone(x)),
      },
    },
  };
}

// The run with `newId` placed right after `afterId` in its row; null when `afterId` is not in the run or the run
// holds its most members already.
export function insertAfterInCabinetRun(
  run: CabinetRun,
  afterId: string,
  newId: string,
): CabinetRun | null {
  const row = cabinetRowOf(run, afterId);
  if (row === null) return null;
  const ids = run.data.attributes[row];
  if (run.data.attributes.base.length + run.data.attributes.upper.length >= CABINET_RUN_ROW_MAX)
    return null;
  const at = ids.findIndex((x) => same(x, afterId)) + 1;
  return withRow(run, row, [...ids.slice(0, at), newId, ...ids.slice(at)]);
}

// EZD-403 (S04 Controls "Library row ... | Drag onto plan strip or elevation to insert a box; drop position sets order
// in the run"; AC-EZD-403-1): the run with `newId` placed at `index` (0-based, clamped) of `row`; null when the id is
// in the run already or the run holds its most members.
export function insertAtInCabinetRow(
  run: CabinetRun,
  row: CabinetRow,
  index: number,
  newId: string,
): CabinetRun | null {
  if (cabinetRowOf(run, newId) !== null) return null;
  if (run.data.attributes.base.length + run.data.attributes.upper.length >= CABINET_RUN_ROW_MAX)
    return null;
  const ids = run.data.attributes[row];
  const at = Math.max(0, Math.min(ids.length, Math.trunc(index)));
  return withRow(run, row, [...ids.slice(0, at), newId, ...ids.slice(at)]);
}

// EZD-3018 (2.5D build spec "Geometry and height rules > Cabinet heights" rule 5, "Acceptance tests > Behavior tests"
// 1 to 3; AC-EZD-3018-1 to -4; vault/build/assumptions/EZD-3018.md): a cabinet height typed in the inspector. Without
// an override it edits the host wall's (or the island or peninsula run's) value, so every cabinet there moves together;
// with one it edits only that cabinet's heightOverride. Each function returns one undo step's changes: every changed
// object before and after, nothing when nothing changes. The inputs are never changed.
export type CabinetHeightChange = { id: string; before: ModelObject; after: ModelObject };

// Which part of a wall cabinet is typed: its top (rule 3, the default) or its own box height.
export type CabinetHeightField = 'top' | 'height';

type Box = Extract<ModelObject, { type: 'cabinet_box' }>;
type WallObject = Extract<ModelObject, { type: 'wall' }>;

const rowIn = (objects: readonly ModelObject[], id: string): CabinetRow => {
  for (const o of objects) {
    if (o.type === 'cabinet_run' && o.data.attributes.upper.some((x) => same(x, id)))
      return 'upper';
  }
  return 'base';
};

const changed = (before: ModelObject, after: ModelObject): CabinetHeightChange[] => [
  { id: before.id, before, after },
];

const withBoxAttributes = (c: Box, attributes: Partial<Box['data']['attributes']>): Box => ({
  ...c,
  data: { ...c.data, attributes: { ...c.data.attributes, ...attributes } },
});

const withWallHeights = (
  w: WallObject,
  heights: Partial<ReturnType<typeof wallCabinetHeights>>,
): WallObject => ({
  ...w,
  data: {
    ...w.data,
    attributes: {
      ...w.data.attributes,
      cabinetHeights: { ...wallCabinetHeights(w), ...heights },
    },
  },
});

// The cabinet, how its height is worked out (cabinetGroup and its host, as hostedCabinetHeights reads them) and where
// the shared value lives; null when the id is not a cabinet box.
function cabinetHeightSource(objects: readonly ModelObject[], cabinetId: string) {
  const find = objectLookup(objects);
  const c = find(cabinetId);
  if (c?.type !== 'cabinet_box') return null;
  const row = rowIn(objects, c.id);
  const group = cabinetGroup(c, row);
  const ownRule = group === 'tall' || (group === 'appliance' && !cabinetHasCounter(c, 'base'));
  const host = c.data.geometry?.host;
  const h = host === undefined ? null : find(host.kind === 'wall' ? host.wallId : host.runId);
  const hostObject =
    host === undefined || h === null || h.type !== (host.kind === 'wall' ? 'wall' : 'cabinet_run')
      ? null
      : h;
  const hung = group === 'wall';
  // A wall cabinet on a run hangs from the run's attached wall.
  const wall =
    hostObject?.type === 'wall'
      ? hostObject
      : hostObject?.type === 'cabinet_run' && hung
        ? find(hostObject.data.attributes.attachedWallId ?? '')
        : null;
  return {
    c,
    row,
    ownRule: ownRule || hostObject === null,
    hung,
    wall: wall?.type === 'wall' ? wall : null,
    run: hostObject?.type === 'cabinet_run' && !hung ? hostObject : null,
  };
}

const okHeight = (n: number) => Number.isFinite(n) && n > 0;

// Rule 5. A base cabinet: `value` is its box height. A wall cabinet: `value` is its top (field 'top', the default) or
// its own box height (field 'height'). A tall cabinet, an appliance without the counter flag and an unhosted cabinet
// keep their own height (rule 4), so `value` is that cabinet's box height.
export function setCabinetHeight(
  objects: readonly ModelObject[],
  cabinetId: string,
  value: number,
  field: CabinetHeightField = 'top',
): CabinetHeightChange[] {
  if (!okHeight(value)) return [];
  const s = cabinetHeightSource(objects, cabinetId);
  if (s === null) return [];
  const { c } = s;
  const own = (): CabinetHeightChange[] =>
    Math.abs(c.data.attributes.height - value) < EPS
      ? []
      : changed(c, withBoxAttributes(c, { height: value }));
  if (s.ownRule || (s.hung && field === 'height')) return own();
  const o = c.data.attributes.heightOverride;
  if (o !== null && o !== undefined) {
    return Math.abs(o - value) < EPS
      ? []
      : changed(c, withBoxAttributes(c, { heightOverride: value }));
  }
  if (s.hung) {
    if (s.wall === null) return [];
    return Math.abs(wallCabinetHeights(s.wall).wallTop - value) < EPS
      ? []
      : changed(s.wall, withWallHeights(s.wall, { wallTop: value }));
  }
  if (s.wall !== null) {
    return Math.abs(wallCabinetHeights(s.wall).base - value) < EPS
      ? []
      : changed(s.wall, withWallHeights(s.wall, { base: value }));
  }
  if (s.run === null) return [];
  const run = s.run;
  if (Math.abs((run.data.attributes.baseHeight ?? Number.NaN) - value) < EPS) return [];
  return changed(run, {
    ...run,
    data: { ...run.data, attributes: { ...run.data.attributes, baseHeight: value } },
  });
}

// "Custom height": on sets the cabinet's heightOverride to its worked-out value now (a base box's height, a wall box's
// top); off clears it, so the cabinet takes the wall's or run's value again. Nothing for a cabinet whose height no
// override changes (a tall cabinet, an appliance without the counter flag, an unhosted cabinet) or that is already so.
// `islandBaseHeight` is the project's island_base_height, as hostedCabinetHeights reads it.
export function setCabinetCustomHeight(
  objects: readonly ModelObject[],
  cabinetId: string,
  on: boolean,
  islandBaseHeight?: number,
): CabinetHeightChange[] {
  const s = cabinetHeightSource(objects, cabinetId);
  if (s === null || s.ownRule) return [];
  const { c } = s;
  const o = c.data.attributes.heightOverride;
  const has = o !== null && o !== undefined;
  if (has === on) return [];
  if (!on) return changed(c, withBoxAttributes(c, { heightOverride: null }));
  const span = hostedCabinetHeights(c, s.row, objects, islandBaseHeight);
  if (span === null) return [];
  return changed(c, withBoxAttributes(c, { heightOverride: span.top }));
}
