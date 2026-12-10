// EZD-1404 (S17 Field pack): the field pack the phone shows (GET /api/projects/<id>/field-pack;
// server/field-pack/read.ts). EZD-1409 adds the pack's tasks (S17 Tab: Tasks, Task row, Data shown "field_task").
export type FieldPackRoom = { id: string; name: string };

// One published or done task of the pack (EZD-1409). Text in both languages; the phone picks by the user's language
// (tasks-view.ts taskText). done is null while the task is open.
export type FieldPackTask = {
  id: string;
  roomId: string | null;
  room: string;
  phase: string;
  phasePosition: number;
  position: number;
  textEn: string;
  textEs: string | null;
  done: { by: string | null; at: string } | null;
  photos: number;
};

// EZD-1405 (S17 Tab: Plan, Tab: 3D; vault/build/assumptions/EZD-1405.md Settled "What the Plan tab draws"): the
// issue's model version as stored objects, drawn on the phone (Plan) and in 3D, and the names of the catalog
// finishes they name (no prices: S17 Data shown "Selected finishes (no prices)").
import type { FieldPlanData } from './plan/plan-drawing';

export type FieldPackObject = { id: string; type: string; schema_version: number; data: unknown };
export type FieldPackModel = {
  objects: FieldPackObject[];
  finishNames: Record<string, string>;
  // The Plan tab's drawing, built on the server (plan/plan-drawing.ts fieldPlanData).
  plan: FieldPlanData;
  // EZD-1406: the Measure tab's snap targets by floor id, built on the server (measure-targets.ts). Missing in a pack
  // this phone stored before EZD-1406, read as none (points stay where they are tapped).
  measure?: Record<string, MeasureTarget[]>;
};

// EZD-1406 (S17 "Plan canvas: tap point ... snaps to walls, corners and cabinets"; vault/build/assumptions/EZD-1406.md
// Settled "Snaps"): one thing a measure point snaps to, a wall or a cabinet box, as its outline (model inches, y up:
// x0, y0, x1, y1, ...). Its corners, the middles of its sides and its sides are the snaps. `name` picks its name in
// the readout (field.pack.measure.object.<name>); `code` is a cabinet's code (SB36), null for a wall.
export type MeasureTarget = { id: string; name: MeasureTargetName; code: string | null; outline: number[] };
export const MEASURE_TARGET_NAMES = [
  'wall',
  'base',
  'wall_cabinet',
  'tall',
  'vanity',
  'sink_base',
  'drawer_base',
  'corner_blind',
  'appliance_panel',
  'filler',
  'panel',
  'corner',
  'shelf',
] as const;
export type MeasureTargetName = (typeof MEASURE_TARGET_NAMES)[number];

export type FieldPack = {
  issueId: string;
  // EZD-1412: the model_version the pack was issued from; each queued action names it (stale-actions.ts withBase), so
  // the server can flag one made on an older version. Missing in a pack this phone stored before EZD-1412.
  modelVersionId?: string;
  // The sent version the pack was issued from ("Version N"); null for a version with no send number
  // (vault/build/assumptions.md EZD-1404).
  revision: { kind: 'version' | 'rev'; no: number } | null;
  issuedAt: string;
  note: string | null;
  rooms: FieldPackRoom[];
  // The pack's tasks that are still open (EZD-1409: published, not done).
  openTasks: number;
  // EZD-1409: the pack's published and done tasks in phase order. Missing in a pack this phone stored before
  // EZD-1409 (lib/pwa/project-cache.ts), read as none.
  tasks?: FieldPackTask[];
  // EZD-1405: the drawing. Missing in a pack this phone stored before EZD-1405, read as no drawing.
  model?: FieldPackModel;
  // EZD-1406 (S17 Tolerance notice "Tolerance = the one company tolerance in 15d"): the company's effective
  // Measurement tolerance in inches, 1/2" while it is Not set (lib/imports/review-conflicts.ts reviewTolerance).
  // Missing in a pack this phone stored before EZD-1406, read as 1/2".
  tolerance?: number;
  // EZD-1410: the project's photo pins, oldest first. Missing in a pack this phone stored before EZD-1410, read as none.
  pins?: FieldPackPin[];
};

// EZD-1410 (S17 Photo pin "Tap opens photo + note"; Layers "Photo pins"): one photo pin of the project (a field_pin of
// kind note) where the plan draws it. xy is model inches (y up); roomId the room chip it was placed on (null for All);
// changeId the field action that recorded it, so this phone drops its own queued copy once the pack carries it. The
// photo is read on a tap (GET /api/projects/<id>/field-pins/<pin>/photo); `by` is the placer's name.
export type FieldPackPin = {
  id: string;
  changeId: string | null;
  xy: { x: number; y: number };
  roomId: string | null;
  note: string | null;
  photo: boolean;
  by: string | null;
  at: string;
};

export type FieldPackView = {
  projectName: string;
  clientName: string | null;
  pack: FieldPack | null;
};

// EZD-1407 (S17 Permissions "Flag conflict to office: Flag conflict. Send measurement: Send field measurement"): which
// of the Measure sheet's two buttons the member holds.
export type SendCan = { canSend: boolean; canFlag: boolean };
