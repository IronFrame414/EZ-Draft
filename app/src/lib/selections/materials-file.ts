// EZD-3133 (2.5D build spec "Selections and materials": "The browser 3D view and the Blender render read the same
// material data"; AC-EZD-3133-1, -3, -4; vault/build/assumptions/EZD-3133.md): the materials file. One entry for every
// surface of surfaceSlots (EZD-3121) and every zone of every wall face (EZD-3122, EZD-3123), keyed by its object id and
// slot key (and the counter run's first box, `partId`, where one cabinet run holds two counters), with what is needed
// to draw its selection at true scale:
//
//   - color: the hex value (and its sheen);
//   - image: the stored image path with the image's real width and height (inches);
//   - tile: the one tile image, its width and length, the pattern, the grout width and color;
//   - slab: the slab image, its real width and height, the vein direction and where it falls (the slot's placement,
//     slab-placement.ts; a wall zone takes none, so 0, 0).
//
// An empty slot, a slot whose selection is not among `selections`, an old catalog finish and a picture selection with
// no stored image all read "neutral". Each entry is written from the drawing fields only, so no name, link, product,
// brand, cost, price or supplier ever rides along. Pure: the same model and selections give the same file, entry for
// entry, in the model's object order; materialsFileJson gives its exact bytes. No three (kinds.ts types only, not the
// zod schemas of material-selection.ts), so the render worker's bundle (EZD-3137) and the lazy 3D chunk can both take it.
import { faceZones, type FaceZonePiece, type ModelDocument } from '@ezdraft/geometry';
import { slabOffsetOf, surfaceSlots } from '@ezdraft/geometry/materials';
import type { ColorSheen, MaterialSelection, TileLayoutPattern, VeinDirection } from './kinds';

export const MATERIALS_FILE_VERSION = 1;

export type MaterialsFileMaterial =
  | 'neutral'
  | { type: 'color'; hex: string; sheen: ColorSheen | null }
  | { type: 'image'; imagePath: string; width: number; height: number }
  | {
      type: 'tile';
      imagePath: string;
      width: number;
      length: number;
      pattern: TileLayoutPattern;
      groutWidth: number;
      groutColor: string;
    }
  | {
      type: 'slab';
      imagePath: string;
      width: number;
      height: number;
      vein: VeinDirection;
      placement: { x: number; y: number };
    };

/** A wall face zone's place on its face: inches along the wall from its start and above the floor (face-zones.ts). */
export type MaterialsFileZone = {
  face: 'left' | 'right';
  kind: 'band' | 'backsplash' | 'area';
  start: number;
  end: number;
  bottom: number;
  top: number;
  pieces: FaceZonePiece[];
};

export type MaterialsFileEntry = {
  objectId: string;
  /** The EZD-3121 slot key, or a wall zone's `faces.<face>[.<band id>]` / `faceAreas.<face>.<area id>`. */
  slot: string;
  /** A counter run's first box (surface-slots.ts); null on every other surface. */
  partId: string | null;
  /** The selection drawn; null when the entry is neutral. */
  selectionId: string | null;
  /** The zone's shape on a wall face; null on every other surface. */
  zone: MaterialsFileZone | null;
  material: MaterialsFileMaterial;
};

export type MaterialsFile = {
  version: typeof MATERIALS_FILE_VERSION;
  entries: MaterialsFileEntry[];
};

const lower = (id: string) => id.toLowerCase();

/** The one key of an entry: object id, slot key and part, as the 3D and the render look a surface up. */
export function materialsFileKey(e: {
  objectId: string;
  slot: string;
  partId: string | null;
}): string {
  return `${lower(e.objectId)}|${e.slot}|${e.partId === null ? '' : lower(e.partId)}`;
}

// The drawing fields of a selection, or neutral when it has nothing to draw.
function materialOf(
  s: MaterialSelection | undefined,
  placement: { x?: unknown; y?: unknown } | null,
): MaterialsFileMaterial {
  if (s === undefined) return 'neutral';
  switch (s.kind) {
    case 'color':
      return { type: 'color', hex: s.data.hex, sheen: s.data.sheen };
    case 'product_image':
      return s.data.imagePath === null
        ? 'neutral'
        : {
            type: 'image',
            imagePath: s.data.imagePath,
            width: s.data.width,
            height: s.data.height,
          };
    case 'tile_plank':
      return s.data.imagePath === null
        ? 'neutral'
        : {
            type: 'tile',
            imagePath: s.data.imagePath,
            width: s.data.width,
            length: s.data.length,
            pattern: s.data.pattern,
            groutWidth: s.data.groutWidth,
            groutColor: s.data.groutColor,
          };
    case 'stone_slab': {
      if (s.data.imagePath === null) return 'neutral';
      const at = slabOffsetOf(s, placement);
      return {
        type: 'slab',
        imagePath: s.data.imagePath,
        width: s.data.width,
        height: s.data.height,
        vein: s.data.vein,
        placement: { x: at.x, y: at.y },
      };
    }
    default:
      return 'neutral';
  }
}

type Materials =
  Readonly<Record<string, { placement?: { x: number; y: number } } | undefined>> | undefined;

function placementOf(
  model: ModelDocument,
  objectId: string,
  slot: string,
): { x: number; y: number } | null {
  const o = model.objects.find((x) => lower(x.id) === lower(objectId));
  const attrs = (o?.data as { attributes?: { materials?: Materials } } | undefined)?.attributes;
  const p = attrs?.materials?.[slot]?.placement;
  return p === undefined ? null : { x: p.x, y: p.y };
}

/** The materials file of `model` with the project's `selections`. */
export function materialsFile(
  model: ModelDocument,
  selections: readonly MaterialSelection[],
): MaterialsFile {
  const byId = new Map(selections.map((s) => [lower(s.id), s]));
  const entries: MaterialsFileEntry[] = [];
  const add = (
    objectId: string,
    slot: string,
    partId: string | null,
    selectionId: string | null,
    zone: MaterialsFileZone | null,
    placement: { x: number; y: number } | null,
  ) => {
    const material = materialOf(
      selectionId === null ? undefined : byId.get(lower(selectionId)),
      placement,
    );
    entries.push({
      objectId,
      slot,
      partId,
      selectionId: material === 'neutral' ? null : selectionId,
      zone,
      material,
    });
  };

  for (const s of surfaceSlots(model))
    add(
      s.objectId,
      s.slot,
      s.partId,
      s.selectionId,
      null,
      s.selectionId === null ? null : placementOf(model, s.objectId, s.slot),
    );

  for (const w of model.objects) {
    if (w.type !== 'wall' || w.data.status === 'demo') continue;
    for (const face of ['left', 'right'] as const) {
      for (const z of faceZones(model, w.id, face) ?? []) {
        const slot =
          z.areaId !== null
            ? `faceAreas.${face}.${z.areaId}`
            : z.bandId !== null
              ? `faces.${face}.${z.bandId}`
              : `faces.${face}`;
        const zone: MaterialsFileZone = {
          face,
          kind: z.kind,
          start: z.start,
          end: z.end,
          bottom: z.bottom,
          top: z.top,
          pieces: z.pieces.map((p) => ({ lo: p.lo, hi: p.hi, bottom: p.bottom, top: p.top })),
        };
        add(w.id, slot, null, z.selectionId, zone, null);
      }
    }
  }
  return { version: MATERIALS_FILE_VERSION, entries };
}

/** The file's exact bytes: the same model and selections always give the same text. */
export function materialsFileJson(file: MaterialsFile): string {
  return JSON.stringify(file);
}
