// EZD-1412 (S17 States "Revision conflict on reconnect: queued actions made against an older revision are flagged; a
// sheet lists them with 'Resend against Rev N' or 'Discard' per item"; S17 Decision 7; vault/build/assumptions/
// EZD-1412.md Settled "Resend and Discard", "Wording for Josh to confirm"): the sheet's rules, pure. The server flags
// an action whose base version is older than the newest sent one (20261211120000_stale_field_actions.sql); the phone
// keeps it marked conflicted (field-queue.ts) until Resend or Discard. Every action the field pack queues names the
// version the phone was viewing (withBase). Resend's ops are stale-resend.ts's, loaded with the sheet.
import type {
  FieldAction,
  FieldActionKind,
  NewFieldAction,
  VersionRef,
} from '../lib/outbox/field-action';
import type { FieldSync } from '../lib/outbox/field-sync';
import type { MessageKey } from '../server/messages/catalog';

/** This project's actions the office flagged as made on an older version, oldest first (the queue's order). */
export function staleActions(all: readonly FieldAction[], projectId: string): FieldAction[] {
  return all.filter((a) => a.projectId === projectId && a.state === 'conflicted');
}

const refKey = (r: VersionRef | null) => (r === null ? '-' : `${r.kind}:${r.no}`);

export type StaleGroup = {
  made: VersionRef | null;
  current: VersionRef | null;
  actions: FieldAction[];
};

/** The flagged actions by the version they were made on and the version issued since, in first-seen order. */
export function staleGroups(actions: readonly FieldAction[]): StaleGroup[] {
  const out = new Map<string, StaleGroup>();
  for (const a of actions) {
    const made = a.conflict?.made ?? null;
    const current = a.conflict?.current ?? null;
    const k = `${refKey(made)}|${refKey(current)}`;
    const g = out.get(k);
    if (g === undefined) out.set(k, { made, current, actions: [a] });
    else g.actions.push(a);
  }
  return [...out.values()];
}

/** "Version N" or "Rev N"; null when the version has no number (the sheet then says "an older version"). */
export function versionText(
  r: VersionRef | null,
): { key: MessageKey; params: { n: number } } | null {
  if (r === null) return null;
  return { key: r.kind === 'rev' ? 'field.pack.rev' : 'field.pack.version', params: { n: r.no } };
}

/** The sheet's name for an action, by kind. */
export const STALE_ACTION_KEYS: Readonly<Record<FieldActionKind, MessageKey>> = {
  measurement: 'field.pack.stale.kind.measurement',
  conflict_flag: 'field.pack.stale.kind.conflict_flag',
  task_check: 'field.pack.stale.kind.task_check',
  task_photo: 'field.pack.stale.kind.task_photo',
  photo_pin: 'field.pack.stale.kind.photo_pin',
  pdf_saved: 'field.pack.stale.kind.pdf_saved',
  field_measure_send: 'field.pack.stale.kind.field_measure_send',
};

/**
 * The field sender with every action it queues naming the version the phone is viewing (`version()`; null for a pack
 * stored before EZD-1412, when the server reads it from the issue the ops name).
 */
export function withBase(sync: FieldSync, version: () => string | null): FieldSync {
  return {
    ...sync,
    add: (action: NewFieldAction) => sync.add({ baseVersionId: version(), ...action }),
  };
}
