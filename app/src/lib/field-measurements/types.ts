// EZD-1413 (S21 Field measurements review: Controls "Measurement row ... Shows room, object, field value, model value,
// difference, Foreman, time", Data shown "measurement value as sent, model value, difference, object and room, Foreman,
// time sent, photo, note, the version the phone was viewing when it was taken", States "pending; approved; rejected;
// stale"): what GET /api/projects/[id]/field-measurements answers and POST …/[measurementId] takes and answers. Shared
// by the browser and the server; no React, no Supabase. Lengths are inches.

export type MeasurementStatus = 'pending' | 'approved' | 'rejected';

/** What was measured, for its name (lib/field-measurements/label.ts). */
export type MeasuredObjectRef =
  | { kind: 'wall'; number: number | null }
  // EZD-3005: and a cased opening.
  | { kind: 'opening'; opening: 'door' | 'window' | 'garage_door' | 'cased_opening'; number: number | null }
  | { kind: 'cabinet'; code: string | null }
  | { kind: 'fixture'; fixture: string }
  /** The measurement names no object, or one the model no longer has. */
  | { kind: 'none' };

export type FieldMeasurementView = {
  id: string;
  status: MeasurementStatus;
  objectId: string | null;
  object: MeasuredObjectRef;
  roomName: string | null;
  /** The field value as sent. */
  measured: number;
  /** The model's value now; the drawing value the phone showed when the object is not in the model. */
  model: number;
  /** The drawing value the phone showed. */
  drawing: number;
  pointA: { x: number; y: number };
  pointB: { x: number; y: number };
  submittedBy: string | null;
  submittedAt: string;
  note: string | null;
  /** A short signed link to the photo, or null when none was sent. */
  photoUrl: string | null;
  /** The sent version the phone was viewing (its number), null when it was the working copy or is unknown. */
  baseVersionNo: number | null;
  /** Taken against a version older than the newest sent version (S21 States "stale"). */
  stale: boolean;
  /** When the measurement reached the office (the row was written on sync), for "synced 9:05 AM". */
  syncedAt: string | null;
  decision: { note: string | null; reviewer: string | null; decidedAt: string } | null;
};

/** One set of rooms sent from Field measure, waiting in Import review (EZD-1418). */
export type SentRoomSet = {
  jobId: string;
  href: string;
  rooms: { name: string; walls: number }[];
};

export type FieldMeasurementsView = {
  /** The Defaults measurement tolerance, inches. */
  tolerance: number;
  measurements: FieldMeasurementView[];
  sentRooms: SentRoomSet[];
  /** EZD-1414 (board S21 "Flagged conflicts are listed separately under Conflicts (1)"): the open field conflicts. */
  openConflicts?: number;
};

export type ApproveConflictView = {
  kind: 'gap' | 'opening_offset';
  severity: 'error' | 'warning';
  id: string;
  inches: number;
  point: { x: number; y: number };
  corner?: 'northeast' | 'northwest' | 'southeast' | 'southwest';
  opening?: { kind: 'door' | 'window'; number: number };
};

export type DecideRequest = { decision: 'approve'; lockEpoch: number } | { decision: 'reject'; note: string };

export type DecideAnswer =
  | { status: 'approved'; conflicts: ApproveConflictView[] }
  | { status: 'rejected' };

/** The difference shown: field minus model, inches. */
export const differenceOf = (m: Pick<FieldMeasurementView, 'measured' | 'model'>): number => m.measured - m.model;

/** Within the tolerance (at it counts as within, S21 "Within tolerance: green; outside: amber"; EZD-310). */
export const withinTolerance = (m: Pick<FieldMeasurementView, 'measured' | 'model'>, tolerance: number): boolean =>
  Math.abs(differenceOf(m)) <= tolerance + 1e-9;

/** The editor's address that opens this screen (review list line, notification link). */
export const fieldMeasurementsPath = (projectId: string): string =>
  `/projects/${encodeURIComponent(projectId)}?review=field-measurements`;

export const fieldMeasurementsUrl = (projectId: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/field-measurements`;
