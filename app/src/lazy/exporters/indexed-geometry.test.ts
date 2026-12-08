// EZD-1014 (vault/build/assumptions/EZD-1014.md Settled "Draco": the GLB is Draco-compressed, and Draco skips
// unindexed primitives): each distinct vertex (position and normal) is stored once and an index names the corners.
// Worked by hand: a cube has 6 flat faces of 2 triangles, so 12 triangles and 36 corners; each of its 8 corner points
// is met by 3 faces with 3 different normals, so 8 x 3 = 24 distinct vertices. One flat square is 2 triangles,
// 6 corners, 4 distinct vertices.
import { BoxGeometry, BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { indexedGeometry } from './model-export';

const triangles = (g: BufferGeometry): string[] => {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const index = g.index;
  const count = index !== null ? index.count : pos.count;
  const out: string[] = [];
  for (let c = 0; c < count; c += 1) {
    const i = index !== null ? index.getX(c) : c;
    out.push([pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i)].join(' '));
  }
  return out;
};

describe('EZD-1014 indexedGeometry', () => {
  it('stores the 24 distinct vertices of an unindexed cube once and keeps its 36 corners in order', () => {
    const flat = new BoxGeometry(2, 3, 4).toNonIndexed();
    expect(flat.index).toBeNull();
    expect(flat.getAttribute('position').count).toBe(36);
    const out = indexedGeometry(flat);
    expect(out.getAttribute('position').count).toBe(24);
    expect(out.getAttribute('normal').count).toBe(24);
    expect(out.index?.count).toBe(36);
    expect(triangles(out)).toEqual(triangles(flat));
  });

  it('joins the shared corners of one flat square, read through an index when there is one', () => {
    const g = new BufferGeometry();
    // Four corners of a unit square in the XY plane, written six times over (two triangles), all facing +Z.
    const p = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0];
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    const out = indexedGeometry(g);
    expect(out.getAttribute('position').count).toBe(4);
    expect(Array.from(out.index!.array)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('keeps two vertices at one point apart when their normals differ', () => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 0]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 0]), 3));
    expect(indexedGeometry(g).getAttribute('position').count).toBe(3);
  });
});
