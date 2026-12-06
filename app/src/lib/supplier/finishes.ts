// EZD-920 (S12 Controls "Suggested catalog matches ... AI suggests catalog items from the rendering (door style, color,
// counter, hardware) to confirm"; Decisions 5; Q-0785 Confirm and Confirm and apply; vault/build/assumptions/EZD-920.md
// Settled rows): the Suggested finishes state the screen shows, shared by the route and the browser. Plain types, no
// runtime library (CLAUDE.md rule 11).

/** The four kinds, in the order the inspector lists them (S12 "door style, color, counter, hardware"). */
export const FINISH_KINDS = ['door_style', 'color', 'counter', 'hardware'] as const;
export type FinishKind = (typeof FINISH_KINDS)[number];

/** Q-0785 and the Settled "Confirm and apply" row: hardware has no model field, so it offers Confirm only. */
export const APPLY_KINDS: readonly FinishKind[] = ['door_style', 'color', 'counter'];

export const isFinishKind = (v: unknown): v is FinishKind =>
  typeof v === 'string' && (FINISH_KINDS as readonly string[]).includes(v);

/** A catalog item as the list shows it (no prices). */
export type FinishItem = {
  id: string;
  name: string;
  brand: string | null;
  finish: string | null;
  line: string | null;
};

/** One row of a kind: a suggestion still to decide, or a finish confirmed for this supplier file. */
export type FinishRow = {
  item: FinishItem;
  // 0..100, the read's confidence; null for a confirmed finish the latest read did not suggest.
  confidence: number | null;
  confirmed: boolean;
  // When Confirm and apply set it on the model (null: confirmed for the supplier file only, or not confirmed).
  appliedAt: string | null;
};

export type FinishesByKind = Record<FinishKind, FinishRow[]>;

export type FinishesState =
  | { status: 'none'; kinds: FinishesByKind }
  | { status: 'running'; jobId: string; kinds: FinishesByKind }
  | { status: 'failed'; jobId: string; kinds: FinishesByKind }
  | { status: 'done'; jobId: string; kinds: FinishesByKind };

export const emptyKinds = (): FinishesByKind => ({ door_style: [], color: [], counter: [], hardware: [] });
