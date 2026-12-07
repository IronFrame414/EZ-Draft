// EZD-1010 (S07 Controls "Option card A / B / C: Click selects option; viewport shows that option. Card shows label,
// name, spec, mini diagram, 'Internal · not shown to client' and cost (Base or +$ delta)", "Duplicate option", "Option
// cost detail"; 03b rule 4; vault/build/assumptions/EZD-1010.md Settled rows): the design options of the open model,
// worked out from its objects. Pure.
// - `optionGroups`: the design_option objects by group, each group's options in label order (A, B, C).
// - `applyOption`: the working model with an option's patches applied, as the editor's `Objects` map (EZD-1009
//   `applyDesignOption` rules: a replace or remove of an id not in the working model, or an add of one that is, is
//   skipped and reported; a patch never reaches a design option). Objects no patch touches keep their identity, and a
//   patched object is made once per patch, so the scene rebuilds only what the option changes.
// - `deltaWith`: an edit made while an option is shown, as that option's patches (Settled "Which edits go where").
// - `duplicateOption`: the selected option copied into the lowest unused letter (Settled "Duplicate option").
// - `optionSpec`: the card's spec line from the option's beam set (Settled "Card spec line and mini diagram").
// - `lineCents`, `optionCents`, `costDelta`: the cost arithmetic in integer cents (Settled "Cost delta arithmetic").
import {
  CURRENT_SCHEMA_VERSION,
  DESIGN_OPTION_LABELS,
  designOptionDataSchema,
  formatLength,
  parseStoredObject,
  type DesignOptionData,
  type DesignOptionLabel,
  type DesignOptionPatch,
} from '@ezdraft/geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Change, Objects } from '../../editor/model/patches';

export type DesignOption = { readonly id: string; readonly data: DesignOptionData };
export type OptionGroup = { readonly id: string; readonly name: string; readonly options: readonly DesignOption[] };

const parsed = new WeakMap<ObjectValue, DesignOptionData | null>();

/** The option's data, or null when the object is not a valid design option. */
export function optionData(value: ObjectValue | undefined): DesignOptionData | null {
  if (value === undefined || value.type !== 'design_option') return null;
  let d = parsed.get(value);
  if (d === undefined) {
    const r = designOptionDataSchema.safeParse(value.data);
    d = r.success ? r.data : null;
    parsed.set(value, d);
  }
  return d;
}

/** The groups of the model's options, by group name then id; each group's options in label order. */
export function optionGroups(objects: Objects): OptionGroup[] {
  const groups = new Map<string, { id: string; name: string; options: DesignOption[] }>();
  for (const [id, value] of objects) {
    const data = optionData(value);
    if (data === null) continue;
    const key = data.groupId.toLowerCase();
    let g = groups.get(key);
    if (g === undefined) {
      g = { id: data.groupId, name: data.groupName, options: [] };
      groups.set(key, g);
    }
    g.options.push({ id, data });
  }
  const out = [...groups.values()];
  for (const g of out) {
    g.options.sort((a, b) => a.data.label.localeCompare(b.data.label));
    // The name of option A (else the first) names the group.
    g.name = g.options[0]!.data.groupName;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export type SkippedPatch = { readonly index: number; readonly op: DesignOptionPatch['op']; readonly id: string };
export type AppliedOption = { readonly objects: Objects; readonly skipped: readonly SkippedPatch[] };

type PatchObject = Extract<DesignOptionPatch, { op: 'add' | 'replace' }>['object'];
// A patched object, made once per stored patch object (its identity is kept while the option is unchanged).
const made = new WeakMap<PatchObject, ObjectValue | null>();

function patchValue(object: PatchObject): ObjectValue | null {
  let v = made.get(object);
  if (v === undefined) {
    if (object.type === 'design_option') v = null;
    else {
      const r = parseStoredObject({
        id: object.id,
        type: object.type,
        schema_version: CURRENT_SCHEMA_VERSION,
        data: object.data,
      });
      v = r.ok
        ? { type: r.object.type, schemaVersion: CURRENT_SCHEMA_VERSION, data: r.object.data as Record<string, unknown> }
        : null;
    }
    made.set(object, v);
  }
  return v;
}

/** The working model with the option's patches applied. With no patches, the working model itself. */
export function applyOption(working: Objects, delta: readonly DesignOptionPatch[]): AppliedOption {
  if (delta.length === 0) return { objects: working, skipped: [] };
  const next = new Map(working);
  const skipped: SkippedPatch[] = [];
  delta.forEach((patch, index) => {
    const id = patch.op === 'remove' ? patch.id : patch.object.id;
    const skip = () => void skipped.push({ index, op: patch.op, id });
    const base = next.get(id);
    if (patch.op === 'add') {
      if (base !== undefined) return skip();
      const v = patchValue(patch.object);
      if (v === null) return skip();
      next.set(id, v);
      return;
    }
    if (base === undefined || base.type === 'design_option') return skip();
    if (patch.op === 'remove') {
      next.delete(id);
      return;
    }
    const v = patchValue(patch.object);
    if (v === null) return skip();
    next.set(id, v);
  });
  return { objects: next, skipped };
}

const targetOf = (p: DesignOptionPatch) => (p.op === 'remove' ? p.id : p.object.id).toLowerCase();

/**
 * The option's patches after an edit of the shown model: each changed object becomes a replace (an add for an object
 * the working model does not have, a remove for a deleted one); an object put back as the working model has it drops
 * its patch. Changes of design options are not patches (the caller applies them as they are).
 */
export function deltaWith(
  working: Objects,
  delta: readonly DesignOptionPatch[],
  changes: readonly Change[],
): DesignOptionPatch[] {
  const next = new Map<string, DesignOptionPatch | null>();
  for (const c of changes) {
    if (c.value !== null && c.value.type === 'design_option') continue;
    const base = working.get(c.id);
    let patch: DesignOptionPatch | null;
    if (c.value === null) patch = base === undefined ? null : { op: 'remove', id: c.id };
    else if (base === c.value) patch = null;
    else {
      const object = { id: c.id, type: c.value.type, data: c.value.data };
      patch = base === undefined ? { op: 'add', object } : { op: 'replace', object };
    }
    next.set(c.id.toLowerCase(), patch);
  }
  const out: DesignOptionPatch[] = [];
  for (const p of delta) {
    const key = targetOf(p);
    if (!next.has(key)) out.push(p);
    else {
      const q = next.get(key);
      if (q) out.push(q);
      next.delete(key);
    }
  }
  for (const q of next.values()) if (q) out.push(q);
  return out;
}

/** The lowest letter the group does not use; null at three. */
export function freeLabel(group: OptionGroup): DesignOptionLabel | null {
  const used = new Set(group.options.map((o) => o.data.label));
  return DESIGN_OPTION_LABELS.find((l) => !used.has(l)) ?? null;
}

/** Duplicate option: the new option object (name and patches copied), or null when the group has three. */
export function duplicateOption(
  group: OptionGroup,
  from: DesignOption,
  newId: string,
  schemaVersion: number,
): Change | null {
  const label = freeLabel(group);
  if (label === null) return null;
  const data: DesignOptionData = {
    ...from.data,
    label,
    status: 'draft',
    modelDelta: structuredClone(from.data.modelDelta),
  };
  return { id: newId, value: { type: 'design_option', schemaVersion, data } };
}

/** The beam set the option's card describes: the first beam its patches add or change, else one a sibling's do. */
export function optionBeamId(group: OptionGroup, option: DesignOption): string | null {
  const beamIn = (o: DesignOption) => {
    for (const p of o.data.modelDelta)
      if (p.op !== 'remove' && p.object.type === 'beam') return p.object.id;
    return null;
  };
  const own = beamIn(option);
  if (own !== null) return own;
  for (const o of group.options) {
    const id = beamIn(o);
    if (id !== null) return id;
  }
  return null;
}

export type SpecWords = {
  placement: Record<'level_in_vault' | 'follow_slope' | 'on_flat', string>;
  oc: (spacing: string) => string;
  count: (n: number) => string;
};

const size = (v: number) => String(Math.round(v * 100) / 100);

/** The card's spec line "{W}x{H} · {placement} · {spacing} o.c." for the beam set as the option shows it. */
export function optionSpec(objects: Objects, beamId: string | null, words: SpecWords): string | null {
  if (beamId === null) return null;
  const v = objects.get(beamId);
  if (v === undefined || v.type !== 'beam') return null;
  const a = (v.data as { attributes?: Record<string, unknown> }).attributes;
  if (a === undefined) return null;
  const layout = a['layout'] as { by: 'spacing'; spacing: number } | { by: 'count'; count: number };
  const placement = words.placement[a['placement'] as keyof SpecWords['placement']];
  const spread =
    layout.by === 'spacing' ? words.oc(formatLength(layout.spacing, 2)) : words.count(layout.count);
  return `${size(a['width'] as number)}x${size(a['height'] as number)} · ${placement} · ${spread}`;
}

export type CostLine = {
  readonly id: string;
  readonly optionId: string;
  readonly item: string;
  readonly qty: number;
  readonly unitCost: number;
  readonly sort: number;
};

/** A line's total in cents: qty × unit cost, rounded half up to the cent. */
export function lineCents(qty: number, unitCost: number): number {
  const milli = BigInt(Math.round(qty * 1000));
  const cents = BigInt(Math.round(unitCost * 100));
  const p = milli * cents;
  return Number((p + 500n) / 1000n);
}

/** The option's total in cents: the sum of its lines' totals. */
export function optionCents(lines: readonly CostLine[], optionId: string): number {
  let sum = 0;
  for (const l of lines) if (l.optionId.toLowerCase() === optionId.toLowerCase()) sum += lineCents(l.qty, l.unitCost);
  return sum;
}

/** Cents as dollars with thousands commas: 133875 → "$1,338.75". */
export function dollars(cents: number): string {
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  return `$${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/** The card's cost: null for option A (it shows "Base"), else "+$x" or "−$x" against option A's total. */
export function costDelta(group: OptionGroup, option: DesignOption, lines: readonly CostLine[]): string | null {
  const a = group.options.find((o) => o.data.label === 'A');
  if (option.data.label === 'A') return null;
  const d = optionCents(lines, option.id) - (a === undefined ? 0 : optionCents(lines, a.id));
  return `${d < 0 ? '−' : '+'}${dollars(d)}`;
}
