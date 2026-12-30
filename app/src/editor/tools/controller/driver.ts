// EZD-1919 (AC-EZD-1919-1): the one driver every drawing tool plugs into. drawing-controller.ts sends each pointer
// event, typed value and key to the tool on through these steps; each tool's state and steps live in its own file
// (`controller/<tool>.ts`) and `registry.ts` lists them. A step a tool leaves out does what the old controller did
// for that tool: no pointer, no frame, a typed value only redraws, Escape and Enter are not taken.
import type { PlanPointerEvent } from '../../plan/input';
import type { TypedValues } from '../../typed-entry/typed-entry';
import type { DrawingToolId } from '../index';
import type { DrawingCore } from './core';
import type { DrawingFrame, ToolKeyEvent } from './types';
import type { WallTool } from './wall';
import type { RoomRectTool } from './room-rect';
import type { OpeningTool } from './opening';
import type { MoveTool } from './move';
import type { FixturesTool } from './fixtures';
import type { SketchTool } from './sketch';
import type { DimensionTool } from './dimension';
import type { TextTool } from './text';
import type { CloudTool } from './cloud';
import type { DetailCalloutTool } from './detail-callout';
import type { DuctTool } from './duct';
import type { MeasureTool } from './measure';
import type { ViewTool } from './view-tools';
import type { CabinetTool } from './cabinet';
import type { RoomLineTool } from './room-line';

export type ToolState =
  | WallTool
  | RoomRectTool
  | OpeningTool
  | MoveTool
  | FixturesTool
  | SketchTool
  | DimensionTool
  | TextTool
  | CloudTool
  | DetailCalloutTool
  | DuctTool
  | MeasureTool
  | ViewTool
  // EZD-3057: the Plan's Cabinet tool.
  | CabinetTool
  // EZD-3060: the Plan's Room line tool.
  | RoomLineTool;

export type ToolDriver<T extends ToolState> = {
  // EZD-231, EZD-404: turns on without Edit model, takes Esc without it and stays on through a pause.
  readonly viewOnly?: boolean;
  // EZD-231: the pointer reaches it without Edit model (Measure).
  readonly pointerWithoutEdit?: boolean;
  // EZD-601: the plan's presses are left to selection (Electrical).
  readonly leavesPresses?: boolean;
  // The plan's hover stays on objects under it (Move, Electrical); 'off' otherwise.
  readonly hoverSelect?: boolean;
  // A model change redraws its frame (door, window, Move).
  readonly followsModel?: boolean;
  init(c: DrawingCore, id: T['id']): T['state'];
  // Run when the tool turns on, after its state is set.
  activate?(c: DrawingCore): void;
  pointer?(c: DrawingCore, t: T, event: PlanPointerEvent): void;
  frame?(c: DrawingCore, t: T): DrawingFrame | null;
  typed?(c: DrawingCore, t: T, values: TypedValues): void;
  // Keys the tool takes first while editing is on (Dimension); true when taken.
  key?(c: DrawingCore, t: T, e: ToolKeyEvent): boolean;
  escape?(c: DrawingCore, t: T): void;
  enter?(c: DrawingCore, t: T): void;
  // EZD-6001 D-Draw-switch: what is half drawn ends as Escape ends it; the tool stays on.
  floorSwitch?(c: DrawingCore, t: T): void;
};

export type ToolDrivers = {
  readonly [K in DrawingToolId]: ToolDriver<Extract<ToolState, { id: K }>>;
};
