// EZD-1617 (S15e Decision 3 "The edge profile library (eased, bevel, half bullnose, full bullnose, ogee, mitered apron,
// custom: name and section drawing) is managed here"; vault/build/assumptions/EZD-1617.md Settled "Edge profile
// library"): custom edge profiles, shared by Settings > Catalog, its routes and the library read. Browser and server; no
// imports, so the editor's library read pulls in nothing else.

/** A profile name: 1-60 characters after trimming (as the other Settings > Catalog names). */
export const EDGE_NAME_MAX = 60;
/** A custom profile's key: the seeded Custom row or one added in Settings. The six others are standard (fixed). */
export function isCustomEdgeKey(key: string): boolean {
  return key === 'custom' || /^custom_[0-9a-f]{12}$/.test(key);
}

/** edge_profile.thickness and radius: inches, thickness above 0, both at most 12. */
export const EDGE_LENGTH_MAX_IN = 12;
/** edge_profile.section_svg holds at most 20,000 characters. */
export const EDGE_SVG_MAX = 20000;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The simple section of a custom profile, drawn the way EZD-417's are: the slab's cut end, 60 wide by 40 high, the
 * edge on the right, its top corner rounded by the radius in proportion to the thickness. */
export function customSectionSvg(thicknessIn: number, radiusIn: number): string {
  const h = 20;
  const r = thicknessIn > 0 ? round3(Math.min(h, Math.max(0, (radiusIn / thicknessIn) * h))) : 0;
  const d = r > 0 ? `M0 10 H${round3(60 - r)} A${r} ${r} 0 0 1 60 ${round3(10 + r)} V30 H0 Z` : 'M0 10 H60 V30 H0 Z';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="' +
    d +
    '" fill="#e8e4dc" stroke="#33363d" stroke-width="1.5"/></svg>'
  );
}

export type EdgeProfileInput = { name?: string; thickness?: number; radius?: number; sectionSvg?: string };

const edgeLengthOk = (v: unknown, min: 'positive' | 'zero'): v is number =>
  typeof v === 'number' &&
  Number.isFinite(v) &&
  (min === 'positive' ? v > 0 : v >= 0) &&
  v <= EDGE_LENGTH_MAX_IN;

/** POST /api/edge-profiles (all of name, thickness, radius) and PATCH /api/edge-profiles/[id] (any of them, and
 * sectionSvg) bodies, checked; the name trimmed. null when not valid. */
export function parseEdgeProfileBody(raw: unknown, mode: 'add' | 'change'): EdgeProfileInput | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const allowed = mode === 'add' ? ['name', 'thickness', 'radius'] : ['name', 'thickness', 'radius', 'sectionSvg'];
  if (Object.keys(r).some((k) => !allowed.includes(k))) return null;
  const out: EdgeProfileInput = {};
  if (r.name !== undefined) {
    if (typeof r.name !== 'string') return null;
    const name = r.name.trim();
    if (name.length < 1 || name.length > EDGE_NAME_MAX) return null;
    out.name = name;
  }
  if (r.thickness !== undefined) {
    if (!edgeLengthOk(r.thickness, 'positive')) return null;
    out.thickness = r.thickness;
  }
  if (r.radius !== undefined) {
    if (!edgeLengthOk(r.radius, 'zero')) return null;
    out.radius = r.radius;
  }
  if (r.sectionSvg !== undefined) {
    if (typeof r.sectionSvg !== 'string' || r.sectionSvg.length === 0) return null;
    out.sectionSvg = r.sectionSvg;
  }
  if (mode === 'add' && (out.name === undefined || out.thickness === undefined || out.radius === undefined)) return null;
  if (mode === 'change' && Object.keys(out).length === 0) return null;
  return out;
}
