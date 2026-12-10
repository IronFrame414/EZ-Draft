// EZD-1010 (S07 Controls "Option card A / B / C: Click selects option; viewport shows that option"; AC-EZD-1010-1;
// 03b rule 4; vault/build/assumptions/EZD-1010.md Settled "Which edits go where", "More than one group", "Current
// option"): the 3D screen's current option and the model it shows.
// - The current group and option are kept for the session (not in the model). The group is the one last opened
//   (`openGroup`, which the RCP's Make options calls, EZD-1011), else the first; the option is the one last selected
//   in that group, else A.
// - `store` is what the 3D scene and the 3D inspector read and edit: the routed store's model with the current
//   option's patches applied. Plan keeps reading the working copy. With A (empty patches) it is the working model
//   itself, and an edit goes to the working copy as on Plan. With B or C an edit becomes patches of that option
//   (options.ts `deltaWith`), saved as one edit of the design_option object: one undo step, the working copy
//   unchanged. Undo and redo are the routed store's.
import type { ModelState, ModelStore } from '../../editor/model/model-store';
import type { Change, Objects } from '../../editor/model/patches';
import { decidedStatuses, optionStatuses } from '../../lib/sends/composer';
import type { OptionCosts } from './option-costs';
import {
  applyOption,
  deltaWith,
  duplicateOption,
  optionGroups,
  type AppliedOption,
  type DesignOption,
  type OptionGroup,
} from './options';

export type OptionChoice = {
  readonly groups: readonly OptionGroup[];
  readonly group: OptionGroup | null;
  readonly option: DesignOption | null;
  readonly skipped: AppliedOption['skipped'];
};

export type OptionView = {
  /** The current group and option (the same object until one of them, or the groups, change). */
  getChoice(): OptionChoice;
  subscribe(listener: () => void): () => void;
  select(optionId: string): void;
  openGroup(groupId: string): void;
  /** The model the 3D scene and inspector read and edit. */
  readonly store: ModelStore;
  dispose(): void;
};

type Listener = (state: ModelState, prev: ModelState) => void;

const changedIds = (a: Objects, b: Objects): string[] => {
  if (a === b) return [];
  const out: string[] = [];
  for (const [id, v] of b) if (a.get(id) !== v) out.push(id);
  for (const id of a.keys()) if (!b.has(id)) out.push(id);
  return out;
};

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

export function createOptionView(routed: ModelStore): OptionView {
  let groupId: string | null = null;
  // The option last selected in each group.
  const chosen = new Map<string, string>();
  let lastObjects: Objects | null = null;
  let lastGroups: OptionGroup[] = [];
  let choice: OptionChoice = { groups: [], group: null, option: null, skipped: [] };
  let applied: Objects = routed.getState().objects;
  let snapshot: ModelState = routed.getState();
  const listeners = new Set<Listener>();
  const choiceListeners = new Set<() => void>();

  const groupsOf = (objects: Objects) => {
    if (objects !== lastObjects) {
      lastObjects = objects;
      lastGroups = optionGroups(objects);
    }
    return lastGroups;
  };

  // Works out the choice and the shown model from the routed model; tells listeners what changed.
  const update = (base: ModelState) => {
    const groups = groupsOf(base.objects);
    const group = groups.find((g) => same(g.id, groupId)) ?? groups[0] ?? null;
    const want = group === null ? undefined : chosen.get(group.id.toLowerCase());
    const option =
      group === null
        ? null
        : (group.options.find((o) => same(o.id, want)) ??
          group.options.find((o) => o.data.label === 'A') ??
          group.options[0] ??
          null);
    const result = option === null ? { objects: base.objects, skipped: [] } : applyOption(base.objects, option.data.modelDelta);
    const before = applied;
    applied = result.objects;
    const prev = snapshot;
    snapshot = { ...base, objects: applied, lastChangedIds: changedIds(before, applied) };
    if (
      choice.groups !== groups ||
      choice.group !== group ||
      choice.option !== option ||
      choice.skipped.length !== result.skipped.length
    ) {
      choice = { groups, group, option, skipped: result.skipped };
      for (const l of [...choiceListeners]) l();
    }
    if (before !== applied || prev.past !== base.past || prev.future !== base.future)
      for (const l of [...listeners]) l(snapshot, prev);
  };

  // The option's design_option object as stored; its patches change through an edit of it.
  const editOption = (changes: Change[]): string[] => {
    const option = choice.option;
    if (option === null || option.data.label === 'A') return routed.applyEdit(changes);
    // EZD-1214 (assumptions EZD-1214 Settled "After approval"): a group a signed approval decided is read only, so its
    // options' patches take no edit.
    if (decidedStatuses(optionStatuses.get(), option.data.groupId) !== null) return [];
    const base = routed.getState().objects;
    const stored = base.get(option.id);
    if (stored === undefined) return [];
    // A change of another design option (none today) is applied as it is, in the same step.
    const others = changes.filter(
      (c) => c.value !== null && c.value.type === 'design_option' && !same(c.id, option.id),
    );
    const delta = deltaWith(base, option.data.modelDelta, changes);
    const next: Change = { id: option.id, value: { ...stored, data: { ...stored.data, modelDelta: delta } } };
    routed.applyEdit([...others, next]);
    return changes.map((c) => c.id);
  };

  const off = routed.subscribe(() => update(routed.getState()));
  update(routed.getState());

  const store = {
    getState: () => snapshot,
    getInitialState: () => snapshot,
    setState: () => {
      throw new Error('option_view_read_only');
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    applyEdit: editOption,
    undo: () => routed.undo(),
    redo: () => routed.redo(),
    applySavedNumbers: (saved: Parameters<ModelStore['applySavedNumbers']>[0]) => routed.applySavedNumbers(saved),
    applyRemote: (changes: Change[]) => routed.applyRemote(changes),
  } as unknown as ModelStore;

  return {
    getChoice: () => choice,
    subscribe(l) {
      choiceListeners.add(l);
      return () => void choiceListeners.delete(l);
    },
    select(optionId) {
      const group = choice.groups.find((g) => g.options.some((o) => same(o.id, optionId)));
      if (group === undefined) return;
      groupId = group.id;
      chosen.set(group.id.toLowerCase(), optionId);
      update(routed.getState());
    },
    openGroup(id) {
      groupId = id;
      update(routed.getState());
    },
    store,
    dispose() {
      off();
      listeners.clear();
      choiceListeners.clear();
    },
  };
}

/**
 * Duplicate option (Settled "Duplicate option"): the current option copied into its group's lowest unused letter, as
 * one edit of the working copy (one undo step), then selected; its cost lines are copied on the server. Returns the new
 * option's id, or null at three options.
 */
export function duplicateCurrent(
  view: OptionView,
  routed: Pick<ModelStore, 'getState' | 'applyEdit'>,
  costs: Pick<OptionCosts, 'copy'>,
  newId: string,
): string | null {
  const { group, option } = view.getChoice();
  if (group === null || option === null) return null;
  // EZD-1214: a decided group takes no new option.
  if (decidedStatuses(optionStatuses.get(), group.id) !== null) return null;
  const stored = routed.getState().objects.get(option.id);
  const change = stored === undefined ? null : duplicateOption(group, option, newId, stored.schemaVersion);
  if (change === null) return null;
  routed.applyEdit([change]);
  view.select(newId);
  void costs.copy(option.id, newId);
  return newId;
}
