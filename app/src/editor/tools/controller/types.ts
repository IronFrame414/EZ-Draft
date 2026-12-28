// EZD-1919: the drawing controller's public types, moved out of drawing-controller.ts, which re-exports them.
import type {
  ChipSide,
  DoorSwing,
  OpeningData,
  OpeningOffsets,
  PickShape,
  Point,
  SketchShape,
  SnapSettings,
  UtilityToMove,
  WallObject,
} from '@ezdraft/geometry';
import type { PhaseSource } from '../../../lib/plan/phase-view';
import type { IpadDrawing } from '../../../lib/profile/profile';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ShortcutBindings } from '../../../lib/defaults/shortcut-keys';
import type { ModelStore } from '../../model/model-store';
import type { FloorChoice } from '../../floors/floors';
import type { PlanCanvasHandle } from '../../plan/controller';
import type { PlanPointerEvent } from '../../plan/input';
import type { SelectionController } from '../../selection/selection-controller';
import type { TypedValues } from '../../typed-entry/typed-entry';
import type {
  DrawingToolId,
  FixtureChoice,
  GapBox,
  PickState,
  SelectionEntry,
  SelectionFrame,
  SnapMarker,
} from '../index';
import type { CabinetChoice } from '../../cabinets/cabinet-tool';
import type { DimensionMode } from '../dimension-tool';
import type { SketchSave } from '../sketch-save';

export type DrawingFrame = {
  rect: boolean;
  from: Point | null;
  to: Point | null;
  marker: SnapMarker | null;
  anchor: Point | null;
  referenceDirection: Point | null;
  wallDirection: Point | null;
  opening: OpeningFrame | null;
  preview?: readonly PickShape[];
  selection?: SelectionFrame | null;
  sketch?: SketchFrame;
  // EZD-231: the distance between `from` and `to` while measuring.
  measure?: string;
};

// EZD-223: the page's sketch strokes and the stroke being drawn, in model inches. EZD-2037: the open floor's strokes;
// `selected` is the stroke the Sketch tool picked (drawn highlighted).
export type SketchFrame = {
  shapes: readonly SketchShape[];
  live: readonly Point[] | null;
  selected?: SketchShape | null;
};

export type OpeningFrame = {
  data: OpeningData;
  host: WallObject;
  offsets: OpeningOffsets | null;
  owned: boolean;
  chipSide: DoorSwing;
  dot: boolean;
  chips: boolean;
};

export type SelectionLink = Pick<SelectionController, 'getUi' | 'select' | 'subscribe'> &
  Partial<Pick<SelectionController, 'pickAt' | 'onDoubleClick'>>;

export type DrawingUi = {
  readonly enabled: boolean;
  readonly tool: DrawingToolId | null;
  readonly pick: PickState;
  readonly boxes: readonly GapBox[];
  readonly gapMessage: { readonly wallIds: readonly string[]; readonly key: MessageKey } | null;
  readonly lastLength: number | null;
  readonly doorTarget: 'arc' | 'dot' | null;
  readonly openingWidth: number | null;
  readonly entry: SelectionEntry | null;
  readonly fixtureChoice: FixtureChoice | null;
  readonly utilities: readonly UtilitiesMoved[] | null;
  // EZD-216: the Dimension tool's Linear / Angular switch while it is on, and the in-place text box when open.
  readonly dimensionMode?: DimensionMode | null;
  readonly textBox?: TextBoxUi | null;
  // EZD-3057: the catalog item id the Cabinet tool's picker chose while it is on; null or absent with none.
  readonly cabinetChoice?: string | null;
};

// EZD-216 (Q-0683 (a); Q-0687 (b)): the in-place box, at a model point. A note's box takes several lines; a
// dimension's override one. `seq` changes on each open, so the box mounts fresh.
export type TextBoxUi = {
  readonly at: Point;
  readonly initial: string;
  readonly multiline: boolean;
  readonly seq: number;
};

export type UtilitiesMoved = {
  readonly fixtureId: string;
  readonly utilities: readonly UtilityToMove[];
};

export type ToolKeyEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target: unknown;
};

export type DrawingHandle = Pick<
  PlanCanvasHandle,
  | 'getCursor'
  | 'getPixelsPerInch'
  | 'modelToScreen'
  | 'onCameraChange'
  | 'setPointerReceiver'
  | 'setHoverMode'
  | 'getHoveredWallId'
  | 'wallAt'
  // EZD-902: the shown architect reference, which every tool snap joins.
  | 'referenceSnap'
>;

export type DrawingDeps = {
  handle: DrawingHandle;
  store: ModelStore;
  viewer: { appUserId: string; canEdit: boolean };
  onMessage: (key: MessageKey) => void;
  newId?: () => string;
  now?: () => string;
  snapSettings?: () => Readonly<SnapSettings>;
  // EZD-223: the user's iPad drawing setting (null in the database reads as finger), and a millisecond clock.
  ipadDrawing?: () => IpadDrawing;
  clock?: () => number;
  // EZD-214: the phase view; hidden walls are not snapped to (Q-0671 (a)) and new objects take its status (AC-1).
  phase?: PhaseSource;
  // EZD-6001 D-Wire: the floor the user chose; without it new objects go on the lowest floor.
  floors?: FloorChoice;
  // EZD-222 (S15d Keyboard shortcuts): the company key map in force, read on every key; the default map without it.
  keys?: () => ShortcutBindings;
  // EZD-3003: the project's Defaults wall height, read when a wall is made; null or absent makes 96" walls.
  wallHeight?: () => number | null;
  // EZD-3058: the project's Defaults island base height (the raw value, checked in tools/controller/cabinet.ts),
  // stored on an island run the Cabinet tool starts; absent or not a positive number makes 34 1/2".
  islandBaseHeight?: () => unknown;
  // EZD-3058: the open project's effective Defaults. When given, the wall height (EZD-3003, wallHeightOf) and the
  // island base height are read from it, unless wallHeight or islandBaseHeight is given.
  defaults?: () => Readonly<Record<string, unknown>>;
  // EZD-2037 (Q-0916): sketch strokes are saved with the project on the markup layer; without it they stay on the
  // page only (tests).
  sketchSave?: SketchSave;
  // EZD-811: the project the Detail callout tool opens detail pages of, and how a page is opened (tests); without it
  // the tool opens the detail page of the plan page's own project (/projects/<id>), so the editor's first download
  // carries nothing for it.
  detailCallout?: { projectId: string; open: (href: string) => void };
};

export type DrawingController = {
  getUi(): DrawingUi;
  subscribe(listener: () => void): () => void;
  getFrame(): DrawingFrame | null;
  onFrame(listener: (frame: DrawingFrame | null) => void): () => void;
  selectTool(id: DrawingToolId | null): void;
  typed(values: TypedValues): void;
  keyDown(e: ToolKeyEvent): boolean;
  startPick(wallIds: readonly string[]): void;
  keep(wallIds: readonly string[]): void;
  showGap(wallIds: readonly string[]): void;
  spaceTap(): boolean;
  attachSelection(link: SelectionLink | null): void;
  claimSelectPointer(event: PlanPointerEvent): boolean;
  startDrag(ids: readonly string[], press: Point): void;
  dragPointer(event: PlanPointerEvent): void;
  startChipEntry(side: ChipSide): void;
  cancelEntry(): void;
  setFixtureChoice(choice: FixtureChoice): void;
  // EZD-3057: the Cabinet tool's picked standard configuration (null: none).
  setCabinetChoice(choice: CabinetChoice | null): void;
  dismissUtilities(): void;
  // EZD-216: the Linear / Angular switch; the box on a dimension or note (false when there is none to edit); the
  // box's commit (false when the text is refused and the box stays open) and cancel.
  setDimensionMode(mode: DimensionMode): void;
  openTextEdit(id: string, initial?: string): boolean;
  commitText(value: string): boolean;
  cancelText(): void;
  // EZD-225 (S03:143; S06:78): the lock went to someone else. What is half drawn or dragged ends as Escape ends
  // it, nothing is committed, the tool becomes Select and every edit stays off for this controller's life.
  pause(): void;
  dispose(): void;
};
