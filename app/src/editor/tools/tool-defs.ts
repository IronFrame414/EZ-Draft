// Drawing tool definitions (EZD-210a; vault/plans/EZD-210a.md section 3 C1-C8; 04 Tool rail; Q-0570; Q-0588 (a)).
// Pure: no React, no DOM.
// EZD-212b (vault/plans/EZD-212b.md D1).
// EZD-234 Build (S03 Fixtures; phase-02.md EZD-234; AC-EZD-234-2): the Fixtures tool (F), placed from its panel with no
// typed bar.
// EZD-223 (S03 Sketch; S15d Reset to default map "S Sketch"; board S03Plan rail `draw` "Sketch"): the Sketch tool (S),
// with no typed bar.
// EZD-216 (S03 rail Dimension, Text): the Dimension (L) and Text (T) tools, with no typed bar (their entry is text).
// EZD-232 (S03 rail Revision cloud; 04 Tool rail "Revision cloud | Q"): the Revision cloud tool (Q), with no typed bar.
// EZD-743 (Q-0561; vault/build/assumptions/EZD-743.md): the Duct run tool, turned on from the Fixtures panel's
// Mechanical section (not the rail), with the wall tool's typed bar (Length, Angle).
import type { ModelObject, ObjectStatus, Point, WallObject } from '@ezdraft/geometry';
import type { RailTool } from '../../components/shell/rail-types';
import type { MessageKey } from '../../server/messages/catalog';
import {
  TURN_ANGLE_FIELD,
  WALL_LENGTH_FIELD,
  type TypedLengthField,
  type TypedTool,
  type TypedValues,
} from '../typed-entry/typed-entry';

export type DrawingToolId =
  | 'wall'
  | 'room-rect'
  | 'door'
  | 'window'
  // EZD-650: the Garage door tool, the door and window tool's third kind (no key).
  | 'garage-door'
  // EZD-3062: the Cased opening tool, the door and window tool's cased-opening kind (no leaf, no swing).
  | 'cased-opening'
  | 'move'
  | 'fixtures'
  | 'dimension'
  | 'text'
  | 'sketch'
  | 'revision-cloud'
  | 'measure'
  | 'cabinets'
  | 'countertops'
  | 'electrical'
  | 'duct'
  // EZD-811: the Detail callout tool (X), armed from the rail's Detail button on the Plan tab.
  | 'detail-callout'
  // EZD-3057: the Plan's Cabinet tool (C): pick a standard configuration, click near a wall.
  | 'cabinet'
  // EZD-3040b: the Plan's Devices tool (E): the device toolbar's placing items, without Electrical mode.
  | 'devices'
  // EZD-3060: the Plan's Room line tool (I): a non-wall line that closes or splits rooms.
  | 'room-line'
  // EZD-3061: the Plan's Ceiling light tool and Floor and ceiling items tool: ceiling- and floor-hosted devices.
  | 'ceiling-light'
  | 'floor-ceiling-items';
export type TypedDrawingToolId = Exclude<
  DrawingToolId,
  | 'fixtures'
  | 'dimension'
  | 'text'
  | 'sketch'
  | 'revision-cloud'
  | 'measure'
  | 'cabinets'
  | 'countertops'
  | 'electrical'
  | 'detail-callout'
  | 'cabinet'
  | 'devices'
  | 'ceiling-light'
  | 'floor-ceiling-items'
>;

export const WIDTH_FIELD: TypedLengthField = {
  id: 'width',
  label: 'office.typed.field.width',
  kind: 'length',
  lengthKind: 'wall_room',
  optional: false,
};
export const DEPTH_FIELD: TypedLengthField = {
  id: 'depth',
  label: 'office.typed.field.depth',
  kind: 'length',
  lengthKind: 'wall_room',
  optional: false,
};

export const WALL_TOOL: TypedTool = {
  id: 'wall',
  icon: 'view_column_2',
  fields: [WALL_LENGTH_FIELD, TURN_ANGLE_FIELD],
};
export const ROOM_RECT_TOOL: TypedTool = {
  id: 'room-rect',
  icon: 'rectangle',
  fields: [WIDTH_FIELD, DEPTH_FIELD],
};

// EZD-211a Build step 7 (vault/plans/EZD-211a.md section 1 Decided "Fields and tools"; Q-0636; Q-0630 09 row 14).
export const OFFSET_LEFT_FIELD: TypedLengthField = {
  id: 'offsetLeft',
  label: 'office.typed.field.offset_left',
  kind: 'length',
  lengthKind: 'other',
  optional: true,
};
export const OFFSET_RIGHT_FIELD: TypedLengthField = {
  id: 'offsetRight',
  label: 'office.typed.field.offset_right',
  kind: 'length',
  lengthKind: 'other',
  optional: true,
};
export const OPENING_WIDTH_FIELD: TypedLengthField = {
  id: 'width',
  label: 'office.typed.field.width',
  kind: 'length',
  lengthKind: 'positive',
  optional: true,
};

export const DOOR_TOOL: TypedTool = {
  id: 'door',
  icon: 'door_front',
  fields: [OFFSET_LEFT_FIELD, OFFSET_RIGHT_FIELD, OPENING_WIDTH_FIELD],
};
export const WINDOW_TOOL: TypedTool = {
  id: 'window',
  icon: 'window',
  fields: [OFFSET_LEFT_FIELD, OFFSET_RIGHT_FIELD, OPENING_WIDTH_FIELD],
};
// EZD-650 (phase-57 EZD-650 "Garage door as a third kind in the door and window tool"): the door's typed bar.
export const GARAGE_DOOR_TOOL: TypedTool = { ...WINDOW_TOOL, id: 'garage-door', icon: 'home_work' };
// EZD-3062 (2.5D build spec "Model data > Opening" kind cased opening): the door's typed bar
// (vault/build/assumptions/EZD-3062.md, icon and rail place).
export const CASED_OPENING_TOOL: TypedTool = { ...DOOR_TOOL, id: 'cased-opening', icon: 'crop_square' };

export const DISTANCE_FIELD: TypedLengthField = {
  id: 'distance',
  label: 'office.typed.field.distance',
  kind: 'length',
  lengthKind: 'other',
  optional: false,
};

export const MOVE_TOOL: TypedTool = { id: 'move', icon: 'open_with', fields: [DISTANCE_FIELD] };

export const MOVE_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'move',
  icon: 'open_with',
  label: 'office.tool.move',
  shortcut: 'M',
};

// EZD-743: a duct run's typed bar is the wall tool's.
export const DUCT_TOOL: TypedTool = {
  id: 'duct',
  icon: 'hvac',
  fields: [WALL_LENGTH_FIELD, TURN_ANGLE_FIELD],
};

// EZD-3060 (AC-EZD-3060-3 "the keyboard path the Wall tool has"): a room line's typed bar is the wall tool's.
export const ROOM_LINE_TOOL: TypedTool = {
  id: 'room-line',
  icon: 'remove',
  fields: [WALL_LENGTH_FIELD, TURN_ANGLE_FIELD],
};

export const DRAWING_TOOLS: Readonly<Record<TypedDrawingToolId, TypedTool>> = {
  wall: WALL_TOOL,
  'room-rect': ROOM_RECT_TOOL,
  door: DOOR_TOOL,
  window: WINDOW_TOOL,
  'garage-door': GARAGE_DOOR_TOOL,
  'cased-opening': CASED_OPENING_TOOL,
  move: MOVE_TOOL,
  duct: DUCT_TOOL,
  'room-line': ROOM_LINE_TOOL,
};

// EZD-3057: the Plan's Cabinet tool. Its key is C; the Cabinets screen (below) moved to Y.
export const CABINET_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'cabinet',
  icon: 'view_week',
  label: 'office.tool.cabinet',
  shortcut: 'C',
};

// EZD-3040b (ticket "E opens the electrical device tools on the Plan"; AC-EZD-3040b-1): the Plan's Devices tool. Its
// key is E; Electrical mode (below) moved to Shift+J (vault/build/assumptions/EZD-3040b.md).
export const DEVICES_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'devices',
  icon: 'radio_button_checked',
  label: 'office.tool.devices',
  shortcut: 'E',
};

// EZD-3061 (2.5D build spec "Tools by view" Plan "Ceiling light, Floor and ceiling items"; "Placement behavior"
// "Ceiling item: clicking in plan places it at the room's ceiling height"): the Plan's tools that place ceiling-hosted
// lights, and floor- or ceiling-hosted items, at the click. Keys Shift+G and Shift+F (vault/build/assumptions/
// EZD-3061.md); EZD-3069 (2.5D build spec "Editing" "L light") moved Ceiling light to L.
export const CEILING_LIGHT_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'ceiling-light',
  icon: 'light',
  label: 'office.tool.ceiling_light',
  shortcut: 'L',
};
export const FLOOR_CEILING_ITEMS_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'floor-ceiling-items',
  icon: 'mode_fan',
  label: 'office.tool.floor_ceiling_items',
  shortcut: 'Shift+F',
};

export const DRAWING_RAIL_TOOLS: readonly RailTool[] = [
  MOVE_RAIL_TOOL,
  { kind: 'tool', id: 'wall', icon: 'view_column_2', label: 'office.tool.wall', shortcut: 'W' },
  // EZD-3060 (ticket "a Room line tool to the Plan rail next to Wall"; vault/build/assumptions/EZD-3060.md): right
  // after Wall; Plan only (the 3D and Render rails leave it out).
  {
    kind: 'tool',
    id: 'room-line',
    icon: 'remove',
    label: 'office.tool.room_line',
    shortcut: 'I',
  },
  {
    kind: 'tool',
    id: 'room-rect',
    icon: 'rectangle',
    label: 'office.tool.room_rect',
    shortcut: 'R',
  },
  { kind: 'tool', id: 'door', icon: 'door_front', label: 'office.tool.door', shortcut: 'D' },
  { kind: 'tool', id: 'window', icon: 'window', label: 'office.tool.window', shortcut: 'N' },
  { kind: 'tool', id: 'fixtures', icon: 'wash', label: 'office.tool.fixtures', shortcut: 'F' },
  // EZD-216 (04 Tool rail; board S03Plan rail "Dimension (L)" straighten, "Text (T)" title, before Sketch).
  {
    kind: 'tool',
    id: 'dimension',
    icon: 'straighten',
    label: 'office.tool.dimension',
    // EZD-3069: Shift+N (L is the Ceiling light tool).
    shortcut: 'Shift+N',
  },
  { kind: 'tool', id: 'text', icon: 'title', label: 'office.tool.text', shortcut: 'T' },
  { kind: 'tool', id: 'sketch', icon: 'draw', label: 'office.tool.sketch', shortcut: 'S' },
  // EZD-232 (04 Tool rail order: Text, Sketch, Detail callout, Revision cloud; not in the S03 mockup).
  {
    kind: 'tool',
    id: 'revision-cloud',
    icon: 'cloud',
    label: 'office.tool.revision_cloud',
    shortcut: 'Q',
  },
  // EZD-3057 (2.5D build spec "Tools by view" Plan "Cabinet"; vault/build/assumptions/EZD-3057.md): in the rail's end
  // group with Cased opening and Garage door, so the full rail keeps its order (DrawingRail.tsx atEnd); the 3D and
  // Render rails leave it out.
  CABINET_RAIL_TOOL,
  // EZD-3062 (vault/build/assumptions/EZD-3062.md): before Garage door, so Garage door stays last and the rail on
  // board S03Plan keeps its order; the door and window tool places it.
  {
    kind: 'tool',
    id: 'cased-opening',
    icon: 'crop_square',
    label: 'office.tool.cased_opening',
  },
  // EZD-650 (vault/build/assumptions/EZD-650.md): last of the drawing tools, with no key, so the rail on board S03Plan
  // keeps its order; the door and window tool places it.
  { kind: 'tool', id: 'garage-door', icon: 'home_work', label: 'office.tool.garage_door' },
  // EZD-3040b (2.5D build spec "Tools by view"; audit reversal 5 "modes become layers"; vault/build/assumptions/
  // EZD-3040b.md): the device placing tools on the Plan, without Electrical mode. Last, after Garage door, so the rail
  // on board S03Plan keeps its order; Plan only (the 3D and Render rails leave it out).
  DEVICES_RAIL_TOOL,
  // EZD-3061 (2.5D build spec "Tools by view" Plan "Ceiling light, Floor and ceiling items"; vault/build/assumptions/
  // EZD-3061.md): after Devices, so the rail on board S03Plan keeps its order; Plan only.
  CEILING_LIGHT_RAIL_TOOL,
  FLOOR_CEILING_ITEMS_RAIL_TOOL,
];

// EZD-231 (04 Tool rail Measure; S06 Measure "Allowed in view only"): on every viewer's rail, after the drawing tools.
export const MEASURE_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'measure',
  icon: 'straighten',
  label: 'office.tool.measure',
  shortcut: 'Shift+L',
};

// EZD-404 (S04 Entry points "Cabinets (C) tool on the rail"; S04 Permissions "View projects: view runs, plan strip,
// elevation"; board S04 rail, after Window): opens the cabinet run screen. Like Measure it is on every viewer's rail
// and never paused, so it is not one of the drawing tools.
export const CABINETS_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'cabinets',
  icon: 'kitchen',
  label: 'office.tool.cabinets',
  // EZD-3057: C is the Plan's Cabinet tool now; the screen's key is Y (vault/build/assumptions/EZD-3057.md).
  shortcut: 'Y',
};

// EZD-412 (S04b Entry points "Countertops (K) tool on the rail"; S04b Permissions "View projects: view pieces"; S15d
// Reset to default map "K Countertops"; board S04bCountertops rail, after Cabinets): opens the countertop screen. Like
// Cabinets it is on every viewer's rail and never paused, so it is not one of the drawing tools.
export const COUNTERTOPS_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'countertops',
  icon: 'dashboard',
  label: 'office.tool.countertops',
  shortcut: 'K',
};

// EZD-601 (S06 Controls "Electrical tool (E) | Standard rail | Enters electrical mode. | Pressed state. Shortcut E";
// S06 Permissions "View plan, circuits, load calc, panel schedule ...: View projects"; board S06Electrical rail, the
// bolt after Cabinets): electrical mode. Like Cabinets it is on every viewer's rail and never paused, so it is not
// one of the drawing tools.
export const ELECTRICAL_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'electrical',
  icon: 'bolt',
  label: 'office.tool.electrical',
  // EZD-3040b: E is the Plan's Devices tool now; Electrical mode's key is Shift+J (assumptions/EZD-3040b.md).
  shortcut: 'Shift+J',
};

/** The tools that need no Edit model and stay on in view only (S06 States "selecting, panning, zooming, measuring"). */
export const VIEW_TOOL_IDS: readonly DrawingToolId[] = [
  'measure',
  'cabinets',
  'countertops',
  'electrical',
  // EZD-811: a bubble opens its detail for any viewer (S10 "read-only where editing is not allowed").
  'detail-callout',
];

// `at` is the snapped model point; `enter` and `escape` arrive only when the typed layer did not handle them.
export type ToolInput =
  | { type: 'move'; at: Point }
  | { type: 'press'; at: Point }
  | { type: 'release'; at: Point }
  | { type: 'double' }
  | { type: 'typed'; values: TypedValues }
  | { type: 'enter' }
  | { type: 'escape' };

// EZD-214: `status` is the phase view's status for new walls (S03 Status bar "View"); Existing when not given.
export type ToolContext = {
  level: string;
  newId: () => string;
  objects: readonly ModelObject[];
  status?: ObjectStatus;
  // EZD-3003 (2.5D build spec "Project and levels": defaultWallHeight): the project's wall height for new walls;
  // 96" without it.
  wallHeight?: number;
};

// `walls` are the new or changed walls to pass to `wallEditChanges`.
export type ToolStep<S> = {
  state: S;
  walls: WallObject[];
  message: MessageKey | null;
  exit: boolean;
};

// EZD-3049 (2.5D build spec "Tools by view", Elevation "Select, Electrical"; ticket "the wall device kinds (receptacle,
// GFCI, dedicated receptacle, switch, 3-way, dimmer). E selects the tool"; vault/build/assumptions/EZD-3049.md): the
// Elevation screen's Electrical tool. Its own id, since `electrical` is Electrical mode (Shift+J); its key is the key
// map's Devices key (E), the Plan's device placing tool, so a company's change to it carries over.
export const ELEVATION_ELECTRICAL_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-electrical',
  icon: 'bolt',
  label: 'office.tool.electrical',
  shortcut: 'E',
};
/** The key map command whose key turns the Elevation's Electrical tool on. */
export const ELEVATION_ELECTRICAL_COMMAND = 'devices';
/** The kinds the Elevation's Electrical tool places, in the ticket's order (a duplex receptacle first). */
export const ELEVATION_DEVICE_KINDS = [
  'receptacle_duplex',
  'receptacle_gfci',
  'receptacle_dedicated',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
] as const;
export type ElevationDeviceKind = (typeof ELEVATION_DEVICE_KINDS)[number];

// EZD-3050 (2.5D build spec "Tools by view", Elevation "Select, Electrical, Wall lights, Plumbing, Cabinet"; ticket
// "L selects Wall lights in the Elevation view; the Plumbing tool has no key in the spec";
// vault/build/assumptions/EZD-3050.md): the Elevation screen's Wall lights and Plumbing tools. Wall lights places a
// wall sconce; its key is the key map's light key (the recessed light row, L); EZD-3069 made L the Plan's Ceiling
// light key too. Plumbing places the wall-hosted plumbing kinds; the spec gives it no key, so it takes the
// key map's Fixtures key (F), the Plan's plumbing fixtures tool, as EZD-1708 gives every rail tool a key.
export const ELEVATION_WALL_LIGHTS_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-wall-lights',
  icon: 'light',
  label: 'office.tool.wall_lights',
  shortcut: 'L',
};
/** The key map command whose key turns the Elevation's Wall lights tool on. */
export const ELEVATION_WALL_LIGHTS_COMMAND = 'recessed-light';
export const ELEVATION_PLUMBING_RAIL_TOOL: RailTool = {
  kind: 'tool',
  id: 'elevation-plumbing',
  icon: 'faucet',
  label: 'office.tool.plumbing',
  shortcut: 'F',
};
/** The key map command whose key turns the Elevation's Plumbing tool on. */
export const ELEVATION_PLUMBING_COMMAND = 'fixtures';
// The Plumbing tool's kinds: the ice maker box, then the wall fixtures. Types only: the list is the lazy Elevation
// screen's (ElevationView.tsx), out of the editor's first load.
export type ElevationPlumbingKind = 'ice_maker_box' | 'shower_head' | 'shower_handle';
/** The Elevation screen's placing tools. */
export type ElevationToolName = 'electrical' | 'wall-lights' | 'plumbing';
/** What one Elevation click places. */
export type ElevationPlaceKind = ElevationDeviceKind | 'wall_sconce' | ElevationPlumbingKind;
