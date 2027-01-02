// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room. A wall
// picker and previous and next buttons switch walls"; "UI requirements > Screen layout": "Left panel: ... walls and
// layers in Elevation"; AC-EZD-3043-2, -3, -5): the Elevation screen's two parts.
// - The left panel is the wall picker: one button per face (elevationFaces, by wall number then side), the shown one
//   marked current.
// - The canvas has Previous and Next, which step through the list and wrap at its ends, the face's name between them,
//   and the face's drawing: for now the wall's outline at its inside length by its height, in elevation inches (x left
//   to right for the viewer, EZD-3016; y up from the floor). Openings, cabinets, devices and dimensions are EZD-3044
//   to EZD-3047.
// - EZD-3046: the face's devices at true height (faceDevices: each symbol centred on its offset for the viewer and its
//   height to centre), grouped under their model layer (Electrical, Lighting, Plumbing; Demo for a demo device) so
//   the layer panel can hide a group. A demo device's lines are dashed (the demo style).
// - EZD-3044: the face's wall outline (its top cut under a slope), floor line, openings and the room's ceiling outline
//   (wallFaceElevation). The drawing's box grows to the highest point drawn (a tray or a vault's ridge). A demo wall
//   or opening is dashed.
// - Both read the face the page holds (FeaturePage.elevationFace, set by a pick, a step or openElevation); a held face
//   that is no longer in the list shows the first one. A level with no wall faces shows the empty state.
// Words (labels, empty state) are in vault/build/assumptions/EZD-3043.md.
// - EZD-3048 ("UI requirements > Screen layout": "Left panel: ... walls and layers in Elevation"; AC-EZD-3048-1 to -4):
//   the left panel has two sections: Walls (the picker above, the same list Previous and Next step through) and Layers,
//   the ten model layers as buttons with eyes on the session's one layer store (controllers.layers.modelLayers(), the
//   store the Plan's panel and 3D read), so a layer turned off here is off there. A hidden layer's items are not drawn
//   (devices by their layer, openings by modelLayerOf, so a demo door follows Demo); nothing drawn can be picked. The
//   Walls layer hides only the wall's fill: the outline and the floor line always stay, so the view is never blank
//   (vault/build/assumptions/EZD-3048.md). The ceiling outline and soffits are on no layer and always draw.
// - EZD-3045 ("Shows ... cabinets with doors, drawers and toe kick, counters"; AC-EZD-3045-1 to -4): the face's
//   cabinets (faceCabinets: each box at its offset for the viewer from its bottom to its top, its door and drawer
//   faces, the toe kick under base and tall boxes, appliance spaces outlined with their code) and its counter slabs,
//   grouped under their model layer (Base, Wall and Tall cabinets; Demo for a demo cabinet, dashed), drawn over the
//   wall and under the devices. Counters are on Base cabinets (vault/build/assumptions/EZD-3045.md).
// - EZD-3047 (Dimensions: wall height, base cabinet and counter height, wall cabinet height and top, height to centre
//   of each device, overall inside length; AC-EZD-3047-4): the face's dimensions (elevationDimensions), drawn over
//   everything in one group under the Dimensions layer, so turning that layer off hides them all and leaves the rest.
//   Their text turns with its line. The drawing's box grows to hold them.
// - EZD-3049 (2.5D build spec "Placement behavior": "Device in elevation: clicking the wall places the item at the
//   click's offset and its default height, not the click's height"; "Tools by view", Elevation "Electrical"; behavior
//   tests 4 and 5; AC-EZD-3049-1 to -4): with the rail's Electrical tool on (page.elevationTool; E turns it on, Esc
//   or the Select key off) and the viewer free to edit (Edit model and the lock), a click on the drawing places the
//   chosen wall device kind on the shown face (placeInElevation): the click's x turned back into the wall's offset
//   (faceOffsetAt, undoing EZD-3016's mirroring), its y not read, the height and kind from receptaclePlacement (the
//   over-counter rule, EZD-3023) or defaultMountingHeight (EZD-3022). One change on the session's model store, so one
//   undo step, and the Plan and 3D draw it at once. The over-counter notice shows in the editor's notice. A click off
//   the face's inside length places nothing. The tool's card at the bottom left chooses the kind.
// - EZD-3050 (2.5D build spec "Tools by view", Elevation "Wall lights, Plumbing"; AC-EZD-3050-1 to -4): the Wall
//   lights tool (L) places a wall sconce at mounting_wall_sconce, the Plumbing tool an ice maker box at
//   mounting_ice_maker_box or a shower head or handle at its set height, the same way (the click gives the offset,
//   the kind the height). Placing turns on the placed kind's layer if it was off.
// - EZD-3053 (decision "Spec Q9": every side of an island or peninsula run gets its own elevation, "in the Elevation
//   tab's picker with the wall faces"; AC-EZD-3053-4): the picker lists the wall faces, then each island and
//   peninsula run's sides (runSideFaces: front, back, left end, right end, less a peninsula's attached end), and
//   Previous and Next step through the one list. A run side draws runSideElevation: the floor line, the boxes on
//   their toe kick (doors and drawers on the front, plain panels elsewhere), the counter slab in front and the
//   dimensions. Placing and dragging devices stay on wall faces (run side devices are EZD-3054). Labels are in
//   vault/build/assumptions/EZD-3053.md.
// - EZD-3054 (decision "Spec Q9": devices are placed on an island or peninsula side "the same way as on a wall"; AC-
//   EZD-3054-1, -2): on a run side the Electrical and Wall lights tools place a device hosted on the run and side
//   (placeOnRunSide: the click's x less the side's cabinetStart is the offset from the viewer's left end of the
//   cabinets, the height the kind's mounting default, no over-counter rule), as one change. The side's devices draw at
//   their true height (runSideDevices) and Select picks and drags them as on a wall face (runSideDragFace).
// - EZD-3052 (2.5D build spec "Tools by view", Elevation "Cabinet"; "Placement behavior" Cabinet; AC-EZD-3052-1 to
//   -4): the Cabinet tool (C) places the standard configuration chosen on its card (the Plan picker's list) on the shown
//   wall face (elevation-cabinet-tool.ts): the click gives the offset, EZD-3020 the final place, the height rules the
//   height. While the pointer (or the placing cursor) is over the face a dashed box shows where it will land. A
//   refusal shows EZD-3020's message. On an island or peninsula side the tool places nothing (cabinets there are the
//   Plan's island runs).
// - EZD-3132 (2.5D build spec "Selections and materials > Wall zones"; AC-EZD-3132-1 to -4): the shown wall face's
//   zones (use-zone-editor.tsx, elevation-zones.tsx): band lines and each zone's selection name and area, seen by every
//   member; a press on a zone selects the wall and opens the Material section at its slot. The Zones tool (after
//   Cabinet, Edit model only) places nothing: its card adds, moves and deletes band lines, a line drags in 1" steps,
//   and the arrows and Delete act on the chosen line; each is one undo step.
import {
  CURRENT_SCHEMA_VERSION,
  isWallFixtureKind,
  parseStoredObject,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import {
  MODEL_LAYERS,
  modelLayerOf,
  type DrawingItem,
  type ModelLayer,
} from '@ezdraft/geometry/drawing';
import { deviceDiscipline } from '@ezdraft/geometry/electrical';
import {
  elevationDimensions,
  elevationFaces,
  faceOffsetAt,
  faceCabinets,
  faceDevices,
  runSideDevicePlacement,
  runSideDevices,
  runSideDragFace,
  runSideElevation,
  runSideFaces,
  runSideOffsetAt,
  wallFaceElevation,
  type ElevationDimension,
  type ElevationFace,
  type FaceElevation,
  type FaceCabinets,
  type FaceDevice,
  type RunSideElevation,
  type RunSideFace,
} from '@ezdraft/geometry/elevations';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type SVGProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { Icon } from '../../components/icon/Icon';
import type { ToolBase } from '../../editor/electrical/DeviceTools';
import { deleteDeviceChanges, placeAtOffset } from '../../editor/electrical/device-toolbar';
import { wallFixtureAtOffset } from '../../editor/edit/wall-fixture-edit';
import type { EditorFeatureContext } from '../../editor/features/types';
import type { InspectorPanelProps } from '../inspector-panel';
import { resolveOpenFloor } from '../../editor/floors/floors';
import { MODEL_LAYER_NAME_KEYS } from '../../editor/layers/model-layer-names';
import type { ModelLayerState } from '../../editor/layers/model-layer-state';
import type { ModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import type { ElevationFaceRef, ElevationTool } from '../../editor/shared/feature-page';
import { useStoreValue } from '../../editor/shared/use-store-value';
import {
  ELEVATION_DEVICE_KINDS,
  type ElevationDeviceKind,
  type ElevationPlaceKind,
  type ElevationPlumbingKind,
  type ElevationToolName,
} from '../../editor/tools/tool-defs';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import {
  ELEVATION_CABINET_COMMAND,
  ELEVATION_ELECTRICAL_COMMAND,
  ELEVATION_PLUMBING_COMMAND,
  ELEVATION_WALL_LIGHTS_COMMAND,
} from './elevation-rail';
import {
  DEFAULT_BINDINGS,
  commandForKey,
  keyOfEvent,
  type KeyEventLike,
  type ShortcutBindings,
} from '../../lib/defaults/shortcut-keys';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import styles from './ElevationView.module.css';
import { elevationMarkers, type ElevationMarker } from './check-markers';
import { useZoneEditor } from './use-zone-editor';
import { zoneFocusOf } from '../../editor/elevation/zone-focus';
import { ZoomStack } from '../../editor/plan/ZoomStack';
import type { CabinetChoice } from '../../editor/cabinets/cabinet-tool';
import {
  cabinetPreviewAt,
  loadElevationCabinets,
  placeCabinetInElevation,
  type CabinetPreview,
} from './elevation-cabinet-tool';
import {
  arrowStep,
  createDeviceDrag,
  nudgeChange,
  pickToleranceIn,
  previewModel,
  type DeviceDragPreview,
  type DragFace,
} from './elevation-drag';
import {
  panBy,
  pinchBox,
  viewBoxOf,
  zoomCentre,
  zoomOf,
  ZOOM_STEP,
  type PinchStart,
  type ViewBox,
  type XY,
} from './elevation-zoom';

// EZD-3053: the plan's pick index works out a wall device's pick point with a part it loads on the first hosted
// device it meets (editor/selection/pick-index.ts, EZD-3013), and holds the device only once that part has arrived.
// A device placed here is the first one on a fresh project, and on a busy machine a press on it came before then, so
// the selection dropped it (the AC-EZD-3051 e2e test). selectWhenPickable selects it again until the index holds it.
// It polls instead of importing that part here: a second importer re-split the editor's first-load chunks past their
// download budget (CLAUDE.md rule 11).
const PICKABLE_RETRY_MS = 100;
const PICKABLE_RETRIES = 50;

/**
 * EZD-3053: a device a press hit and selected, which the selection dropped because the plan's pick index does not
 * hold it yet: selected again every 100 ms for up to 5 s, until it is selected or the selection changes otherwise.
 */
export function selectWhenPickable(
  selection: {
    getUi(): { readonly ids: readonly string[] };
    select(ids: readonly string[]): void;
  },
  id: string,
  later: (f: () => void, ms: number) => void = (f, ms) => void setTimeout(f, ms),
): void {
  const key = () => selection.getUi().ids.map((x) => x.toLowerCase()).join(' ');
  const has = () => key().split(' ').includes(id.toLowerCase());
  if (has()) return;
  const now = key();
  let left = PICKABLE_RETRIES;
  const retry = () => {
    if (key() !== now) return;
    selection.select([id]);
    if (!has() && --left > 0) later(retry, PICKABLE_RETRY_MS);
  };
  later(retry, PICKABLE_RETRY_MS);
}

export type ElevationPartName = 'panel' | 'canvas' | 'inspector';

/** The feature's props: the part and the feature context (the feature draws a part only once ready, with a page). */
export type ElevationPartInput = {
  readonly part: ElevationPartName;
  readonly ctx: EditorFeatureContext;
  /** EZD-3051: the editor's lazy inspector panel, for the inspector part (given by the feature, as 3D's is). */
  readonly Panel?: (props: InspectorPanelProps) => ReactNode;
};

// The drawing's margin around the outline, inches.
const MARGIN_IN = 12;

// Every object of the model that parses, in model order.
function modelObjects(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (r.ok) out.push(r.object);
  }
  return out;
}

/** EZD-3053: one entry of the picker: a wall face or a side of an island or peninsula run. */
export type ElevationEntry = ElevationFace | RunSideFace;
export const isRunSide = (e: ElevationEntry): e is RunSideFace => 'runId' in e;

const sameFace = (f: ElevationEntry, ref: ElevationFaceRef) =>
  f.side === ref.side &&
  (isRunSide(f)
    ? 'runId' in ref && f.runId.toLowerCase() === ref.runId.toLowerCase()
    : 'wallId' in ref && f.wallId.toLowerCase() === ref.wallId.toLowerCase());

const entryKey = (f: ElevationEntry) =>
  isRunSide(f) ? `run:${f.runId}:${f.side}` : `wall:${f.wallId}:${f.side}`;

// The project's island_base_height (EZD-3003), or undefined for geometry's own default.
function islandBaseHeightOf(ctx: EditorFeatureContext): number | undefined {
  const v = ctx.defaults?.get()?.['island_base_height'];
  return typeof v === 'number' ? v : undefined;
}

/**
 * The picker's entries of the open floor (wall faces, then run sides), the index of the one shown (0 when none is held
 * or the held one is gone), and the model.
 */
function useFaces(ctx: EditorFeatureContext): {
  faces: ElevationEntry[];
  at: number;
  model: readonly ModelObject[];
} {
  const store = ctx.ready?.controllers.routed ?? null;
  const objects = useStoreValue(store, (s) => s.getState().objects, null);
  const chosenFloor = useStoreValue(ctx.floors, (f) => f.getState().chosenId, null);
  const held = useStoreValue(ctx.page?.elevationFace, (v) => v.get(), null);
  const islandBase = islandBaseHeightOf(ctx);
  const { faces, model } = useMemo(() => {
    if (objects === null) return { faces: [], model: [] };
    const all = modelObjects(objects);
    const level = resolveOpenFloor(objects, chosenFloor);
    const faces: ElevationEntry[] =
      level === null
        ? []
        : [...elevationFaces(all, level), ...runSideFaces(all, level, islandBase)];
    return { faces, model: all };
  }, [objects, chosenFloor, islandBase]);
  const found = held === null ? -1 : faces.findIndex((f) => sameFace(f, held));
  return { faces, at: found < 0 ? 0 : found, model };
}

function useFaceLabel(): (face: ElevationEntry) => string {
  const t = useT();
  return (face) =>
    isRunSide(face)
      ? t(`office.elevation_view.run_${face.side}`, { run: face.runName })
      : face.number === null
      ? t('office.elevation_view.face_unnumbered', { room: face.roomName })
      : t('office.elevation_view.face', { number: face.number, room: face.roomName });
}

/** Whether a model layer's items draw: an object on no layer (null) always draws. */
export const layerShown = (
  layers: Pick<ModelLayerState, 'get'>,
  layer: ModelLayer | null,
): boolean => layer === null || layers.get(layer).visible;

/**
 * EZD-3048: the model layer of each object of the model (modelLayerOf), by lower-case id; an object it does not hold
 * is on no layer. Every item the elevation draws for an object is shown by its object's layer (elevationItemShown),
 * EZD-3045's cabinets and counters too.
 */
export function elevationLayerIndex(
  model: readonly ModelObject[],
): (objectId: string) => ModelLayer | null {
  const stored: StoredObject[] = model.map((m) => ({
    id: m.id,
    type: m.type,
    schema_version: 0,
    data: m.data,
  }));
  const byId = new Map(stored.map((o) => [o.id.toLowerCase(), modelLayerOf(o, stored)]));
  return (objectId) => byId.get(objectId.toLowerCase()) ?? null;
}

/** Whether the object `objectId` draws in the elevation: its layer's eye is on, or it is on no layer. */
export const elevationItemShown = (
  layerOfId: (objectId: string) => ModelLayer | null,
  objectId: string,
  layers: Pick<ModelLayerState, 'get'>,
): boolean => layerShown(layers, layerOfId(objectId));

/** A layer row's press: its eye flips. Display only, never a model edit (the Plan's rows do the same). */
export const toggleElevationLayer = (layers: ModelLayerState, id: ModelLayer): void =>
  layers.set(id, { visible: !layers.get(id).visible });

/** The session's one model layer store (the Plan's and 3D's), and a string of its ten eyes that changes with them. */
function useModelLayers(ctx: EditorFeatureContext): { layers: ModelLayerState; bits: string } {
  const layers = ctx.ready!.controllers.layers.modelLayers();
  const read = () => MODEL_LAYERS.map((id) => (layers.get(id).visible ? '1' : '0')).join('');
  const bits = useSyncExternalStore(layers.subscribe, read, read);
  return { layers, bits };
}

/** The index `by` steps from `at` in a list of `n`, wrapping at both ends. */
export const stepIndex = (at: number, by: 1 | -1, n: number): number => (at + by + n) % n;

const choose = (ctx: EditorFeatureContext, face: ElevationEntry) =>
  ctx.page?.elevationFace.set(
    isRunSide(face)
      ? { runId: face.runId, side: face.side }
      : { wallId: face.wallId, side: face.side },
  );

// Model inches per point of a symbol's letters (the symbol library's default).
const MODEL_IN_PER_PT = 0.5;
// The layers devices fall under, in the spec's order.
const DEVICE_LAYERS: readonly ModelLayer[] = ['demo', 'electrical', 'lighting', 'plumbing'];

// One drawing item of a symbol, in the y-up group. Text is turned back upright about its point.
function Item({ item }: { item: DrawingItem }): ReactElement | null {
  const cls = item.layer === 'demo' ? `${styles.symbol} ${styles.demo}` : styles.symbol;
  switch (item.kind) {
    case 'line':
      return (
        <line
          className={cls}
          x1={item.from.x}
          y1={item.from.y}
          x2={item.to.x}
          y2={item.to.y}
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'arc':
      // The library's elevation marks use full circles only.
      return (
        <circle
          className={cls}
          cx={item.center.x}
          cy={item.center.y}
          r={item.radius}
          vectorEffect="non-scaling-stroke"
        />
      );
    case 'fill':
      return (
        <polygon
          className={styles.symbolFill}
          points={item.points.map((p) => `${p.x},${p.y}`).join(' ')}
        />
      );
    case 'text':
      return (
        <text
          className={styles.symbolText}
          x={item.at.x}
          y={-item.at.y}
          transform="scale(1 -1)"
          fontSize={item.sizePt * MODEL_IN_PER_PT}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {item.text}
        </text>
      );
    default:
      return null;
  }
}

function Devices({
  devices,
  shown,
  selected,
}: {
  devices: readonly FaceDevice[];
  shown: (layer: ModelLayer) => boolean;
  selected: ReadonlySet<string>;
}): ReactElement {
  return (
    <>
      {DEVICE_LAYERS.map((layer) => {
        if (!shown(layer)) return null;
        const on = devices.filter((d) => d.layer === layer);
        if (on.length === 0) return null;
        return (
          <g key={layer} data-testid="elevation-layer" data-layer={layer}>
            {on.map((d) => (
              <g
                key={d.objectId}
                className={selected.has(d.objectId.toLowerCase()) ? styles.selected : undefined}
                data-testid="elevation-device"
                data-object-id={d.objectId}
                data-selected={selected.has(d.objectId.toLowerCase()) ? 'true' : undefined}
                data-x={d.center.x}
                data-y={d.center.y}
                data-status={d.items[0]?.layer}
              >
                {d.items.map((item, i) => (
                  <Item key={i} item={item} />
                ))}
              </g>
            ))}
          </g>
        );
      })}
    </>
  );
}

// EZD-3117: a check marker's pin in elevation inches: a round head with the count of failing rules over a short stem
// whose foot is the item's point (as the Plan's marker, CheckMarkers.module.css). Over the drawing, never picked.
const MARK_R = 3;
const MARK_STEM = 3;

function CheckMarks({ marks }: { marks: readonly ElevationMarker[] }): ReactElement | null {
  if (marks.length === 0) return null;
  return (
    <g className={styles.checkMarkers} data-testid="check-markers" aria-hidden="true">
      {marks.map((m) => {
        const cy = m.y + MARK_STEM + MARK_R;
        return (
          <g
            key={m.objectId}
            data-testid="check-marker"
            data-object-id={m.objectId}
            data-count={m.count}
            data-x={m.x}
            data-y={m.y}
          >
            <line className={styles.markStem} x1={m.x} y1={m.y} x2={m.x} y2={m.y + MARK_STEM} />
            <circle className={styles.markHead} cx={m.x} cy={cy} r={MARK_R} />
            <text
              className={styles.markCount}
              transform={`translate(${m.x} ${cy}) scale(1 -1)`}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={MARK_R * 1.2}
            >
              {m.count}
            </text>
          </g>
        );
      })}
    </g>
  );
}

// The layers cabinets and counters fall under, in the spec's order.
const CABINET_LAYERS: readonly ModelLayer[] = [
  'demo',
  'base_cabinets',
  'wall_cabinets',
  'tall_cabinets',
];

function Cabinets({
  drawn,
  shown,
}: {
  drawn: FaceCabinets;
  shown: (layer: ModelLayer) => boolean;
}): ReactElement {
  return (
    <>
      {CABINET_LAYERS.map((layer) => {
        if (!shown(layer)) return null;
        const cabinets = drawn.cabinets.filter((c) => c.layer === layer);
        const counters = drawn.counters.filter((c) => c.layer === layer);
        if (cabinets.length === 0 && counters.length === 0) return null;
        return (
          <g key={layer} data-testid="elevation-layer" data-layer={layer}>
            {cabinets.map((c) => (
              <g
                key={c.objectId}
                data-testid="elevation-cabinet"
                data-object-id={c.objectId}
                data-code={c.code}
                data-group={c.group}
                data-status={c.status}
                data-x0={c.x0}
                data-x1={c.x1}
                data-y0={c.bottom}
                data-y1={c.top}
                data-toe-kick={c.toeKick}
                data-faces={c.faces.map((f) => f.kind).join(' ')}
              >
                {c.items.map((item, i) => (
                  <Item key={i} item={item} />
                ))}
              </g>
            ))}
            {counters.map((c) => (
              <g
                key={c.cabinetIds.join(' ')}
                data-testid="elevation-counter"
                data-status={c.status}
                data-x0={c.x0}
                data-x1={c.x1}
                data-y0={c.bottom}
                data-y1={c.top}
              >
                {c.items.map((item, i) => (
                  <Item key={i} item={item} />
                ))}
              </g>
            ))}
          </g>
        );
      })}
    </>
  );
}

/** The box of the dimensions' lines and text, elevation inches; null when there are none. */
export function dimensionsBox(
  dims: readonly ElevationDimension[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const d of dims)
    for (const i of d.items) {
      if (i.kind === 'line') {
        xs.push(i.from.x, i.to.x);
        ys.push(i.from.y, i.to.y);
      } else if (i.kind === 'text') {
        // Text reaches half its width (or half its height) each way from its point, whichever way it turns.
        const r = (Math.max(i.widthPt, i.sizePt) * MODEL_IN_PER_PT) / 2;
        xs.push(i.at.x - r, i.at.x + r);
        ys.push(i.at.y - r, i.at.y + r);
      }
    }
  if (xs.length === 0) return null;
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

// The face's dimensions under the Dimensions layer. Text is turned back upright about its point, then along its line.
function Dimensions({ dims }: { dims: readonly ElevationDimension[] }): ReactElement | null {
  if (dims.length === 0) return null;
  return (
    <g data-testid="elevation-dimensions" data-layer="dimensions">
      {dims.map((d, n) => (
        <g
          key={`${d.kind}:${d.objectId}:${n}`}
          data-testid="elevation-dimension"
          data-kind={d.kind}
          data-object-id={d.objectId}
          data-length={d.length}
          data-text={d.text}
        >
          {d.items.map((item, i) =>
            item.kind === 'line' ? (
              <line
                key={i}
                className={styles.dimension}
                x1={item.from.x}
                y1={item.from.y}
                x2={item.to.x}
                y2={item.to.y}
                vectorEffect="non-scaling-stroke"
              />
            ) : item.kind === 'text' ? (
              <text
                key={i}
                className={styles.dimensionText}
                x={item.at.x}
                y={-item.at.y}
                transform={`scale(1 -1) rotate(${-item.rotationDeg} ${item.at.x} ${-item.at.y})`}
                fontSize={item.sizePt * MODEL_IN_PER_PT}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {item.text}
              </text>
            ) : null,
          )}
        </g>
      ))}
    </g>
  );
}

const pointsOf = (pts: readonly { x: number; y: number }[]) =>
  pts.map((p) => `${p.x},${p.y}`).join(' ');

// The wall outline, the floor line, the openings and the ceiling outline (with its soffits), in the y-up group.
// `shown` says whether an object's items draw (elevationItemShown); the outline and floor line always draw.
function FaceDrawing({
  e,
  shown,
}: {
  e: FaceElevation;
  shown: (objectId: string) => boolean;
}): ReactElement {
  const wallDemo = e.items.some((i) => i.objectId === e.wallId && i.layer === 'demo');
  const soffitIds = new Set(e.ceiling?.soffits.map((s) => s.soffitId.toLowerCase()) ?? []);
  return (
    <>
      {shown(e.wallId) ? (
        <polygon
          className={styles.wallFill}
          points={pointsOf(e.outline)}
          data-testid="elevation-wall-fill"
        />
      ) : null}
      <polygon
        className={wallDemo ? `${styles.outline} ${styles.demo}` : styles.outline}
        points={pointsOf(e.outline)}
        vectorEffect="non-scaling-stroke"
        data-testid="elevation-outline"
        data-width={e.insideLength}
        data-height={e.height}
      />
      <line
        className={styles.floor}
        x1={e.floorLine.from.x}
        y1={e.floorLine.from.y}
        x2={e.floorLine.to.x}
        y2={e.floorLine.to.y}
        vectorEffect="non-scaling-stroke"
        data-testid="elevation-floor"
      />
      {e.openings
        .filter((o) => shown(o.objectId))
        .map((o) => (
          <g
            key={o.objectId}
            data-testid="elevation-opening"
            data-object-id={o.objectId}
            data-kind={o.kind}
            data-status={o.status}
            data-x0={o.x0}
            data-x1={o.x1}
            data-y0={o.y0}
            data-y1={o.y1}
          >
            {o.items.map((item, i) => (
              <Item key={i} item={item} />
            ))}
          </g>
        ))}
      {e.ceiling === null ? null : (
        <g data-testid="elevation-ceiling" data-kind={e.ceiling.kind}>
          <polyline
            className={styles.ceiling}
            points={pointsOf(e.ceiling.profile)}
            vectorEffect="non-scaling-stroke"
            data-testid="elevation-ceiling-line"
            data-points={pointsOf(e.ceiling.profile)}
          />
          {e.items
            .filter((i) => soffitIds.has(i.objectId.toLowerCase()))
            .map((item, i) => (
              <Item key={i} item={item} />
            ))}
        </g>
      )}
    </>
  );
}

function ElevationPanel({ ctx }: { ctx: EditorFeatureContext }): ReactElement {
  const t = useT();
  const label = useFaceLabel();
  const { faces, at } = useFaces(ctx);
  const { layers, bits } = useModelLayers(ctx);
  return (
    <div className={styles.panel} data-testid="elevation-panel">
      <nav
        className={styles.section}
        aria-labelledby="elevation-walls-label"
        data-testid="elevation-picker"
      >
        <h2 className={styles.label} id="elevation-walls-label">
          {t('office.elevation_view.walls')}
        </h2>
        <ul className={styles.list}>
          {faces.map((f, i) => (
            <li key={entryKey(f)}>
              <button
                type="button"
                className={styles.face}
                aria-current={i === at ? 'true' : undefined}
                data-testid={isRunSide(f) ? 'elevation-run-side' : 'elevation-face'}
                data-wall-id={isRunSide(f) ? undefined : f.wallId}
                data-run-id={isRunSide(f) ? f.runId : undefined}
                data-side={f.side}
                onClick={() => choose(ctx, f)}
              >
                {label(f)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section
        className={styles.section}
        aria-labelledby="elevation-layers-label"
        data-testid="elevation-layers"
      >
        <h2 className={styles.label} id="elevation-layers-label">
          {t('office.elevation_view.layers')}
        </h2>
        <ul className={styles.list}>
          {MODEL_LAYERS.map((id, i) => {
            const on = bits[i] === '1';
            return (
              <li key={id}>
                <button
                  type="button"
                  className={styles.layer}
                  aria-pressed={on}
                  data-testid="elevation-layer-row"
                  data-model-layer={id}
                  data-on={on ? 'true' : 'false'}
                  onClick={() => toggleElevationLayer(layers, id)}
                >
                  <span className={styles.layerName}>{t(MODEL_LAYER_NAME_KEYS[id])}</span>
                  <Icon name={on ? 'visibility' : 'visibility_off'} size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/**
 * EZD-3049: what a placing click reads: the session's device tool base (its model store, new ids and status, the
 * selection and the editor's notice), the project's Defaults (mounting heights), and the session's model layer eyes.
 */
export type ElevationPlaceDeps = {
  readonly base: Pick<ToolBase, 'store' | 'newId' | 'newStatus' | 'select' | 'onMessage'> | null;
  readonly mounting: Readonly<Record<string, unknown>> | null;
  readonly layers?: Pick<ModelLayerState, 'get' | 'set'> | null;
};

/** EZD-3050: the model layer a placed kind draws on: a device's discipline, a shower head or handle Plumbing. */
function placedLayer(kind: ElevationPlaceKind): ModelLayer {
  return isWallFixtureKind(kind) ? 'plumbing' : deviceDiscipline(kind);
}

/**
 * EZD-3049: a click at elevation x on `face` with the Electrical tool on: the device of `kind` hosted on the face's
 * wall and side at the offset under x, its height and kind from the placement rules (place-on-face.ts placeAtOffset),
 * made as one change. The new device is selected, its layer is turned on if it was off (so it shows), and the
 * over-counter rule's notice is shown when it changed the result. Returns the new device's id; null when nothing was
 * placed (no tool base yet, x off the face's inside length, or a refused placement, which says so).
 * EZD-3050: the Wall lights and Plumbing tools place the same way: a wall sconce or an ice maker box at its mounting
 * default (mounting_wall_sconce, mounting_ice_maker_box), a shower head or handle at its WALL_FIXTURE_HEIGHTS_IN height
 * (wall-fixture-edit.ts wallFixtureAtOffset). The layer turned on is the kind's: Lighting for a sconce, Plumbing for
 * the plumbing kinds.
 */
export function placeInElevation(
  face: ElevationFace,
  x: number,
  kind: ElevationPlaceKind,
  deps: ElevationPlaceDeps,
): string | null {
  const base = deps.base;
  if (base === null) return null;
  const offset = faceOffsetAt(face, x);
  if (offset === null) return null;
  const at = {
    objects: base.store.getState().objects,
    wallId: face.wallId,
    side: face.side,
    offset,
    newId: base.newId,
    status: base.newStatus(),
  };
  const placed = isWallFixtureKind(kind)
    ? (() => {
        const change = wallFixtureAtOffset({ ...at, kind });
        return change === null ? null : { change, message: null };
      })()
    : placeAtOffset({ ...at, kind, mounting: deps.mounting });
  if (placed === null) {
    base.onMessage('office.ceiling.device.place_failed');
    return null;
  }
  base.store.applyEdit([placed.change]);
  const layer = placedLayer(kind);
  if (deps.layers && !deps.layers.get(layer).visible) deps.layers.set(layer, { visible: true });
  base.select([placed.change.id]);
  if (placed.message !== null) base.onMessage(placed.message.key, placed.message.params);
  return placed.change.id;
}

/**
 * EZD-3054: a click at elevation x on a run side's drawing with the Electrical or Wall lights tool on: the device of
 * `kind` hosted on the run and side at the offset under x (face-offset.ts runSideDevicePlacement: from the viewer's left
 * end of the cabinets, at the kind's mounting default, no over-counter rule), made as one change. The new device is
 * selected and its layer turned on if it was off. Returns its id; null when nothing was placed (no tool base yet, x
 * off the cabinets, or a refused placement, which says so).
 */
export function placeOnRunSide(
  side: RunSideElevation,
  x: number,
  kind: ElevationPlaceKind,
  deps: ElevationPlaceDeps,
): string | null {
  const base = deps.base;
  if (base === null) return null;
  const offset = runSideOffsetAt(side, x);
  if (offset === null) return null;
  const objects = base.store.getState().objects;
  const model: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) model.push(r.object);
  }
  const data = isWallFixtureKind(kind)
    ? null
    : runSideDevicePlacement({
        objects: model,
        host: { runId: side.runId, side: side.side },
        offset,
        kind,
        defaults: deps.mounting,
        status: base.newStatus(),
      });
  const id = base.newId();
  const ok =
    data !== null &&
    parseStoredObject({ id, type: 'device', schema_version: CURRENT_SCHEMA_VERSION, data }).ok;
  if (data === null || !ok) {
    base.onMessage('office.ceiling.device.place_failed');
    return null;
  }
  base.store.applyEdit([
    {
      id,
      value: {
        type: 'device',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: data as unknown as Record<string, unknown>,
      },
    },
  ]);
  const layer = placedLayer(kind);
  if (deps.layers && !deps.layers.get(layer).visible) deps.layers.set(layer, { visible: true });
  base.select([id]);
  return id;
}

/** EZD-3050: the key event is exactly the key `command` has in `bindings`. */
const isKeyOf = (bindings: ShortcutBindings, command: string, e: KeyEventLike): boolean => {
  const key = keyOfEvent(e);
  return key !== null && bindings[command] === key;
};

/**
 * EZD-3049: the Electrical tool's keys while the Elevation shows: the key map's Devices key (E) turns it on while the
 * viewer may edit now; Esc or the Select key (V) turns it off. True when the key was used.
 * EZD-3050: the light key (L) turns Wall lights on the same way; it is read before the Plan's commands, since L is
 * the Plan's Dimension key until EZD-3069. The Fixtures key (F) turns Plumbing on.
 * EZD-3052: the Cabinet key (C) turns Cabinet on.
 */
export function elevationToolKey(
  tool: { get(): ElevationTool; set(next: ElevationTool): void },
  e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'code'>,
  mayEdit: boolean,
  bindings: ShortcutBindings = DEFAULT_BINDINGS,
): boolean {
  if (e.defaultPrevented || isTypingTarget(e.target)) return false;
  const now = tool.get();
  const turnOn = (name: ElevationToolName) => {
    if (!now.on || (now.tool ?? 'electrical') !== name) tool.set({ ...now, on: true, tool: name });
    return true;
  };
  if (isKeyOf(bindings, ELEVATION_WALL_LIGHTS_COMMAND, e)) {
    if (mayEdit) return turnOn('wall-lights');
    return false;
  }
  const command = commandForKey(bindings, e as KeyboardEvent);
  if (command === ELEVATION_ELECTRICAL_COMMAND && mayEdit) return turnOn('electrical');
  if (command === ELEVATION_PLUMBING_COMMAND && mayEdit) return turnOn('plumbing');
  if (command === ELEVATION_CABINET_COMMAND && mayEdit) return turnOn('cabinet');
  if (now.on && (e.key === 'Escape' || command === 'select')) {
    tool.set({ ...now, on: false });
    return true;
  }
  return false;
}

const kindKey = (kind: string) => `office.fixtures.detail.${kind}` as MessageKey;
/** EZD-3050: the kind the Wall lights tool places, and the Plumbing tool's kinds, the ice maker box first. */
const ELEVATION_WALL_LIGHT_KIND = 'wall_sconce';
const ELEVATION_PLUMBING_KINDS: readonly ElevationPlumbingKind[] = ['ice_maker_box', 'shower_head', 'shower_handle'];
/** EZD-3050: the Plumbing tool's kinds, named as the device inspector and the Fixtures panel name them. */
const PLUMBING_NAMES: Readonly<Record<ElevationPlumbingKind, MessageKey>> = {
  ice_maker_box: 'office.fixtures.detail.ice_maker_box',
  shower_head: 'office.fixtures.kind.shower_head',
  shower_handle: 'office.fixtures.kind.shower_handle',
};

type ToolStore = { get(): ElevationTool; set(next: ElevationTool): void };

// EZD-3049: the Electrical tool's card at the canvas's bottom left: the kind to place and what a click does.
function ElectricalCard({ tool }: { tool: ToolStore }): ReactElement {
  const t = useT();
  const selectId = useId();
  const kind = tool.get().kind;
  return (
    <div className={styles.toolCard} data-testid="elevation-electrical">
      <label className={styles.toolLabel} htmlFor={selectId}>
        {t('office.ceiling.device.chooser')}
      </label>
      <select
        id={selectId}
        className={styles.toolSelect}
        data-testid="elevation-electrical-kind"
        value={kind}
        onChange={(e) =>
          tool.set({ ...tool.get(), kind: e.target.value as ElevationDeviceKind })
        }
      >
        {ELEVATION_DEVICE_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(kindKey(k))}
          </option>
        ))}
      </select>
      <span className={styles.toolHint}>{t('office.elevation_view.electrical_hint')}</span>
    </div>
  );
}

// EZD-3050: the Wall lights tool's card: what it places (one kind, so no chooser) and what a click does.
function WallLightsCard(): ReactElement {
  const t = useT();
  return (
    <div className={styles.toolCard} data-testid="elevation-wall-lights">
      <span className={styles.toolLabel}>{t(kindKey(ELEVATION_WALL_LIGHT_KIND))}</span>
      <span className={styles.toolHint}>{t('office.elevation_view.electrical_hint')}</span>
    </div>
  );
}

// EZD-3050: the Plumbing tool's card: the kind to place (ice maker box, shower head, shower handle) and the hint.
function PlumbingCard({ tool }: { tool: ToolStore }): ReactElement {
  const t = useT();
  const selectId = useId();
  const kind = tool.get().plumbing ?? 'ice_maker_box';
  return (
    <div className={styles.toolCard} data-testid="elevation-plumbing">
      <label className={styles.toolLabel} htmlFor={selectId}>
        {t('office.ceiling.device.chooser')}
      </label>
      <select
        id={selectId}
        className={styles.toolSelect}
        data-testid="elevation-plumbing-kind"
        value={kind}
        onChange={(e) =>
          tool.set({ ...tool.get(), plumbing: e.target.value as ElevationPlumbingKind })
        }
      >
        {ELEVATION_PLUMBING_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(PLUMBING_NAMES[k])}
          </option>
        ))}
      </select>
      <span className={styles.toolHint}>{t('office.elevation_view.electrical_hint')}</span>
    </div>
  );
}

type CabinetLoad =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; cabinets: readonly CabinetChoice[] };

/**
 * EZD-3052: the Cabinet tool's card: the standard configuration to place (the Plan picker's list, read when the card
 * first shows), and what a click does. A failed read offers Try again, as the Plan's picker does.
 */
export function CabinetCard({
  tool,
  initial = { kind: 'loading' },
}: {
  tool: ToolStore;
  initial?: CabinetLoad;
}): ReactElement {
  const t = useT();
  const selectId = useId();
  const [load, setLoad] = useState<CabinetLoad>(initial);
  const [seq, setSeq] = useState(0);
  useEffect(() => {
    if (initial.kind === 'ready') return;
    let live = true;
    loadElevationCabinets().then(
      (cabinets) => live && setLoad({ kind: 'ready', cabinets }),
      () => live && setLoad({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [seq, initial.kind]);
  const chosen = tool.get().cabinet;
  return (
    <div className={styles.toolCard} data-testid="elevation-cabinet-tool">
      <label className={styles.toolLabel} htmlFor={selectId}>
        {t('office.cabinet_tool.title')}
      </label>
      {load.kind === 'loading' ? (
        <span className={styles.toolHint} role="status">
          {t('office.cabinet_tool.loading')}
        </span>
      ) : load.kind === 'failed' ? (
        <span className={styles.toolHint} role="alert">
          {t('office.cabinet_tool.failed')}{' '}
          <button
            type="button"
            className={touch.hitArea}
            onClick={() => {
              setLoad({ kind: 'loading' });
              setSeq((n) => n + 1);
            }}
          >
            {t('office.cabinet_tool.retry')}
          </button>
        </span>
      ) : load.cabinets.length === 0 ? (
        <span className={styles.toolHint}>{t('office.cabinet_tool.empty')}</span>
      ) : (
        <select
          id={selectId}
          className={styles.toolSelect}
          data-testid="elevation-cabinet-choice"
          value={chosen?.id ?? ''}
          onChange={(e) => {
            const next = load.cabinets.find((c) => c.id === e.target.value);
            if (next !== undefined) tool.set({ ...tool.get(), cabinet: next });
          }}
        >
          {chosen === undefined ? (
            <option value="" disabled>
              {t('office.cabinet_tool.pick_first')}
            </option>
          ) : null}
          {load.cabinets.map((c) => (
            <option key={c.id} value={c.id} data-code={c.code}>
              {`${c.code} ${c.name}`}
            </option>
          ))}
        </select>
      )}
      <span className={styles.toolHint}>{t('office.elevation_view.cabinet_hint')}</span>
    </div>
  );
}

// EZD-3052: where the Cabinet tool's box will land, dashed in the accent, in the y-up group.
function CabinetGhost({ at }: { at: CabinetPreview }): ReactElement {
  return (
    <rect
      className={styles.cabinetPreview}
      data-testid="elevation-cabinet-preview"
      data-x0={at.x0}
      data-x1={at.x1}
      data-bottom={at.bottom}
      data-top={at.top}
      x={at.x0}
      y={at.bottom}
      width={at.x1 - at.x0}
      height={at.top - at.bottom}
      vectorEffect="non-scaling-stroke"
    />
  );
}

/** EZD-3050: what a click places with the tool that is on. */
function kindToPlace(tool: ElevationTool): ElevationPlaceKind {
  const name = tool.tool ?? 'electrical';
  // EZD-3052: the Cabinet tool places through placeCabinetInElevation, never a device kind.
  if (name === 'wall-lights') return ELEVATION_WALL_LIGHT_KIND;
  if (name === 'plumbing') return tool.plumbing ?? 'ice_maker_box';
  return tool.kind;
}

/**
 * EZD-3051 ("Editing": "Delete removes"): Delete on the Elevation screen. Selected devices are removed as one change
 * (one undo step), as the Plan's device menu removes them (device-toolbar.ts deleteDeviceChanges); a selection with no
 * device (a wall fixture) goes to the editor's Delete.
 */
export function deleteInElevation(c: {
  readonly routed: Pick<ModelStore, 'getState' | 'applyEdit'>;
  readonly selection: { getUi(): { readonly ids: readonly string[] }; clear(): void };
  readonly edit: { deleteSelection(): void };
}): void {
  const changes = deleteDeviceChanges(c.routed.getState().objects, c.selection.getUi().ids);
  if (changes === null) {
    c.edit.deleteSelection();
    return;
  }
  c.routed.applyEdit(changes);
  c.selection.clear();
}

const NO_TOOL: ElevationTool = { on: false, kind: 'receptacle_duplex' };
const EMPTY_IDS: readonly string[] = [];

/**
 * EZD-3051 ("Editing": "Delete removes"): the key event is Delete (or Backspace, as on the Plan) with no Ctrl, Cmd or
 * Alt, outside a text field (so Delete in an inspector field edits the field).
 */
export const elevationDeleteKey = (
  e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): boolean =>
  (e.key === 'Delete' || e.key === 'Backspace') &&
  !e.defaultPrevented &&
  !isTypingTarget(e.target) &&
  !e.ctrlKey &&
  !e.metaKey &&
  !e.altKey;

/** The Previous and Next buttons with the shown entry's name between them. */
function StepHead({ name, step }: { name: string; step: (by: 1 | -1) => void }): ReactElement {
  const t = useT();
  return (
    <div className={styles.head}>
      <button
        type="button"
        className={styles.step}
        data-testid="elevation-previous"
        onClick={() => step(-1)}
      >
        {t('office.elevation_view.previous')}
      </button>
      <h2 className={styles.title} data-testid="elevation-title" aria-live="polite">
        {name}
      </h2>
      <button
        type="button"
        className={styles.step}
        data-testid="elevation-next"
        onClick={() => step(1)}
      >
        {t('office.elevation_view.next')}
      </button>
    </div>
  );
}

/**
 * EZD-3056 ("Every action has a keyboard path"; ticket record: "with a placing tool on and the wall focused, arrow keys
 * move a placing cursor in 1" steps and Enter places at it"; AC-EZD-3056-3): the placing cursor's box, elevation
 * inches: x along the part a click can place on (the face's inside length, or a run side's cabinets), y the face's
 * height (y is shown, not read: placing gives the kind's height).
 */
export type CursorBounds = { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };

/** Where the placing cursor starts: the middle of its box, to the whole inch (vault/build/assumptions/EZD-3056.md). */
export const cursorStart = (b: CursorBounds): XY => ({
  x: Math.min(b.x1, Math.max(b.x0, Math.round((b.x0 + b.x1) / 2))),
  y: Math.min(b.y1, Math.max(b.y0, Math.round((b.y0 + b.y1) / 2))),
});

/** The placing cursor after an arrow key: 1" the key's way, held inside its box; null for any other key. */
export function moveCursor(at: XY, key: string, b: CursorBounds): XY | null {
  const step = arrowStep(key);
  if (step === null) return null;
  return {
    x: Math.min(b.x1, Math.max(b.x0, at.x + step.dx)),
    y: Math.min(b.y1, Math.max(b.y0, at.y + step.dy)),
  };
}

/**
 * EZD-3056 (AC-EZD-3056-2): an arrow key on the Elevation screen while one device drawn on the shown face (`drawn`)
 * is selected, the viewer may edit and no placing tool is on: the device moves 1" (nudgeChange) as one change, one
 * undo step. True when the key was used (also at the face's edge, where it does not move, so the page does not scroll).
 */
export function elevationArrowKey(
  c: {
    readonly routed: Pick<ModelStore, 'getState' | 'applyEdit'>;
    readonly selection: { getUi(): { readonly ids: readonly string[] } };
    readonly face: DragFace | null;
    readonly drawn: readonly Pick<FaceDevice, 'objectId'>[];
    readonly mayEdit: boolean;
    readonly placing: boolean;
  },
  e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): boolean {
  if (e.defaultPrevented || isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (arrowStep(e.key) === null || !c.mayEdit || c.placing || c.face === null) return false;
  const ids = c.selection.getUi().ids;
  if (ids.length !== 1) return false;
  const id = ids[0]!;
  if (!c.drawn.some((d) => d.objectId.toLowerCase() === id.toLowerCase())) return false;
  const change = nudgeChange(c.routed.getState().objects, c.face, id, e.key);
  if (change !== null) c.routed.applyEdit([change]);
  return true;
}

/**
 * EZD-3056 ("Every action has a keyboard path"; 2.5D build spec "Undo and redo cover every model change"): the key
 * map's Undo and Redo keys (Mod+Z, Mod+Shift+Z) on the Elevation screen, where the Plan's key listener is off, run the
 * editor's Undo and Redo, so a drag or an arrow press is taken back from the keyboard. True when the key was used.
 */
export function elevationUndoKey(
  edit: { undo(): void; redo(): void },
  e: KeyEventLike & Pick<KeyboardEvent, 'defaultPrevented' | 'target'>,
  mayEdit: boolean,
  bindings: ShortcutBindings = DEFAULT_BINDINGS,
): boolean {
  if (!mayEdit || e.defaultPrevented || isTypingTarget(e.target)) return false;
  const command = commandForKey(bindings, e as KeyboardEvent);
  if (command !== 'undo' && command !== 'redo') return false;
  edit[command]();
  return true;
}

// EZD-3056: the placing cursor in the y-up group: a line up the face at its x (where Enter places) and a ring at its
// point.
function PlaceCursor({ at, b }: { at: XY; b: CursorBounds }): ReactElement {
  return (
    <g className={styles.cursor} data-testid="elevation-cursor" data-x={at.x} data-y={at.y}>
      <line x1={at.x} y1={b.y0} x2={at.x} y2={b.y1} vectorEffect="non-scaling-stroke" />
      <circle cx={at.x} cy={at.y} r={3} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

// A pointer capture the browser refuses (a pointer it does not know, as a test's made-up touch) is no error here.
function capture(e: PointerEvent<SVGSVGElement>): void {
  try {
    e.currentTarget.setPointerCapture?.(e.pointerId);
  } catch {
    // The gesture still works without it.
  }
}

/** EZD-3056: the touches on the drawing now, and the pinch or pan they make. */
type Gesture = {
  readonly pointers: Map<number, XY>;
  pinch: PinchStart | null;
  pan: { readonly s0: XY; readonly box: ViewBox; readonly scale: number } | null;
  /** EZD-2229 (audit P7): this gesture had two fingers down, so the click it may end with places nothing. */
  pinched: boolean;
};

const twoOf = (pointers: Map<number, XY>): { distance: number; centre: XY } | null => {
  const [a, b] = [...pointers.values()];
  if (a === undefined || b === undefined) return null;
  return {
    distance: Math.hypot(b.x - a.x, b.y - a.y),
    centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  };
};

/**
 * EZD-3053: one side of an island or peninsula run: the floor line, the boxes and the counter slab (Base or Tall
 * cabinets, or Demo, by each one's layer), and the dimensions under the Dimensions layer. EZD-3054: and the side's
 * devices over the cabinets, a placing click and Select's drag, as on a wall face. EZD-3056: the drawing's element
 * (its box, pointer and keys) and what goes over it (the placing cursor, the zoom stack) are the canvas's.
 */
function RunSideCanvas({
  name,
  drawing,
  step,
  shown,
  inner,
  top,
  svg,
  devices,
  selected,
  cursor,
  over,
}: {
  name: string;
  drawing: RunSideElevation | null;
  step: (by: 1 | -1) => void;
  shown: (layer: ModelLayer) => boolean;
  inner: RefObject<SVGGElement | null>;
  /** The inner group's transform: elevation inches, y up from the floor. */
  top: string;
  svg: SVGProps<SVGSVGElement>;
  devices: readonly FaceDevice[];
  selected: ReadonlySet<string>;
  cursor: ReactNode;
  over: ReactNode;
}): ReactElement {
  return (
    <section className={styles.screen} data-testid="elevation-screen" data-state="run-side">
      <StepHead name={name} step={step} />
      <div className={styles.drawing}>
        <svg {...svg}>
          <g ref={inner} transform={top}>
            {drawing === null ? null : (
              <>
                <line
                  className={styles.floor}
                  x1={drawing.floorLine.from.x}
                  y1={drawing.floorLine.from.y}
                  x2={drawing.floorLine.to.x}
                  y2={drawing.floorLine.to.y}
                  vectorEffect="non-scaling-stroke"
                  data-testid="elevation-floor"
                />
                <Cabinets drawn={drawing} shown={shown} />
                <Devices devices={devices} shown={shown} selected={selected} />
                {shown('dimensions') ? <Dimensions dims={drawing.dimensions} /> : null}
              </>
            )}
            {cursor}
          </g>
        </svg>
        {over}
      </div>
    </section>
  );
}

function ElevationCanvas({ ctx }: { ctx: EditorFeatureContext }): ReactElement {
  const t = useT();
  const label = useFaceLabel();
  const { faces, at, model } = useFaces(ctx);
  const entry = faces[at];
  // EZD-3053: a run side draws its own elevation; the wall face reads below stay on wall faces only.
  const runSide = entry !== undefined && isRunSide(entry) ? entry : undefined;
  const islandBase = islandBaseHeightOf(ctx);
  const runDrawing = useMemo(
    () =>
      runSide === undefined
        ? null
        : runSideElevation(model, runSide.runId, runSide.side, islandBase),
    [model, runSide, islandBase],
  );
  // Read on each render: useModelLayers re-renders the canvas when an eye changes.
  const { layers, bits } = useModelLayers(ctx);
  const shownLayer = (layer: ModelLayer) => layerShown(layers, layer);
  const layerOfId = useMemo(() => elevationLayerIndex(model), [model]);
  const shownObject = (objectId: string) => elevationItemShown(layerOfId, objectId, layers);
  const face = entry !== undefined && !isRunSide(entry) ? entry : undefined;
  // EZD-3049: the Electrical tool, its keys, and the inner group a click is read in.
  const toolStore = ctx.page?.elevationTool;
  const tool = useStoreValue(toolStore, (v) => v.get(), NO_TOOL);
  const mayEdit = ctx.mayEdit;
  const bindings = ctx.ready?.bindings;
  // EZD-3051: Select's press, drag and release on the session's selection and model store, and the drag's preview.
  const controllers = ctx.ready?.controllers;
  const selection = controllers?.selection;
  const selectedIds = useStoreValue(selection, (s) => s.getUi().ids, EMPTY_IDS);
  const selected = useMemo(
    () => new Set(selectedIds.map((id) => id.toLowerCase())),
    [selectedIds],
  );
  const drag = useMemo(
    () =>
      controllers === undefined
        ? null
        : createDeviceDrag({ store: controllers.routed, selection: controllers.selection }),
    [controllers],
  );
  const [preview, setPreview] = useState<DeviceDragPreview | null>(null);
  // EZD-3056: the zoomed box and the placing cursor, each for the entry it was made on (another entry starts fitted,
  // its cursor in the middle); whether the cursor shows (the drawing has the keyboard's focus); the touches.
  const shownKey = entry === undefined ? '' : entryKey(entry);
  const [zoom, setZoom] = useState<{ key: string; box: ViewBox } | null>(null);
  const [cursorAt, setCursorAt] = useState<{ key: string; at: XY } | null>(null);
  const [cursorShown, setCursorShown] = useState(false);
  // EZD-3052: the pointer's elevation x over the face while the Cabinet tool is on, for its preview.
  const [hover, setHover] = useState<{ key: string; x: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture>({ pointers: new Map(), pinch: null, pan: null, pinched: false });
  // EZD-3056: what the arrow keys read on a selected device, from the last render.
  const arrows = useRef<Omit<Parameters<typeof elevationArrowKey>[0], 'routed' | 'selection'> | null>(
    null,
  );
  // EZD-3132: the zone editor of the last render, for the key listener.
  const zonesRef = useRef<ReturnType<typeof useZoneEditor> | null>(null);
  useEffect(() => {
    if (toolStore === undefined) return;
    const onDown = (e: KeyboardEvent) => {
      // EZD-3051: Esc during a drag puts the device back; Delete removes the selection as one undo step.
      if (e.key === 'Escape' && drag?.cancel()) {
        setPreview(null);
        e.preventDefault();
        return;
      }
      // EZD-3132: Esc during a line drag puts it back; the chosen line takes the arrows and Delete.
      if (e.key === 'Escape' && zonesRef.current?.cancel()) {
        e.preventDefault();
        return;
      }
      if (zonesRef.current?.onKey(e)) {
        e.preventDefault();
        return;
      }
      if (elevationToolKey(toolStore, e, mayEdit, bindings)) {
        e.preventDefault();
        return;
      }
      // EZD-3056: Undo and Redo, and the arrow keys move the selected device 1" a press.
      if (controllers !== undefined && elevationUndoKey(controllers.edit, e, mayEdit, bindings)) {
        e.preventDefault();
        return;
      }
      if (
        controllers !== undefined &&
        arrows.current !== null &&
        drag?.preview() == null &&
        elevationArrowKey({ ...arrows.current, routed: controllers.routed, selection: controllers.selection }, e)
      ) {
        e.preventDefault();
        return;
      }
      if (mayEdit && controllers !== undefined && elevationDeleteKey(e)) {
        deleteInElevation(controllers);
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, [toolStore, mayEdit, bindings, drag, controllers]);
  const inner = useRef<SVGGElement>(null);
  const shownModel = useMemo(
    () => (preview === null ? model : previewModel(model, preview.id, preview.place)),
    [model, preview],
  );
  const devices = useMemo(
    () => (face === undefined ? [] : faceDevices(shownModel, face)),
    [shownModel, face],
  );
  // EZD-3054: the run side's devices, drawn from the drag's preview while one is on.
  const runDevices = useMemo(
    () => (runDrawing === null ? [] : runSideDevices(shownModel, runDrawing)),
    [shownModel, runDrawing],
  );
  const cabinets = useMemo(
    () => (face === undefined ? null : faceCabinets(model, face)),
    [model, face],
  );
  const drawing = useMemo(
    () => (face === undefined ? null : wallFaceElevation(model, face.wallId, face.side)),
    [model, face],
  );
  const dims = useMemo(
    () => (face === undefined ? [] : elevationDimensions(model, face.wallId, face.side)),
    [model, face],
  );
  // EZD-3117 (AC-EZD-3117-1, -3): the check markers of the run the list shows on the items this face draws (the drag's
  // preview moves its marker too); a new run replaces them, and a deleted item is no longer drawn here.
  const checkResults = useStoreValue(ctx.page?.checkResults, (v) => v.get(), null);
  const marks = useMemo(
    () =>
      elevationMarkers(
        checkResults,
        face === undefined ? runDevices : devices,
        cabinets?.cabinets ?? [],
        // The eyes as read this render (the layer store is one object; `bits` changes when an eye does).
        (layer) => bits[MODEL_LAYERS.indexOf(layer)] === '1',
      ),
    [checkResults, face, runDevices, devices, cabinets, bits],
  );
  const step = (by: 1 | -1) => choose(ctx, faces[stepIndex(at, by, faces.length)]!);
  // EZD-3132: the Zones tool places nothing.
  const zonesTool = tool.on && tool.tool === 'zones';
  const placing = tool.on && mayEdit && !zonesTool;
  const cabinetTool = tool.on && tool.tool === 'cabinet';
  // The pointer's point in elevation inches (the inner group's y-up frame); null before the drawing is laid out.
  const atPointer = (e: { clientX: number; clientY: number }) => {
    const m = inner.current?.getScreenCTM() ?? null;
    return m === null ? null : new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  };
  const zoneEditor = useZoneEditor({
    face,
    model,
    store: controllers?.routed ?? null,
    selection: controllers?.selection ?? null,
    page: ctx.page ?? null,
    projectId: ctx.projectId ?? null,
    editing: zonesTool && mayEdit,
    placing,
    atPointer,
  });
  // EZD-3054: a drag on a run side moves in the side's frame.
  const dragFace = face ?? (runDrawing === null ? null : runSideDragFace(runDrawing));
  // EZD-3051: only the shown layers' devices can be picked.
  const pickable = (face === undefined ? runDevices : devices).filter((d) => shownLayer(d.layer));
  // After each render, so the key listener reads this render's face and devices.
  useEffect(() => {
    arrows.current = { face: dragFace, drawn: pickable, mayEdit, placing };
    zonesRef.current = zoneEditor;
  });
  if (entry === undefined) {
    return (
      <section className={styles.screen} data-testid="elevation-screen" data-state="empty">
        <p className={styles.empty} data-testid="elevation-empty">
          {t('office.elevation_view.empty')}
        </p>
      </section>
    );
  }
  // The drawing's width and top, and the box drawn: the drawing and the dimensions round it (shown or not, so the view
  // keeps its place). A wall face's top is the highest point drawn (a tray or a vault rises over the wall's height).
  const W = face !== undefined ? face.insideLength : (runDrawing?.width ?? (entry as RunSideFace).width);
  const H =
    face !== undefined
      ? Math.max(face.height, drawing?.top ?? 0)
      : Math.max(runDrawing?.top ?? entry.height, entry.height);
  const db = dimensionsBox(face !== undefined ? dims : (runDrawing?.dimensions ?? []));
  const minX = Math.min(0, db?.minX ?? 0) - MARGIN_IN;
  const maxX = Math.max(W, db?.maxX ?? W) + MARGIN_IN;
  const minY = Math.min(0, db?.minY ?? 0) - MARGIN_IN;
  const maxY = Math.max(H, db?.maxY ?? H) + MARGIN_IN;
  const fit: ViewBox = { x: minX, y: H - maxY, w: maxX - minX, h: maxY - minY };
  const box = zoom !== null && zoom.key === shownKey ? zoom.box : fit;
  // EZD-3056: where a click or Enter can place, and the placing cursor in it.
  const bounds: CursorBounds =
    face !== undefined
      ? { x0: 0, x1: face.insideLength, y0: 0, y1: face.height }
      : runDrawing !== null
      ? { x0: runDrawing.cabinetStart, x1: runDrawing.cabinetStart + runDrawing.cabinetLength, y0: 0, y1: entry.height }
      : { x0: 0, x1: W, y0: 0, y1: entry.height };
  const cursor = cursorAt !== null && cursorAt.key === shownKey ? cursorAt.at : cursorStart(bounds);
  // EZD-3056: a screen point in the drawing's own units (the box's), and screen pixels per unit.
  const atSvg = (p: XY): XY | null => {
    const m = svgRef.current?.getScreenCTM() ?? null;
    return m === null ? null : new DOMPoint(p.x, p.y).matrixTransform(m.inverse());
  };
  const svgScale = (): number | null => svgRef.current?.getScreenCTM()?.a ?? null;
  // EZD-3049: a place at elevation x with the tool that is on (a click's x, or EZD-3056's cursor).
  const placeAt = (x: number) => {
    if (!placing || toolStore === undefined) return;
    const deps = {
      base: ctx.page?.deviceSlot.getState().base ?? null,
      mounting: ctx.defaults?.get() ?? null,
      layers,
    };
    if (tool.tool === 'cabinet') {
      if (face !== undefined) placeCabinetInElevation(face, x, tool.cabinet, deps);
    } else if (face !== undefined) placeInElevation(face, x, kindToPlace(tool), deps);
    else if (runDrawing !== null) placeOnRunSide(runDrawing, x, kindToPlace(tool), deps);
  };
  const g = gesture.current;
  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    // EZD-2229 (audit P7): a click that ends a pinch is not a tap.
    if (g.pinched) return;
    const p = atPointer(e);
    if (p !== null) placeAt(p.x);
  };
  const startPinch = () => {
    const two = twoOf(g.pointers);
    const scale = svgScale();
    const under = two === null ? null : atSvg(two.centre);
    g.pinch =
      two === null || scale === null || under === null
        ? null
        : { box, distance: two.distance, centre: two.centre, at: { x: under.x, y: under.y }, scale };
  };
  // EZD-3051: Select (no placing tool on): a press picks and starts a drag, a move drags, the release writes once.
  // EZD-3056: a second touch drops the drag and pinches; one touch on no device pans. Placing keeps the pinch.
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    const touchPointer = e.pointerType === 'touch';
    // EZD-2229 (audit P7): the first finger (or a mouse press) starts a new gesture, whose click places again.
    if (g.pointers.size === 0) g.pinched = false;
    if (touchPointer) {
      g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (g.pointers.size >= 2) {
        g.pinched = true;
        if (drag?.cancel()) setPreview(null);
        g.pan = null;
        if (g.pointers.size === 2) startPinch();
        capture(e);
        return;
      }
    }
    const p = atPointer(e);
    if (placing || drag === null || dragFace === null || p === null || e.button !== 0) return;
    const screen = { x: e.clientX, y: e.clientY };
    const scale = svgScale();
    // EZD-2229 (audit P4): a finger picks within 22 screen pixels at any zoom, a mouse within PICK_IN as before.
    const tolerance = pickToleranceIn(e.pointerType, scale);
    const hit = drag.press(dragFace, pickable, { x: p.x, y: p.y }, screen, mayEdit, tolerance);
    if (hit === null) {
      if (touchPointer && scale !== null) {
        g.pan = { s0: screen, box, scale };
        capture(e);
      }
      return;
    }
    capture(e);
    if (selection !== undefined) selectWhenPickable(selection, hit);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (g.pointers.has(e.pointerId)) g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pinch !== null) {
      const two = twoOf(g.pointers);
      if (two !== null)
        setZoom({ key: shownKey, box: pinchBox(fit, g.pinch, two.distance, two.centre) });
      return;
    }
    if (g.pan !== null) {
      const { s0, box: b0, scale } = g.pan;
      setZoom({
        key: shownKey,
        box: panBy(b0, (e.clientX - s0.x) / scale, (e.clientY - s0.y) / scale),
      });
      return;
    }
    if (zoneEditor.onPointerMove(e)) return;
    const p = atPointer(e);
    if (placing && cabinetTool && p !== null) {
      setHover({ key: shownKey, x: p.x });
      return;
    }
    if (placing || drag === null || p === null) return;
    const next = drag.move({ x: p.x, y: p.y }, { x: e.clientX, y: e.clientY });
    if (next !== null) setPreview(next);
  };
  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    g.pointers.delete(e.pointerId);
    if (g.pinch !== null) {
      if (g.pointers.size < 2) g.pinch = null;
      return;
    }
    if (g.pan !== null) {
      g.pan = null;
      return;
    }
    if (zoneEditor.onPointerUp()) return;
    if (drag === null) return;
    drag.release();
    setPreview(null);
  };
  // A gesture the browser took over is not a drag's end: the device goes back, as with Esc.
  const onPointerCancel = (e: PointerEvent<SVGSVGElement>) => {
    g.pointers.delete(e.pointerId);
    g.pinch = null;
    g.pan = null;
    drag?.cancel();
    zoneEditor.cancel();
    setPreview(null);
  };
  // EZD-3056: with a placing tool on and the drawing focused, the arrows move the placing cursor and Enter places at
  // its x. The cursor shows while the drawing has the keyboard's focus.
  const onKeyDown = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    if (!placing || e.ctrlKey || e.metaKey || e.altKey) return;
    const moved = moveCursor(cursor, e.key, bounds);
    if (moved !== null) {
      setCursorAt({ key: shownKey, at: moved });
      setCursorShown(true);
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      setCursorShown(true);
      placeAt(cursor.x);
      e.preventDefault();
    }
  };
  const onFocus = (e: { currentTarget: Element }) => {
    let byKey = false;
    try {
      byKey = e.currentTarget.matches(':focus-visible');
    } catch {
      byKey = false;
    }
    setCursorShown(byKey);
  };
  const zoomStack = (
    <div className={styles.zoom}>
      <ZoomStack
        handle={{
          zoomIn: () => setZoom({ key: shownKey, box: zoomCentre(fit, box, ZOOM_STEP) }),
          zoomOut: () => setZoom({ key: shownKey, box: zoomCentre(fit, box, 1 / ZOOM_STEP) }),
          fit: () => setZoom(null),
        }}
      />
    </div>
  );
  const card =
    tool.on && toolStore !== undefined ? (
      (tool.tool ?? 'electrical') === 'wall-lights' ? (
        <WallLightsCard />
      ) : tool.tool === 'plumbing' ? (
        <PlumbingCard tool={toolStore} />
      ) : tool.tool === 'cabinet' ? (
        <CabinetCard tool={toolStore} />
      ) : tool.tool === 'zones' ? (
        zoneEditor.card
      ) : (
        <ElectricalCard tool={toolStore} />
      )
    ) : null;
  const name = label(entry);
  const top = `translate(0 ${H}) scale(1 -1)`;
  const svg = {
    ref: svgRef,
    className: placing ? `${styles.svg} ${styles.placing}` : styles.svg,
    onClick: placing ? onClick : undefined,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onKeyDown,
    onFocus,
    onBlur: () => setCursorShown(false),
    onPointerLeave: () => setHover(null),
    tabIndex: 0,
    role: 'img',
    'aria-label': t('office.elevation_view.drawing', { face: name }),
    viewBox: viewBoxOf(box),
    preserveAspectRatio: 'xMidYMid meet',
    'data-testid': 'elevation-drawing',
    'data-placing': placing ? 'true' : undefined,
    'data-dragging': preview === null ? undefined : 'true',
    'data-zoom': zoomOf(fit, box).toFixed(2),
  } as const;
  const cursorMark = placing && cursorShown ? <PlaceCursor at={cursor} b={bounds} /> : null;
  // EZD-3052: the Cabinet tool's preview at the pointer, else at the placing cursor when it shows.
  const previewX =
    hover !== null && hover.key === shownKey ? hover.x : cursorShown ? cursor.x : null;
  const ghost =
    placing && cabinetTool && face !== undefined && previewX !== null
      ? cabinetPreviewAt(model, face, previewX, tool.cabinet)
      : null;
  if (face === undefined) {
    const side = entry as RunSideFace;
    return (
      <RunSideCanvas
        name={name}
        drawing={runDrawing}
        step={step}
        shown={shownLayer}
        inner={inner}
        svg={{
          ...svg,
          'data-run-id': side.runId,
          'data-side': side.side,
          'data-width': W,
        } as SVGProps<SVGSVGElement>}
        top={top}
        devices={runDevices}
        selected={selected}
        cursor={
          <>
            <CheckMarks marks={marks} />
            {cursorMark}
          </>
        }
        over={
          <>
            {zoomStack}
            {card}
          </>
        }
      />
    );
  }
  return (
    <section className={styles.screen} data-testid="elevation-screen" data-state="face">
      <StepHead name={name} step={step} />
      <div className={styles.drawing}>
        <svg
          {...svg}
          data-wall-id={face.wallId}
          data-side={face.side}
          data-cabinet-preview={ghost === null ? undefined : ghost === 'refused' ? 'refused' : 'placed'}
        >
          {/* Elevation inches with y up from the floor. */}
          <g ref={inner} transform={top}>
            {drawing === null ? null : <FaceDrawing e={drawing} shown={shownObject} />}
            {zoneEditor.zones}
            {cabinets === null ? null : <Cabinets drawn={cabinets} shown={shownLayer} />}
            <Devices devices={devices} shown={shownLayer} selected={selected} />
            {zoneEditor.lines}
            {shownLayer('dimensions') ? <Dimensions dims={dims} /> : null}
            <CheckMarks marks={marks} />
            {ghost !== null && ghost !== 'refused' ? <CabinetGhost at={ghost} /> : null}
            {cursorMark}
          </g>
        </svg>
        {zoomStack}
        {card}
      </div>
    </section>
  );
}

/**
 * EZD-3051 ("Editing": "Clicking selects; the inspector shows editable fields for the selection"; AC-EZD-3051-4): the
 * inspector place while the Elevation shows: the editor's inspector panel (the Plan's, as 3D shows it) on the
 * session's selection, so a device clicked here shows its fields. It is there with nothing selected too, so a first
 * click does not resize the drawing under the pointer as a drag starts.
 */
export function ElevationInspector({
  ctx,
  Panel,
}: {
  ctx: EditorFeatureContext;
  Panel: (props: InspectorPanelProps) => ReactNode;
}): ReactElement | null {
  const r = ctx.ready;
  if (r === undefined) return null;
  return (
    <Panel
      store={r.session.store}
      selection={r.controllers.selection}
      canEdit={ctx.mayEdit}
      drawing={null}
      floors={ctx.floors}
      projectId={ctx.projectId}
      // EZD-3132: the zone the drawing last picked, so the Material section opens at its slot.
      materialFocus={ctx.page ? zoneFocusOf(ctx.page) : undefined}
    />
  );
}

export function ElevationPart({ part, ctx, Panel }: ElevationPartInput): ReactElement | null {
  if (!ctx.ready || !ctx.page) return null;
  if (part === 'inspector') return Panel ? <ElevationInspector ctx={ctx} Panel={Panel} /> : null;
  return part === 'panel' ? <ElevationPanel ctx={ctx} /> : <ElevationCanvas ctx={ctx} />;
}
