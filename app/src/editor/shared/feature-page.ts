// EZD-1913b (editor plan 5.3 "features plug in"): what the plan's features share for the life of one editor page,
// made once before the session opens (as ProjectEditor made them before Ceiling and Electrical moved into features/):
// - EZD-502 (S05 Entry points; AC-EZD-502-1): the plan's surface (Floor, Ceiling, Both). EZD-505: made before the
//   session so selection can leave ceiling items out on Floor; it outlives a reopen (Revert, Retry).
// - EZD-507: the kind each ceiling device tool places next.
// - EZD-602: where the electrical device toolbar puts its armed item's receiver.
// EZD-1913c: and what the editor's other features pass each other (each was ProjectEditor state before the move):
// - the header tab chosen (EZD-1001a, EZD-702a) and each press of a tab (a press of 3D after a failed load tries again);
// - EZD-121 (Q-0700 05): the newest sent version number from a send or a version.sent broadcast;
// - EZD-717: the newest Rev issued on the Sheets screen; EZD-719: a client send numbered Rev N;
// - EZD-301: an upload from the header (the PDF underlay reads the project's files again);
// - EZD-5604b: what createControllers takes from the page (the surface, the Assistant loader).
// - EZD-3155 (AC-EZD-3155-1): the tool the page opens on (`?tool=wall`, Trace by hand), taken once by the first open.
// - EZD-3043: the wall face the Elevation screen shows (openElevation sets it; null: the first face).
// - EZD-3049: the Elevation screen's Electrical tool, on or off, and the kind it places: the rail (in the editor entry)
//   and the canvas (lazy) both read it. EZD-3050: also which of Electrical, Wall lights and Plumbing is on.
//   EZD-3052: or Cabinet, and the standard cabinet configuration it places.
// - EZD-3117: the results of the code check run the list shows (null: none), which the Elevation and 3D screens (both
//   lazy) read for their check markers; the check (use-editor-check.tsx) sets it.
import type { CheckResult } from '@ezdraft/geometry';
import type { EditorView } from '../../components/shell/editor-views';
import type { ToolBase } from '../electrical';
import { createReceiverSlot, type ReceiverSlot } from '../electrical/receiver-slot';
import { createSurfaceSetting, type SurfaceSetting } from '../ceiling/surface';
import type { CabinetChoice } from '../cabinets/cabinet-tool';
import type { CreateControllersDeps } from '../session/create-controllers';
import { createDeviceChoice, type DeviceChoice } from '../tools/ceiling-device-tool';
import type { ElevationDeviceKind, ElevationPlumbingKind, ElevationToolName } from '../tools/tool-defs';
import { assistantPanelModule } from './assistant-module';
import { createListeners, createValueStore, type Listeners, type ValueStore } from './value-store';

export type FeaturePage = {
  readonly surface: SurfaceSetting;
  readonly deviceChoice: DeviceChoice;
  readonly deviceSlot: ReceiverSlot<ToolBase>;
  /** EZD-1913c: the header tab chosen. */
  readonly view: ValueStore<EditorView>;
  /** EZD-1913c: told of every tab press, before the chosen tab changes. */
  readonly viewPressed: Listeners<[EditorView]>;
  /** EZD-1913c: the newest sent version number this page heard of; null until one. */
  readonly sentNo: ValueStore<number | null>;
  /** EZD-1913c: the newest Rev this page saw issued; null until one. */
  readonly issuedNo: ValueStore<number | null>;
  /** EZD-1913c: a client send took this Rev. */
  readonly revSent: Listeners<[number]>;
  /** EZD-1913c: files were uploaded from the header. */
  readonly filesChanged: Listeners;
  /** EZD-1913c: what createControllers takes from the page. */
  readonly controllerDeps: Pick<CreateControllersDeps, 'surface' | 'loadAssistant'>;
  /** EZD-3155: the tool the page opens on, once: the first call answers it, later calls null. */
  takeFirstTool(): 'wall' | null;
  /** EZD-3043: the wall face the Elevation screen shows; null shows the first face. */
  readonly elevationFace: ValueStore<ElevationFaceRef | null>;
  /** EZD-3049: the Elevation screen's Electrical tool (off, a duplex receptacle, until the rail or E turns it on). */
  readonly elevationTool: ValueStore<ElevationTool>;
  /** EZD-3117: the results of the check run shown (null while there is none), for the Elevation and 3D markers. */
  readonly checkResults: ValueStore<readonly CheckResult[] | null>;
};

/**
 * EZD-3049: the Elevation's Electrical tool: on (Select when off) and the wall device kind a click places.
 * EZD-3050: which placing tool is on (absent: Electrical) and the Plumbing tool's kind (absent: an ice maker box).
 * EZD-3052: the Cabinet tool's chosen cabinet.
 */
export type ElevationTool = {
  readonly on: boolean;
  readonly kind: ElevationDeviceKind;
  readonly tool?: ElevationToolName;
  readonly plumbing?: ElevationPlumbingKind;
  /** EZD-3052: the Cabinet tool's chosen standard configuration (absent: none chosen yet). */
  readonly cabinet?: CabinetChoice;
};

/**
 * EZD-3043: one wall face, as the Elevation screen names it.
 * EZD-3053: or one side of an island or peninsula run (front, back, left end, right end; the run's own frame).
 */
export type ElevationFaceRef =
  | { readonly wallId: string; readonly side: 'left' | 'right' }
  | { readonly runId: string; readonly side: 'front' | 'back' | 'left' | 'right' };

export function createFeaturePage(
  initialView: EditorView = 'plan',
  initialTool: 'wall' | null = null,
): FeaturePage {
  const surface = createSurfaceSetting();
  let firstTool = initialTool;
  return {
    surface,
    deviceChoice: createDeviceChoice(),
    deviceSlot: createReceiverSlot<ToolBase>(),
    view: createValueStore<EditorView>(initialView),
    viewPressed: createListeners<[EditorView]>(),
    sentNo: createValueStore<number | null>(null),
    issuedNo: createValueStore<number | null>(null),
    revSent: createListeners<[number]>(),
    filesChanged: createListeners(),
    controllerDeps: { surface, loadAssistant: () => assistantPanelModule.load() },
    elevationFace: createValueStore<ElevationFaceRef | null>(null),
    // EZD-3052: no field-by-field equality (kept small for the editor's first load, Q-0814): every set is a user's
    // press or choice that changes the tool, and one that does not only draws the rail and card again.
    elevationTool: createValueStore<ElevationTool>({ on: false, kind: 'receptacle_duplex' }),
    checkResults: createValueStore<readonly CheckResult[] | null>(null),
    takeFirstTool() {
      const tool = firstTool;
      firstTool = null;
      return tool;
    },
  };
}
