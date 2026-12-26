// EZD-3133 (2.5D build spec "Selection types": product image "Image at true size on the surface"; tile or plank
// "Pattern built from the single image at true scale"; stone or slab "Image at true size; the user can place where it
// falls"; AC-EZD-3133-2, -3). Expected values are worked by hand from those rows and slab-placement.ts's frame (the
// image's lower-left corner at the placement, a vertical vein turning it a quarter turn counter-clockwise).
import { createWallData, wallSolid } from '@ezdraft/geometry';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { MaterialsFileZone } from '../../lib/selections/materials-file';
import {
  pictureMaterial,
  projectSelections,
  zoneSkinGeometry,
  type PictureMaterial,
} from './selection-materials';

const IMG = { name: 'img', width: 64, height: 64 };

// The texture coordinate a surface point (u, v) reads, through the texture's transform.
function st(m: ReturnType<typeof pictureMaterial>, u: number, v: number): [number, number] {
  const t = m!.map!;
  if (t.matrixAutoUpdate) t.updateMatrix();
  const p = new Vector3(u, v, 1).applyMatrix3(t.matrix);
  return [p.x, p.y];
}

describe('EZD-3133 a slab is laid once at its real size and placement', () => {
  const slab = (vein: 'horizontal' | 'vertical', x: number, y: number): PictureMaterial => ({
    type: 'slab',
    imagePath: 'company/slab.jpg',
    width: 126,
    height: 63,
    vein,
    placement: { x, y },
  });

  it('horizontal vein: a 126" x 63" slab at -10, -5 on a 100" x 25" counter', () => {
    const m = pictureMaterial(
      slab('horizontal', -10, -5),
      { image: IMG, width: 126, height: 63, rotation: 0 },
      {
        width: 100,
        height: 25,
      },
    );
    // The counter's corner is 10" in and 5" up the slab; its far corner 110" and 30".
    const [s0, t0] = st(m, 0, 0);
    expect(s0).toBeCloseTo(10 / 126, 12);
    expect(t0).toBeCloseTo(5 / 63, 12);
    const [s1, t1] = st(m, 1, 1);
    expect(s1).toBeCloseTo(110 / 126, 12);
    expect(t1).toBeCloseTo(30 / 63, 12);
  });

  it('vertical vein: turned a quarter turn, its width runs up the surface', () => {
    const m = pictureMaterial(
      slab('vertical', 0, 0),
      { image: IMG, width: 126, height: 63, rotation: 0 },
      {
        width: 50,
        height: 100,
      },
    );
    // The footprint is 63" along and 126" up; the image's lower-left corner is at the footprint's lower right, so the
    // surface's corner is the image's top-left (0, 1), and 50" along, 100" up is 100" along its width, 13" from its top.
    const [s0, t0] = st(m, 0, 0);
    expect(s0).toBeCloseTo(0, 12);
    expect(t0).toBeCloseTo(1, 12);
    const [s1, t1] = st(m, 1, 1);
    expect(s1).toBeCloseTo(100 / 126, 12);
    expect(t1).toBeCloseTo(13 / 63, 12);
  });
});

describe('EZD-3133 a tile unit keeps its real size and turn', () => {
  it('a diagonal unit 9" square on a 120" x 48" band is laid at true scale, turned 45 degrees, not sheared', () => {
    const tile: PictureMaterial = {
      type: 'tile',
      imagePath: 'company/t.jpg',
      width: 6,
      length: 6,
      pattern: 'diagonal',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
    };
    const m = pictureMaterial(
      tile,
      { image: IMG, width: 9, height: 9, rotation: 45 },
      { width: 120, height: 48 },
    )!;
    // Worked by hand: 9" from the corner along the 45 degree line is (9 cos 45, 9 sin 45) = (6.364", 6.364"), so
    // u = 6.364 / 120 and v = 6.364 / 48; it must be exactly one unit along the tile and none across it, whatever the
    // band's shape. 9" along the line at 135 degrees, (-6.364", 6.364"), is one unit across and none along.
    const d = 9 * Math.SQRT1_2;
    const [s0, t0] = st(m, 0, 0);
    expect(s0).toBeCloseTo(0, 12);
    expect(t0).toBeCloseTo(0, 12);
    const [s1, t1] = st(m, d / 120, d / 48);
    expect(s1).toBeCloseTo(1, 12);
    expect(t1).toBeCloseTo(0, 12);
    const [s2, t2] = st(m, -d / 120, d / 48);
    expect(s2).toBeCloseTo(0, 12);
    expect(t2).toBeCloseTo(1, 12);
    // The far corner (120", 48"): (120 cos 45 + 48 sin 45) / 9 units along, (-120 sin 45 + 48 cos 45) / 9 across.
    const [s3, t3] = st(m, 1, 1);
    expect(s3).toBeCloseTo((168 * Math.SQRT1_2) / 9, 12);
    expect(t3).toBeCloseTo((-72 * Math.SQRT1_2) / 9, 12);
  });

  it('an unturned unit on the same band still repeats 120 / 9 by 48 / 9', () => {
    const tile: PictureMaterial = {
      type: 'tile',
      imagePath: 'company/t.jpg',
      width: 9,
      length: 9,
      pattern: 'stack',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
    };
    const m = pictureMaterial(
      tile,
      { image: IMG, width: 9, height: 9, rotation: 0 },
      { width: 120, height: 48 },
    )!;
    expect(m.map!.repeat.x).toBeCloseTo(120 / 9, 12);
    expect(m.map!.repeat.y).toBeCloseTo(48 / 9, 12);
  });
});

describe('EZD-3133 a wall zone skin', () => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: 'f0000000-0000-4000-8000-000000000001',
    thicknessSide: 'right',
    status: 'new',
  });
  if (!made.ok) throw new Error('wall');
  const solid = wallSolid(
    { data: { ...made.data, attributes: { ...made.data.attributes, height: 96 } } },
    [],
  )!;
  const zone: MaterialsFileZone = {
    face: 'left',
    kind: 'band',
    start: 0,
    end: 120,
    bottom: 0,
    top: 96,
    pieces: [{ lo: 0, hi: 120, bottom: 0, top: 96 }],
  };
  const area = (g: NonNullable<ReturnType<typeof zoneSkinGeometry>>) => {
    const p = g.getAttribute('position').array as ArrayLike<number>;
    let sum = 0;
    for (let i = 0; i < p.length; i += 9) {
      const a = new Vector3(p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!, p[i + 5]! - p[i + 2]!);
      const b = new Vector3(p[i + 6]! - p[i]!, p[i + 7]! - p[i + 1]!, p[i + 8]! - p[i + 2]!);
      sum += a.cross(b).length() / 2;
    }
    return sum;
  };

  it('covers the zone less a 36" x 80" door: 120 x 96 - 36 x 80 = 8640 square inches', () => {
    const g = zoneSkinGeometry(solid, zone, [{ lo: 42, hi: 78, bottom: 0, top: 80 }], 0.05)!;
    expect(area(g)).toBeCloseTo(8640, 6);
  });

  it('stands its lift off the face, outside the wall', () => {
    const left = zoneSkinGeometry(solid, zone, [], 0.05)!;
    const right = zoneSkinGeometry(solid, { ...zone, face: 'right' }, [], 0.05)!;
    left.computeBoundingBox();
    right.computeBoundingBox();
    // The wall runs east along y 0; the two skins are the wall's thickness plus two lifts apart.
    const gap = Math.abs(left.boundingBox!.min.y - right.boundingBox!.min.y);
    // Positions are 32-bit floats.
    expect(gap).toBeCloseTo(solid.thickness + 0.1, 5);
  });

  it('a zone with no size draws nothing', () => {
    expect(zoneSkinGeometry(solid, { ...zone, end: 0, pieces: [] }, [], 0.05)).toBeNull();
  });
});

describe('EZD-3133 the project’s selections and pictures', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const P = '99999999-9999-4999-8999-999999999999';
  const S = '22222222-2222-4222-8222-222222222222';
  const image: PictureMaterial = {
    type: 'image',
    imagePath: 'company/a.jpg',
    width: 24,
    height: 24,
  };

  it('reads the rows and lays a picture at its real size', async () => {
    const urls: string[] = [];
    const loaded = { width: 100, height: 100 };
    const src = projectSelections(P, {
      fetchImpl: async (u) => {
        urls.push(u);
        return u.endsWith('/image')
          ? json({ url: 'https://storage.example.test/a.jpg' })
          : json({ selections: [] });
      },
      loadImage: async () => loaded,
      coarse: () => false,
    });
    expect(await src.read()).toEqual([]);
    expect(await src.texture(S, image)).toEqual({
      image: loaded,
      width: 24,
      height: 24,
      rotation: 0,
    });
    expect(urls).toEqual([
      `/api/projects/${P}/material-selections`,
      `/api/projects/${P}/material-selections/${S}/image`,
    ]);
  });

  it('a picture that fails to load, or has no link, answers null with no error', async () => {
    const broken = projectSelections(P, {
      fetchImpl: async () => json({ url: 'https://storage.example.test/a.jpg' }),
      loadImage: () => Promise.reject(new Error('selection_image')),
      coarse: () => false,
    });
    await expect(broken.texture(S, image)).resolves.toBeNull();
    const missing = projectSelections(P, {
      fetchImpl: async () => json({}, 404),
      coarse: () => false,
    });
    await expect(missing.texture(S, image)).resolves.toBeNull();
  });

  it('a tile picture is painted into its unit', async () => {
    const painted = { image: 'unit', width: 6.125, height: 3.125, rotation: 0 };
    const seen: unknown[] = [];
    const src = projectSelections(P, {
      fetchImpl: async () => json({ url: 'https://storage.example.test/t.jpg' }),
      loadImage: async () => IMG,
      coarse: () => false,
      paintTile: async (m, img) => (seen.push(m.pattern, img), painted),
    });
    const tile: PictureMaterial = {
      type: 'tile',
      imagePath: 'company/t.jpg',
      width: 3,
      length: 6,
      pattern: 'stack',
      groutWidth: 0.125,
      groutColor: '#FFFFFF',
    };
    expect(await src.texture(S, tile)).toBe(painted);
    expect(seen).toEqual(['stack', IMG]);
  });
});
