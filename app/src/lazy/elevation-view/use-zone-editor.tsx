// EZD-3132 (ticket spec_ref; AC-EZD-3132-1 to -4; vault/build/assumptions/EZD-3132.md): the Elevation canvas's zone
// editing on the shown wall face, on the session's model store and selection.
// - The face's zones (faceZones, EZD-3122 and EZD-3123) and band lines are drawn whenever the face has a band or an area
//   zone, or the Zones tool is on; every member sees them.
// - Their selection names come from the project's selections, read once (lib/selections/selection-picker.ts) when a
//   shown zone holds a selection; until then the labels show the area alone.
// - A press on a zone that has a slot selects the wall and asks the inspector to open the Material section at that slot
//   (editor/elevation/zone-focus.ts).
// - With the Zones tool on and the member free to edit: the card's Add band, Up 1", Down 1" and Delete; a drag on a
//   line (previewed, written once on release, so one undo step; Esc or a cancelled pointer puts it back); and with a
//   line chosen, ArrowUp and ArrowDown move it 1" and Delete removes it. Each action is one change on the store.
import { faceZones, type FaceZone } from '@ezdraft/geometry/walls';
import type { ElevationFace } from '@ezdraft/geometry/elevations';
import type { ModelObject } from '@ezdraft/geometry';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import {
  addBand,
  bandLines,
  clampBandTop,
  deleteBand,
  moveBand,
  BAND_STEP_IN,
  type BandLine,
} from '../../editor/elevation/zone-edit';
import { focusZone, zoneFocusOf } from '../../editor/elevation/zone-focus';
import type { ModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import { useStoreValue } from '../../editor/shared/use-store-value';
import { useT } from '../../lib/messages';
import {
  withBandTop,
  ZoneLayer,
  zoneKeyAction,
  zoneLabel,
  ZonesCard,
  zoneSlotKey,
  type ZoneNameOf,
} from './elevation-zones';

type XY = { x: number; y: number };
type Store = Pick<ModelStore, 'getState' | 'applyEdit' | 'subscribe'>;

export type ZoneEditorInput = {
  face: ElevationFace | undefined;
  model: readonly ModelObject[];
  store: Store | null;
  selection: { select(ids: readonly string[]): void } | null;
  /** The page the canvas and inspector parts share (zone focus), or null. */
  page: object | null;
  projectId: string | null;
  /** The Zones tool is on and the member may edit now. */
  editing: boolean;
  /** A placing tool is on: a press places, so a zone press picks nothing. */
  placing: boolean;
  /** The pointer's point in elevation inches, or null before the drawing is laid out. */
  atPointer: (e: { clientX: number; clientY: number }) => XY | null;
  fetcher?: (input: string, init?: RequestInit) => Promise<Response>;
  newId?: () => string;
};

export type ZoneEditor = {
  /** Under the cabinets and devices: fills, outlines and labels; null when nothing is drawn. */
  zones: ReactElement | null;
  /** Over everything: the band lines (with drag handles while editing). */
  lines: ReactElement | null;
  card: ReactElement | null;
  /** A window key: true when the zone editor used it. */
  onKey: (e: KeyboardEvent) => boolean;
  /** The canvas's pointer events during a line drag: true when the drag took them. */
  onPointerMove: (e: { clientX: number; clientY: number }) => boolean;
  onPointerUp: () => boolean;
  cancel: () => boolean;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
/** The project's selection names by lower-case id, or null when the read failed. */
type Names = ReadonlyMap<string, string> | null;

/**
 * The project's selections' names (GET /api/projects/[id]/material-selections, the route the Material section's picker
 * reads). Its own small read: the picker module stays on the inspector's lazy path (material-lazy.test.ts).
 */
export async function readSelectionNames(fetcher: Fetch, projectId: string): Promise<Names> {
  try {
    const res = await fetcher(`/api/projects/${encodeURIComponent(projectId)}/material-selections`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as { selections?: { id?: unknown; name?: unknown }[] };
    if (!Array.isArray(json.selections)) return null;
    const out = new Map<string, string>();
    for (const r of json.selections)
      if (typeof r.id === 'string' && typeof r.name === 'string') out.set(r.id.toLowerCase(), r.name);
    return out;
  } catch {
    return null;
  }
}

const browserFetch = (input: string, init?: RequestInit) => fetch(input, init);
const faceKey = (f: ElevationFace | undefined) => (f === undefined ? '' : `${f.wallId}:${f.side}`);

type Drag = { key: string; line: BandLine; startTop: number; startY: number; top: number };

export function useZoneEditor(input: ZoneEditorInput): ZoneEditor {
  const t = useT();
  const { face, model, store, selection, page, projectId, editing, placing, atPointer } = input;
  const objects = useStoreValue(store, (s) => s.getState().objects, null) as Objects | null;
  const key = faceKey(face);
  const [chosenAt, setChosen] = useState<{ key: string; bandId: string } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // The drag as the handlers last set it (a release can come before the render of the last move).
  const dragRef = useRef<Drag | null>(null);
  const setDragNow = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const fetcher = input.fetcher ?? browserFetch;
  // The names of the project read, once per project: undefined until read.
  const [names, setNames] = useState<{ projectId: string; names: Names } | undefined>(undefined);
  const live = drag !== null && drag.key === key ? drag : null;
  const zones = useMemo<FaceZone[]>(() => {
    if (face === undefined) return [];
    const shown = live === null ? model : withBandTop(model, face, live.line.bandId, live.top);
    return faceZones({ objects: shown as ModelObject[] }, face.wallId, face.side) ?? [];
  }, [model, face, live]);
  const lines = useMemo<BandLine[]>(() => {
    if (face === undefined || objects === null) return [];
    const all = bandLines(objects, face.wallId, face.side);
    return live === null ? all : all.map((l) => (l.bandId === live.line.bandId ? { ...l, top: live.top } : l));
  }, [objects, face, live]);
  const hasSelection = zones.some((z) => z.selectionId !== null);
  const readFor = names?.projectId ?? null;
  useEffect(() => {
    if (projectId === null || !hasSelection || readFor === projectId) return;
    let live = true;
    void readSelectionNames(fetcher, projectId).then((n) => {
      if (live) setNames({ projectId, names: n });
    });
    return () => {
      live = false;
    };
    // The fetcher is fixed for a page; a new project reads its own rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, hasSelection, readFor]);
  const nameOf: ZoneNameOf = (id) => {
    if (id === null) return null;
    const read = names !== undefined && names.projectId === projectId ? names.names : null;
    if (read === null) return undefined;
    return read.get(id.toLowerCase()) ?? null;
  };
  const chosen = chosenAt !== null && chosenAt.key === key && lines.some((l) => l.bandId === chosenAt.bandId)
    ? chosenAt.bandId
    : null;

  const apply = (change: ReturnType<typeof moveBand>) => {
    if (change !== null && store !== null) store.applyEdit([change]);
  };
  const move = (bandId: string, by: 1 | -1) => {
    if (face === undefined || store === null) return;
    const now = store.getState().objects;
    const line = bandLines(now, face.wallId, face.side).find((l) => l.bandId === bandId);
    if (line === undefined) return;
    apply(moveBand(now, face.wallId, face.side, bandId, line.top + by * BAND_STEP_IN));
  };
  const remove = (bandId: string) => {
    if (face === undefined || store === null) return;
    apply(deleteBand(store.getState().objects, face.wallId, face.side, bandId));
    setChosen(null);
  };
  const add = (text: string) => {
    if (face === undefined || store === null) return 'office.elevation_view.zones.gone' as const;
    const r = addBand(store.getState().objects, face.wallId, face.side, text, input.newId ?? (() => crypto.randomUUID()));
    if (!r.ok) return r.message;
    store.applyEdit([r.change]);
    setChosen({ key, bandId: r.bandId });
    return null;
  };
  const pick = (zone: FaceZone) => {
    if (face === undefined || placing) return;
    const slot = zoneSlotKey(zone, face.side);
    if (slot === null) return;
    selection?.select([face.wallId]);
    if (page !== null) focusZone(zoneFocusOf(page), face.wallId, slot);
    // A zone with a line at its top chooses that line; any other zone chooses none.
    const line = editing && zone.bandId !== null ? lines.find((l) => l.bandId === zone.bandId) : undefined;
    setChosen(line === undefined ? null : { key, bandId: line.bandId });
  };
  const onLineDown = (e: PointerEvent<SVGLineElement>, line: BandLine) => {
    e.stopPropagation();
    if (!editing || e.button !== 0) return;
    const p = atPointer(e);
    if (p === null) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser no longer knows: the drag still follows the canvas's events.
    }
    setChosen({ key, bandId: line.bandId });
    setDragNow({ key, line, startTop: line.top, startY: p.y, top: line.top });
  };

  const shown = face !== undefined && (editing || zones.some((z) => z.bandId !== null || z.kind !== 'band'));
  const label = (z: FaceZone) => zoneLabel(t, z, nameOf);
  return {
    zones:
      shown && face !== undefined ? (
        <ZoneLayer
          part="zones"
          face={face}
          zones={zones}
          lines={lines}
          label={label}
          editing={editing}
          chosen={chosen}
          onPick={placing ? undefined : pick}
        />
      ) : null,
    lines:
      shown && face !== undefined && lines.length > 0 ? (
        <ZoneLayer
          part="lines"
          face={face}
          zones={zones}
          lines={lines}
          label={label}
          editing={editing}
          chosen={chosen}
          onLineDown={onLineDown}
        />
      ) : null,
    card:
      editing && face !== undefined ? (
        <ZonesCard
          lines={lines}
          chosen={chosen}
          onChoose={(bandId) => setChosen(bandId === null ? null : { key, bandId })}
          onAdd={add}
          onMove={move}
          onDelete={remove}
        />
      ) : null,
    onKey(e) {
      const action = zoneKeyAction(e, editing, chosen);
      if (action === null) return false;
      // Delete with no line chosen is used and does nothing (never the editor's Delete of the selected wall).
      if (chosen === null) return true;
      if (action === 'delete') remove(chosen);
      else move(chosen, action === 'up' ? 1 : -1);
      return true;
    },
    onPointerMove(e) {
      const d = dragRef.current;
      if (d === null) return false;
      const p = atPointer(e);
      if (p !== null) {
        const top = clampBandTop(d.line, d.startTop + (p.y - d.startY));
        if (top !== d.top) setDragNow({ ...d, top });
      }
      return true;
    },
    onPointerUp() {
      const d = dragRef.current;
      if (d === null) return false;
      setDragNow(null);
      if (face !== undefined && store !== null && d.top !== d.startTop)
        apply(moveBand(store.getState().objects, face.wallId, face.side, d.line.bandId, d.top));
      return true;
    },
    cancel() {
      if (dragRef.current === null) return false;
      setDragNow(null);
      return true;
    },
  };
}
