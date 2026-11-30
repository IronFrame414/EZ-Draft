// EZD-901a (R26 R16 "unsupported entity types are counted"; docs/architecture.md ### DXF (EZD-029) "Counting
// method"): EZD-029's raw scanner (spikes/EZD-029-dxf/src/raw-scan.mjs), which counts the entity records of a text
// DXF by type with no parser, so not read = raw count - parsed count, for ENTITIES and BLOCKS together. VERTEX,
// ATTRIB and SEQEND are sub-records of the record before them and are counted apart.

const SUB_RECORDS = new Set(['VERTEX', 'ATTRIB', 'SEQEND']);

// EZD-905 (vault/build/assumptions/EZD-905.md Settled "Layout names"): the parser has no OBJECTS reading, so the
// scanner also reads each LAYOUT object (DXF Reference, LAYOUT): after `100 AcDbLayout`, the layout name (1), tab
// order (71), paper limits (10/20, 11/21) and the handle of its block record (330; 340 when a writer puts it there).
// The group 1 before AcDbLayout is the page setup name of AcDbPlotSettings, never the layout's.
export type RawLayout = {
  handle: string | null;
  name: string;
  tabOrder: number;
  blockRecord: string | null;
  limits: { min: { x: number; y: number }; max: { x: number; y: number } } | null;
};

export type RawScan = {
  // Entity records in ENTITIES and inside BLOCKS definitions, by type.
  byType: Record<string, number>;
  subRecords: Record<string, number>;
  // LAYOUT objects in file order (Model's among them).
  layouts: RawLayout[];
  // LAYER table records by handle (a VIEWPORT names its frozen layers by handle, group 341).
  layerByHandle: Record<string, string>;
};

const bump = (map: Record<string, number>, key: string) => {
  map[key] = (map[key] ?? 0) + 1;
};

// Group-code / value pairs; a trailing \r is removed, so CRLF and LF files give the same result.
export function rawScan(text: string): RawScan {
  const lines = text.split('\n');
  const out: RawScan = { byType: {}, subRecords: {}, layouts: [], layerByHandle: {} };
  const valueAt = (j: number) => {
    const raw = lines[j] ?? '';
    return (raw.endsWith('\r') ? raw.slice(0, -1) : raw).trim();
  };
  // The group pairs of the record whose type is at line i + 1, up to the next group 0.
  const recordGroups = (i: number): { groups: Array<[number, string]>; end: number } => {
    const groups: Array<[number, string]> = [];
    let j = i + 2;
    for (; j + 1 < lines.length; j += 2) {
      const c = parseInt(lines[j].trim(), 10);
      if (c === 0) break;
      groups.push([c, valueAt(j + 1)]);
    }
    return { groups, end: j - 2 };
  };
  let section: string | null = null;
  let inBlock = false;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (code !== 0) continue;
    const raw = lines[i + 1];
    const value = (raw.endsWith('\r') ? raw.slice(0, -1) : raw).trim();
    if (value === 'SECTION') {
      const name = lines[i + 3];
      section = parseInt(lines[i + 2]?.trim() ?? '', 10) === 2 && name !== undefined ? name.trim() : null;
      i += 2;
      continue;
    }
    if (value === 'ENDSEC') {
      section = null;
      inBlock = false;
      continue;
    }
    if (value === 'EOF') break;
    if (section === 'OBJECTS' && value === 'LAYOUT') {
      const { groups, end } = recordGroups(i);
      out.layouts.push(layoutOf(groups));
      i = end;
      continue;
    }
    if (section === 'TABLES' && value === 'LAYER') {
      const { groups, end } = recordGroups(i);
      const handle = groups.find(([c]) => c === 5)?.[1];
      const name = groups.find(([c]) => c === 2)?.[1];
      if (handle && name !== undefined) out.layerByHandle[handle.toUpperCase()] = name;
      i = end;
      continue;
    }
    if (section === 'ENTITIES') {
      if (SUB_RECORDS.has(value)) bump(out.subRecords, value);
      else bump(out.byType, value);
    } else if (section === 'BLOCKS') {
      if (value === 'BLOCK') inBlock = true;
      else if (value === 'ENDBLK') inBlock = false;
      else if (inBlock) {
        if (SUB_RECORDS.has(value)) bump(out.subRecords, value);
        else bump(out.byType, value);
      }
    }
  }
  return out;
}

function layoutOf(groups: Array<[number, string]>): RawLayout {
  const out: RawLayout = { handle: null, name: '', tabOrder: 0, blockRecord: null, limits: null };
  let inLayout = false;
  let record340: string | null = null;
  const lim = { x0: NaN, y0: NaN, x1: NaN, y1: NaN };
  for (const [code, value] of groups) {
    if (code === 5 && out.handle === null) out.handle = value.toUpperCase();
    else if (code === 100) inLayout = value === 'AcDbLayout';
    else if (!inLayout) continue;
    else if (code === 1) out.name = value;
    else if (code === 71) out.tabOrder = parseInt(value, 10) || 0;
    else if (code === 330 && out.blockRecord === null) out.blockRecord = value.toUpperCase();
    else if (code === 340 && record340 === null) record340 = value.toUpperCase();
    else if (code === 10) lim.x0 = parseFloat(value);
    else if (code === 20) lim.y0 = parseFloat(value);
    else if (code === 11) lim.x1 = parseFloat(value);
    else if (code === 21) lim.y1 = parseFloat(value);
  }
  out.blockRecord ??= record340;
  if ([lim.x0, lim.y0, lim.x1, lim.y1].every(Number.isFinite)) {
    out.limits = { min: { x: lim.x0, y: lim.y0 }, max: { x: lim.x1, y: lim.y1 } };
  }
  return out;
}
