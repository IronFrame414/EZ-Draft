// EZD-1414 (04 Header card "N to review" pill "Opens a review list: ... field conflicts"; S17 Flag conflict to office
// "Creates a conflict flag (field differs from drawing) with location, measurement, optional photo and note";
// vault/build/assumptions/EZD-1414.md Settled "The list": rows show room, object, measured / drawing / delta, photo,
// note, Foreman, time; "Show on plan" zooms to the pin xy): what GET /api/projects/[id]/field-conflicts answers. Shared
// by the browser and the server; no React, no Supabase. Lengths and xy are inches (model coordinates, y up).
import type { MeasuredObjectRef } from '../field-measurements/types';
import type { FieldActionKind, VersionRef } from '../outbox/field-action';

export type FieldConflictView = {
  id: string;
  objectId: string | null;
  object: MeasuredObjectRef;
  roomName: string | null;
  /** The field value as sent. */
  measured: number;
  /** The drawing value the phone showed. */
  drawing: number;
  /** Field minus drawing, as stored with the pin. */
  delta: number;
  /** The pin's place on the plan. */
  xy: { x: number; y: number };
  note: string | null;
  /** A short signed link to the photo, or null when none was sent. */
  photoUrl: string | null;
  /** The Foreman's name, null when unknown. */
  flaggedBy: string | null;
  flaggedAt: string;
};

/**
 * EZD-1412 (S17 States "Revision conflict on reconnect ... the office sees them as conflicts"): a phone's queued action
 * made on a version older than the newest sent one, recorded but not applied. The office may Mark resolved it (the
 * same request as a conflict pin); the phone may Resend or Discard it.
 */
export type StaleActionView = {
  /** The field action's id (offline_change). */
  id: string;
  kind: FieldActionKind;
  /** The version it was made on, and the newest sent one when it was flagged; null when unnamed. */
  made: VersionRef | null;
  current: VersionRef | null;
  roomName: string | null;
  note: string | null;
  /** Who made it on the phone; null when unknown. */
  madeBy: string | null;
  madeAt: string;
};

export type FieldConflictsView = {
  /** The open conflicts, newest first. */
  conflicts: FieldConflictView[];
  /** EZD-1412: the open actions made on an older version, newest first. Missing from an answer before EZD-1412. */
  stale?: StaleActionView[];
  /** The caller may Mark resolved (Edit model on this project). */
  canResolve: boolean;
};

export type ResolveAnswer = { status: 'resolved' };

/** The least zoom "Show on plan" leaves the plan at (Settled "The list": at least 400%, EZD-310 precedent). */
export const SHOW_ON_PLAN_MIN_ZOOM_PERCENT = 400;

/** The address's ask that opens the list (review list line, notification link, S21's Conflicts link). */
export const FIELD_CONFLICTS_REVIEW = 'field-conflicts';

/** The editor's address that opens the list. */
export const fieldConflictsPath = (projectId: string): string =>
  `/projects/${encodeURIComponent(projectId)}?review=${FIELD_CONFLICTS_REVIEW}`;

export const fieldConflictsUrl = (projectId: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/field-conflicts`;
