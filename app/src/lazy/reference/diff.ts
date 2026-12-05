// EZD-909b (S11 Inspector "Current vs Compared selects; change summary; Changes list"; S11 Chip "Show Arch rev C
// changes"; S11 Change row; Q-0703; vault/build/assumptions/EZD-909b.md Settled "Selects and default pair", "Change
// summary", "Change rows and sort", "Canvas tags and chip"): the reference diff view without React.
// - defaultPair: Current is the newest ready version; Compared is the accepted current one, or the version before the
//   newest when the newest is the current one.
// - summaryOf: the change count, the changes touching markups, one clause per affected model-object kind, and the
//   added / removed / changed tags (moves count as changed).
// - rowsOf: affected rows first ("Affects you first"); other text and dim rows fold behind "Show {n} more".
// - rowParts / tagText / objectTag: the row, canvas tag and row tag text.
// - createDiffStore: what the inspector and the canvas tags share (the shown pair's changes, the chip, a zoom).
import { formatLength, PLAN_DISPLAY_DENOMINATOR } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ReferenceAlignment } from './alignment';
import type { ReferenceVersionRow } from './versions';

export type Box = [number, number, number, number];
export type Pt = { x: number; y: number };

export type DiffChange = {
  id: string;
  kind: 'added' | 'removed' | 'moved' | 'changed';
  space: number;
  layer: string;
  type: string;
  label: string | null;
  distance: number | null;
  direction: Pt | null;
  oldValue: string | null;
  newValue: string | null;
  markupIds: string[];
  objectIds: string[];
  oldBox: Box | null;
  newBox: Box | null;
};

export type DiffRead = {
  id: string;
  status: 'queued' | 'ready' | 'failed';
  changes: DiffChange[];
  jobId: string | null;
  toleranceSet: boolean;
};

const KINDS = new Set(['added', 'removed', 'moved', 'changed']);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const boxOf = (v: unknown): Box | null =>
  Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === 'number' && Number.isFinite(x))
    ? (v as Box)
    : null;
const ptOf = (v: unknown): Pt | null => {
  const p = v as { x?: unknown; y?: unknown } | null;
  return p && num(p.x) !== null && num(p.y) !== null ? { x: p.x as number, y: p.y as number } : null;
};

/** One stored change, checked by shape (rows built before EZD-909b have no label or boxes). */
export function changeOf(v: unknown): DiffChange | null {
  const c = v as Record<string, unknown> | null;
  if (!c || typeof c !== 'object') return null;
  const id = str(c.id);
  const layer = str(c.layer);
  const type = str(c.type);
  if (id === null || layer === null || type === null || !KINDS.has(c.kind as string)) return null;
  return {
    id,
    kind: c.kind as DiffChange['kind'],
    space: num(c.space) ?? 0,
    layer,
    type,
    label: str(c.label),
    distance: num(c.distance),
    direction: ptOf(c.direction),
    oldValue: str(c.oldValue),
    newValue: str(c.newValue),
    markupIds: ids(c.markupIds),
    objectIds: ids(c.objectIds),
    oldBox: boxOf(c.oldBox),
    newBox: boxOf(c.newBox),
  };
}

/** The diff route's `diff`, checked by shape; null when the pair was never asked for. */
export function diffReadOf(body: unknown): DiffRead | null {
  const d = (body as { diff?: unknown } | null)?.diff as Record<string, unknown> | null | undefined;
  if (!d || typeof d !== 'object') return null;
  const id = str(d.id);
  if (id === null || (d.status !== 'queued' && d.status !== 'ready' && d.status !== 'failed')) return null;
  const changes = Array.isArray(d.changes)
    ? d.changes.flatMap((c) => {
        const x = changeOf(c);
        return x ? [x] : [];
      })
    : [];
  return { id, status: d.status, changes, jobId: str(d.jobId), toleranceSet: d.toleranceSet === true };
}

export type DiffPair = { current: string; compared: string };

/** The versions a select offers: ready ones, newest first. */
export function readyVersions(versions: readonly ReferenceVersionRow[]): ReferenceVersionRow[] {
  return versions.filter((v) => v.status === 'ready').sort((a, b) => b.versionNo - a.versionNo);
}

/** Settled "Selects and default pair"; null with fewer than two ready versions. */
export function defaultPair(versions: readonly ReferenceVersionRow[]): DiffPair | null {
  const ready = readyVersions(versions);
  if (ready.length < 2) return null;
  const newest = ready[0];
  const accepted = ready.find((v) => v.isCurrent);
  const compared = accepted && accepted.id !== newest.id ? accepted : ready[1];
  return { current: newest.id, compared: compared.id };
}

// The model-object kinds a summary clause names, in clause order. Every cabinet part reads as a cabinet.
export const OBJECT_KINDS = [
  'wall',
  'door',
  'window',
  'opening',
  'room',
  'cabinet',
  'countertop',
  'fixture',
  'device',
  'object',
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

export type ObjectInfo = { type: string; data: Record<string, unknown> };

export function objectKind(o: ObjectInfo | null | undefined): ObjectKind {
  if (!o) return 'object';
  if (o.type === 'wall' || o.type === 'room' || o.type === 'fixture' || o.type === 'device') return o.type;
  if (o.type === 'opening') {
    const k = (o.data.attributes as { kind?: unknown } | undefined)?.kind;
    return k === 'door' || k === 'window' ? k : 'opening';
  }
  if (o.type.startsWith('cabinet_')) return 'cabinet';
  if (o.type === 'countertop_piece') return 'countertop';
  return 'object';
}

export type DiffSummary = {
  total: number;
  markups: number;
  kinds: Array<{ kind: ObjectKind; count: number }>;
  added: number;
  removed: number;
  changed: number;
};

/** Settled "Change summary": every count is of changes (a change touching two cabinets counts once). */
export function summaryOf(
  changes: readonly DiffChange[],
  objectOf: (id: string) => ObjectInfo | null | undefined,
): DiffSummary {
  const byKind = new Map<ObjectKind, number>();
  let markups = 0;
  let added = 0;
  let removed = 0;
  for (const c of changes) {
    if (c.markupIds.length > 0) markups++;
    if (c.kind === 'added') added++;
    else if (c.kind === 'removed') removed++;
    const kinds = new Set(c.objectIds.map((id) => objectKind(objectOf(id))));
    for (const k of kinds) byKind.set(k, (byKind.get(k) ?? 0) + 1);
  }
  return {
    total: changes.length,
    markups,
    kinds: OBJECT_KINDS.flatMap((kind) => {
      const count = byKind.get(kind) ?? 0;
      return count > 0 ? [{ kind, count }] : [];
    }),
    added,
    removed,
    changed: changes.length - added - removed,
  };
}

const TEXT_TYPES = new Set(['TEXT', 'MTEXT', 'DIMENSION']);
export const affects = (c: DiffChange) => c.markupIds.length > 0 || c.objectIds.length > 0;

/** Settled "Change rows and sort": affected first, the rest in list order; unaffected text and dims fold. */
export function rowsOf(changes: readonly DiffChange[]): { shown: DiffChange[]; folded: DiffChange[] } {
  const first = changes.filter(affects);
  const rest = changes.filter((c) => !affects(c));
  return {
    shown: [...first, ...rest.filter((c) => !TEXT_TYPES.has(c.type))],
    folded: rest.filter((c) => TEXT_TYPES.has(c.type)),
  };
}

export const DIRECTIONS = [
  'east',
  'northeast',
  'north',
  'northwest',
  'west',
  'southwest',
  'south',
  'southeast',
] as const;
export type Direction = (typeof DIRECTIONS)[number];

/**
 * The compass word of a file direction once placed on the plan (rotated by the alignment); plan +y is north
 * (docs/architecture.md Plan canvas). Eight words, each 45° wide.
 */
export function directionOf(v: Pt, rotationDeg = 0): Direction {
  const deg = (Math.atan2(v.y, v.x) * 180) / Math.PI + rotationDeg;
  const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return DIRECTIONS[i];
}

export const distanceText = (inches: number) => formatLength(Math.abs(inches), PLAN_DISPLAY_DENOMINATOR);

/** The label a row and tag use: the block name or text value, else the entity type. */
export const labelOf = (c: DiffChange) => c.label ?? c.type;

export type DiffT = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Settled "Change rows and sort": the mark and the row text. */
export function rowParts(
  c: DiffChange,
  alignment: ReferenceAlignment | null,
  t: DiffT,
): { mark: '~' | '+' | '−'; text: string } {
  const label = c.kind === 'changed' ? c.type : labelOf(c);
  if (c.kind === 'added') return { mark: '+', text: t('office.reference.diff_row_added', { label, layer: c.layer }) };
  if (c.kind === 'removed')
    return { mark: '−', text: t('office.reference.diff_row_removed', { label, layer: c.layer }) };
  if (c.kind === 'changed')
    return {
      mark: '~',
      text: t('office.reference.diff_row_changed', { label, new: c.newValue ?? '', old: c.oldValue ?? '' }),
    };
  const direction = directionOf(c.direction ?? { x: 0, y: 0 }, alignment?.rotation_deg ?? 0);
  return {
    mark: '~',
    text: t('office.reference.diff_row_moved', {
      label,
      distance: distanceText(c.distance ?? 0),
      direction: t(`office.reference.diff_dir_${direction}` as MessageKey),
    }),
  };
}

/** Settled "Canvas tags and chip": "MOVED {d}", "+ {label} ADDED", "− {label}", and a changed text or dim. */
export function tagText(c: DiffChange, t: DiffT): string {
  if (c.kind === 'moved') return t('office.reference.diff_tag_moved', { distance: distanceText(c.distance ?? 0) });
  if (c.kind === 'added') return t('office.reference.diff_tag_added', { label: labelOf(c) });
  if (c.kind === 'removed') return t('office.reference.diff_tag_removed', { label: labelOf(c) });
  return t('office.reference.diff_tag_changed', { value: c.newValue ?? c.type });
}

/** Where a change's tag sits (file inches): the middle of its new geometry, else its old. */
export function tagAt(c: DiffChange): Pt | null {
  const b = c.newBox ?? c.oldBox;
  return b ? { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 } : null;
}

/** The box around both sides of a change (file inches), for the zoom. */
export function changeBox(c: DiffChange): Box | null {
  const a = c.oldBox;
  const b = c.newBox;
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

// The words a row tag uses for a model object: a room's name, else its kind and number where it has one.
export function objectTag(o: ObjectInfo | null | undefined, t: DiffT): string {
  const kind = objectKind(o);
  const attributes = (o?.data.attributes ?? {}) as { number?: unknown; name?: unknown };
  const name = kind === 'room' ? str(attributes.name) : null;
  if (name) return name;
  const n = attributes.number;
  if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0)
    return t(`office.reference.diff_object_${kind}_n` as MessageKey, { number: n });
  return t(`office.reference.diff_object_${kind}` as MessageKey);
}

// --- The store the inspector and the canvas tags share ---

export type DiffView = {
  // The shown pair's changes (ready), or none.
  changes: DiffChange[];
  // The Current version's letter, for the chip.
  rev: string | null;
  // The chip: tags on (Q-0703: on by default).
  tags: boolean;
};

export type DiffStore = {
  get(): DiffView;
  set(next: Partial<DiffView>): void;
  subscribe(listener: () => void): () => void;
  // A row click: zoom to the change (file inches).
  focus(box: Box): void;
  onFocus(listener: (box: Box) => void): () => void;
};

export function createDiffStore(): DiffStore {
  let value: DiffView = { changes: [], rev: null, tags: true };
  const listeners = new Set<() => void>();
  const focusers = new Set<(box: Box) => void>();
  return {
    get: () => value,
    set(next) {
      value = { ...value, ...next };
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    focus(box) {
      for (const f of [...focusers]) f(box);
    },
    onFocus(listener) {
      focusers.add(listener);
      return () => focusers.delete(listener);
    },
  };
}
