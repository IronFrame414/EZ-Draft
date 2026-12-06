// EZD-1004 (S07 Controls "Shaded / Lines / X-ray"; assumptions Settled "Lines draws edge lines only; X-ray draws every
// surface at 30% opacity with edges"): the edge lines of a mesh. The meshes here are triangle lists with no index, so
// an edge is found by its two end positions: it is drawn where only one triangle has it (an open rim) or where the
// two triangles that share it are not in one plane (a fold). The lines that only split a flat face into triangles
// are left out. Worked here, in the lazy 3D chunk, so the editor's first download gains no three class (11 Budgets).

// Two triangles whose normals are within this angle are one flat face.
export const EDGE_ANGLE_DEG = 1;
// Positions closer than this are one corner, in inches.
const SNAP = 1e-4;

// `positions` is x, y, z per corner, three corners per triangle. Answers x, y, z per end, two ends per edge line.
export function edgePositions(positions: ArrayLike<number>): number[] {
  const out: number[] = [];
  const flat = Math.cos((EDGE_ANGLE_DEG * Math.PI) / 180);
  const key = (i: number) =>
    `${Math.round(positions[i]! / SNAP)},${Math.round(positions[i + 1]! / SNAP)},${Math.round(positions[i + 2]! / SNAP)}`;
  // An edge waiting for its second triangle: its ends (offsets into positions) and the first triangle's normal.
  const open = new Map<string, { a: number; b: number; n: [number, number, number] }>();
  const addLine = (a: number, b: number) => {
    out.push(positions[a]!, positions[a + 1]!, positions[a + 2]!);
    out.push(positions[b]!, positions[b + 1]!, positions[b + 2]!);
  };
  for (let t = 0; t + 8 < positions.length; t += 9) {
    const e1 = [0, 1, 2].map((k) => positions[t + 3 + k]! - positions[t + k]!);
    const e2 = [0, 1, 2].map((k) => positions[t + 6 + k]! - positions[t + k]!);
    const n: [number, number, number] = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    const length = Math.hypot(n[0], n[1], n[2]);
    // A triangle with no area has no face.
    if (length === 0) continue;
    n[0] /= length;
    n[1] /= length;
    n[2] /= length;
    const keys = [key(t), key(t + 3), key(t + 6)];
    for (let k = 0; k < 3; k++) {
      const a = t + k * 3;
      const b = t + ((k + 1) % 3) * 3;
      const ka = keys[k]!;
      const kb = keys[(k + 1) % 3]!;
      if (ka === kb) continue;
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const first = open.get(id);
      if (first === undefined) {
        open.set(id, { a, b, n });
        continue;
      }
      open.delete(id);
      // The two faces may wind either way (both sides are drawn), so a flat pair is a dot product near 1 or -1.
      const dot = first.n[0] * n[0] + first.n[1] * n[1] + first.n[2] * n[2];
      if (Math.abs(dot) < flat) addLine(a, b);
    }
  }
  for (const e of open.values()) addLine(e.a, e.b);
  return out;
}
