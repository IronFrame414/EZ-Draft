// EZD-302 (phase-03 "Uses the DXF parser chosen in EZD-029"; docs/architecture.md ### DXF (EZD-029)): reads a DXF
// into the plain lines, arcs and polylines the detector needs, in model inches (03 rule 5). Runs in background jobs
// only (architecture "Where parsing runs"). Decoding rule from EZD-029: the text is read as latin1 to find
// $ACADVER; AC1021 (R2007) and later are decoded as UTF-8. A binary DXF is refused (binary_dxf), as is text the
// parser cannot read (unreadable_dxf). Units come from $INSUNITS; a missing or unitless value is read as inches
// (vault/build/assumptions.md EZD-302).
// EZD-901a: the parser comes from createDxfParser (reference-dxf/parser.ts), the one parser for imports and
// references (R26 R16), which also reads HATCH; a hatch is still a type this detector does not use (skipped).
import { decodeDxfBytes, DxfDecodeError } from '../reference-dxf/decode';
import { createDxfParser } from '../reference-dxf/parser';
import { DxfEntityLimitError } from '../../../lib/defaults/dxf-limits';

export type Pt = { x: number; y: number };
export type DxfLine = { layer: string; a: Pt; b: Pt };
export type DxfArc = {
  layer: string;
  center: Pt;
  radius: number;
  startDeg: number;
  endDeg: number;
};
export type DxfPolyline = { layer: string; points: Pt[]; closed: boolean };
export type DxfDrawing = {
  layers: string[];
  lines: DxfLine[];
  arcs: DxfArc[];
  polylines: DxfPolyline[];
  // Entity types the detector does not use, counted by type (R26 R16: never dropped silently).
  skipped: Record<string, number>;
};

export class DxfReadError extends Error {
  constructor(readonly code: 'binary_dxf' | 'unreadable_dxf') {
    super(code);
    this.name = 'DxfReadError';
  }
}

// $INSUNITS codes (AutoCAD DXF reference, HEADER $INSUNITS) to inches.
const INCHES_PER_UNIT: Record<number, number> = {
  0: 1,
  1: 1,
  2: 12,
  4: 1 / 25.4,
  5: 1 / 2.54,
  6: 1 / 0.0254,
};

// EZD-901a: the one decoding rule (reference-dxf/decode.ts), which also reads $DWGCODEPAGE.
export function decodeDxf(bytes: Uint8Array): string {
  try {
    return decodeDxfBytes(bytes);
  } catch (e) {
    if (e instanceof DxfDecodeError) throw new DxfReadError('binary_dxf');
    throw e;
  }
}

// EZD-1702 (11 Performance "DXF size limits"; vault/build/assumptions/EZD-1702.md Settled "Where the limits apply"):
// the drawing's entity count from a raw scan, so it is known before the parser builds anything and does not depend on
// which types the parser reads. It counts the top-level entities of model space and of every layout, as the fixtures'
// entityCount and the benchmark's 150,000 do: each group 0 of the ENTITIES section, plus each entity of a layout's
// block (*Paper_Space, *Paper_Space0, ...; a layout after the first keeps its entities there). Block definitions are
// not counted again (their INSERTs are), nor the parts that belong to the entity before them (VERTEX and SEQEND of
// an old POLYLINE, ATTRIB and SEQEND of an INSERT with attributes).
const ENTITY_PARTS = new Set(['VERTEX', 'SEQEND', 'ATTRIB']);
const LAYOUT_BLOCK = /^\*(paper|model)_space/i;

export function countDxfEntities(text: string): number {
  const lines = text.split(/\r?\n/);
  let section = '';
  let expectSection = false;
  // In BLOCKS: the open block's name is still to come (after BLOCK), and whether it is a layout's.
  let blockName = false;
  let layoutBlock = false;
  let count = 0;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const value = lines[i + 1].trim();
    if (code === '0') {
      expectSection = value === 'SECTION';
      blockName = false;
      if (value === 'SECTION' || value === 'ENDSEC' || value === 'EOF') {
        section = '';
        layoutBlock = false;
        continue;
      }
      if (section === 'BLOCKS') {
        if (value === 'BLOCK') blockName = true;
        else if (value === 'ENDBLK') layoutBlock = false;
        else if (layoutBlock && !ENTITY_PARTS.has(value)) count += 1;
        continue;
      }
      if (section === 'ENTITIES' && !ENTITY_PARTS.has(value)) count += 1;
      continue;
    }
    if (expectSection && code === '2') {
      section = value;
      expectSection = false;
    } else if (blockName && code === '2') {
      layoutBlock = LAYOUT_BLOCK.test(value);
      blockName = false;
    }
  }
  return count;
}

/** EZD-1702: throws DxfEntityLimitError when the drawing has more entities than `maxEntities`. */
export function checkDxfEntities(text: string, maxEntities: number | undefined): void {
  if (maxEntities === undefined) return;
  const n = countDxfEntities(text);
  if (n > maxEntities) throw new DxfEntityLimitError(n, maxEntities);
}

type RawPoint = { x?: unknown; y?: unknown };
type RawEntity = {
  type?: unknown;
  layer?: unknown;
  vertices?: RawPoint[];
  center?: RawPoint;
  radius?: unknown;
  startAngle?: unknown;
  endAngle?: unknown;
  shape?: unknown;
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// EZD-1702: with `maxEntities`, a drawing over the limit throws DxfEntityLimitError before it is parsed.
export function readDxf(bytes: Uint8Array, opts: { maxEntities?: number } = {}): DxfDrawing {
  const text = decodeDxf(bytes);
  checkDxfEntities(text, opts.maxEntities);
  let parsed: { header?: Record<string, unknown>; entities?: RawEntity[]; tables?: unknown } | null;
  try {
    parsed = createDxfParser().parseSync(text) as typeof parsed;
  } catch {
    throw new DxfReadError('unreadable_dxf');
  }
  if (!parsed || !Array.isArray(parsed.entities)) throw new DxfReadError('unreadable_dxf');

  const units = num(parsed.header?.['$INSUNITS']) ?? 0;
  const k = INCHES_PER_UNIT[units] ?? 1;
  const pt = (p: RawPoint | undefined): Pt | null => {
    const x = num(p?.x);
    const y = num(p?.y);
    return x === null || y === null ? null : { x: x * k, y: y * k };
  };

  const out: DxfDrawing = { layers: [], lines: [], arcs: [], polylines: [], skipped: {} };
  const layers = new Set<string>();
  const skip = (type: string) => {
    out.skipped[type] = (out.skipped[type] ?? 0) + 1;
  };
  for (const e of parsed.entities) {
    const type = typeof e.type === 'string' ? e.type : 'UNKNOWN';
    const layer = typeof e.layer === 'string' ? e.layer : '0';
    layers.add(layer);
    if (type === 'LINE') {
      const a = pt(e.vertices?.[0]);
      const b = pt(e.vertices?.[1]);
      if (a && b) out.lines.push({ layer, a, b });
      else skip(type);
    } else if (type === 'ARC') {
      const center = pt(e.center);
      const r = num(e.radius);
      const s = num(e.startAngle);
      const t = num(e.endAngle);
      if (center && r !== null && s !== null && t !== null) {
        out.arcs.push({
          layer,
          center,
          radius: r * k,
          startDeg: (s * 180) / Math.PI,
          endDeg: (t * 180) / Math.PI,
        });
      } else skip(type);
    } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
      const points = (e.vertices ?? []).map(pt).filter((p): p is Pt => p !== null);
      if (points.length >= 2) out.polylines.push({ layer, points, closed: e.shape === true });
      else skip(type);
    } else {
      skip(type);
    }
  }
  out.layers = [...layers].sort();
  return out;
}
