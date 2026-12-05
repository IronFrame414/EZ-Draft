// EZD-912 (S11 "Cut section / callout from reference"; Q-0786; vault/build/assumptions/EZD-912.md Settled "What
// 'from reference' means", "The gray copy of the architect's linework (Q-0786)"): a section line or bubble placed on
// the architect's reference keeps a copy of the reference lines around it in the new detail, on a locked layer
// "Architect reference".
// - The plan side (controller/detail-callout.ts): when the callout's first point is on reference linework, the shown
//   reference lines around it are clipped and moved into detail inches (@ezdraft/geometry/detail reference-copy) and
//   kept in this tab's session storage under a new key, which rides on the New detail address (`&ref=<key>`), as the
//   callout itself does (detail-rail.ts calloutHref; the key is added and read here, so the rail's file, which is in
//   the editor's first download, holds none of this). The address cannot hold thousands of lines.
// - The detail side (DetailEditor make): Create takes the copy back (once) and adds the layer and its lines.
// It is a copy: a later architect version does not change it. Lines are clipped; the architect's text comes as text,
// each line of it whole when its middle is inside (Settled "Text and hatches are kept as lines and text").
import {
  DETAIL_ITEMS_MAX,
  DETAIL_SHAPES_MAX,
  DETAIL_TEXT_MAX,
  NOTE_PAPER_SIZE,
  type DetailLayer,
  type DetailShape,
  type DetailText,
  type Point,
  type ReferenceSnapIndex,
} from '@ezdraft/geometry';
import {
  bubbleCopyBox,
  bubbleReferenceCopy,
  bubbleReferenceTexts,
  referenceSegmentsIn,
  referenceTextsOf,
  sectionCopyBox,
  sectionReferenceCopy,
  sectionReferenceTexts,
  shownReferenceLayers,
  type ReferenceCopyText,
} from '@ezdraft/geometry/detail';

const KEY_PREFIX = 'ezdraft.detail.reference-copy.';
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a plan callout asks: a bubble at one point or a section line between two. */
export type CopyAsk = { kind: 'bubble'; at: Point } | { kind: 'section'; a: Point; b: Point };

/** The copy: its lines (flat detail inches, x1, y1, x2, y2) and its text (each by its middle, in detail inches). */
export type ReferenceCopy = { lines: number[]; texts: ReferenceCopyText[] };

type Placement = { x: number; y: number; rotationDeg: number };

/**
 * The copy a callout placed on the reference keeps, or null when the callout is not on the reference: no reference
 * shown, or its first point not on a reference line within `tolerance` (plan inches). `bubbleRadius`: the bubble's
 * circle in plan inches. `unplace` takes a plan point into the reference file's inches for the index's placement (the
 * EZD-903 alignment undone; a rigid move, so the clip and the detail's inches come out the same). Lines are clipped;
 * a text is kept whole when its middle is inside (Settled "Text and hatches are kept as lines and text").
 */
export function referenceCopyFor(
  ask: CopyAsk,
  index: ReferenceSnapIndex | null,
  tolerance: number,
  bubbleRadius: number,
  unplace: (placement: Placement | null, p: Point) => Point = (_placement, p) => p,
): ReferenceCopy | null {
  if (index === null || index.shownLayers === undefined) return null;
  const first = ask.kind === 'bubble' ? ask.at : ask.a;
  if (!index.hit(first, tolerance)) return null;
  const all = index.shownLayers();
  const shown = shownReferenceLayers(all);
  const texts = referenceTextsOf(shown);
  const toFile = (p: Point) => unplace(all.placement ?? null, p);
  if (ask.kind === 'bubble') {
    const at = toFile(ask.at);
    // The clip is about the centre in the file's axes; a bubble's copy keeps the plan's axes (Open row "Bubble copy
    // coordinates"), so it is turned back by the alignment's rotation about the centre. (A section's copy is laid
    // along its own line, so it needs no turn.)
    const deg = all.placement?.rotationDeg ?? 0;
    const cos = Math.cos((deg * Math.PI) / 180);
    const sin = Math.sin((deg * Math.PI) / 180);
    const lines = bubbleReferenceCopy(
      at,
      bubbleRadius,
      referenceSegmentsIn(shown, bubbleCopyBox(at, bubbleRadius)),
    );
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const x = lines[i]!;
      const y = lines[i + 1]!;
      lines[i] = x * cos - y * sin;
      lines[i + 1] = x * sin + y * cos;
    }
    return {
      lines,
      texts: bubbleReferenceTexts(at, bubbleRadius, texts).map((t) => {
        const turned = (((t.rotationDeg + deg) % 360) + 360) % 360;
        return {
          ...t,
          x: t.x * cos - t.y * sin,
          y: t.x * sin + t.y * cos,
          rotationDeg: turned > 180 ? turned - 360 : turned,
        };
      }),
    };
  }
  const line = { a: toFile(ask.a), b: toFile(ask.b) };
  return {
    lines: sectionReferenceCopy(line, referenceSegmentsIn(shown, sectionCopyBox(line))),
    texts: sectionReferenceTexts(line, texts),
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const sessionStore = (): Store | null => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Keeps the copy for the detail page; its key, or null when storage refuses (the detail is then made without it). */
export function stashReferenceCopy(
  copy: ReferenceCopy,
  newKey: () => string = () => crypto.randomUUID(),
  store: Store | null = sessionStore(),
): string | null {
  if (store === null) return null;
  const key = newKey();
  try {
    store.setItem(
      KEY_PREFIX + key,
      JSON.stringify({
        lines: copy.lines.map(round4),
        texts: copy.texts.map((t) => [
          round4(t.x),
          round4(t.y),
          round4(t.rotationDeg),
          round4(t.height),
          t.text,
        ]),
      }),
    );
    return key;
  } catch {
    return null;
  }
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** The copy kept under `key` (removed as it is read), or null when there is none or it does not read right. */
export function takeReferenceCopy(
  key: string,
  store: Store | null = sessionStore(),
): ReferenceCopy | null {
  if (store === null || !TOKEN.test(key)) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(KEY_PREFIX + key);
    store.removeItem(KEY_PREFIX + key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  const o = v as { lines?: unknown; texts?: unknown } | null;
  if (o === null || typeof o !== 'object' || !Array.isArray(o.lines) || !Array.isArray(o.texts))
    return null;
  if (o.lines.length % 4 !== 0 || !o.lines.every(isNum)) return null;
  const texts: ReferenceCopyText[] = [];
  for (const t of o.texts as unknown[]) {
    if (
      !Array.isArray(t) ||
      t.length !== 5 ||
      !t.slice(0, 4).every(isNum) ||
      typeof t[4] !== 'string'
    )
      return null;
    texts.push({ x: t[0], y: t[1], rotationDeg: t[2], height: t[3], text: t[4] });
  }
  return { lines: o.lines as number[], texts };
}

/** Whether a string is a copy key (the address's `ref`). */
export const isReferenceCopyKey = (key: string): boolean => TOKEN.test(key);

/** A New detail address (detail-rail.ts calloutHref) naming the kept copy: `&ref=<key>`. */
export const withReferenceCopyKey = (href: string, key: string | null): string =>
  key === null ? href : `${href}&ref=${encodeURIComponent(key)}`;

/** The copy key a New detail address names, or null (none, or one that does not read right). */
export function referenceCopyKeyOf(search: string): string | null {
  const key = new URLSearchParams(search).get('ref');
  return key !== null && TOKEN.test(key) ? key : null;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]+/g;

/**
 * The detail's locked "Architect reference" layer, its lines (`beyond` lines, drawn light gray by the layer) and its
 * text (at its own size and turn; `paperSize` is the note size, unused while `heightIn` is set). Only as many lines as
 * the detail's shape cap leaves after `taken` shapes, and as many texts as the item cap (Open row "Copy size").
 */
export function referenceCopyLayer(
  copy: ReferenceCopy,
  o: { layerId: string; name: string; newId: () => string; taken: number },
): { layer: DetailLayer; shapes: DetailShape[]; texts: DetailText[] } {
  const layer: DetailLayer = {
    id: o.layerId,
    name: o.name,
    visible: true,
    locked: true,
    reference: true,
  };
  const room = Math.max(0, DETAIL_SHAPES_MAX - o.taken);
  const segments = copy.lines;
  const shapes: DetailShape[] = [];
  for (let i = 0; i + 3 < segments.length && shapes.length < room; i += 4)
    shapes.push({
      id: o.newId(),
      kind: 'line',
      role: 'beyond',
      layer: o.layerId,
      a: { x: segments[i]!, y: segments[i + 1]! },
      b: { x: segments[i + 2]!, y: segments[i + 3]! },
    });
  const texts: DetailText[] = [];
  for (const t of copy.texts) {
    if (texts.length >= DETAIL_ITEMS_MAX) break;
    const text = [...t.text.replace(CONTROL, ' ')].slice(0, DETAIL_TEXT_MAX).join('');
    if (!/[^\s]/.test(text) || !(t.height > 0)) continue;
    texts.push({
      id: o.newId(),
      position: { x: t.x, y: t.y },
      text,
      paperSize: NOTE_PAPER_SIZE,
      layer: o.layerId,
      rotationDeg: t.rotationDeg,
      heightIn: t.height,
    });
  }
  return { layer, shapes, texts };
}
