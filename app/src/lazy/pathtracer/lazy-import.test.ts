// EZD-1105 (AC-EZD-1105-3 "the path tracer code is absent from every bundle until the link is pressed"; vault/build/
// assumptions/EZD-1105.md Settled "Loading": "Its own lazy module, app/src/lazy/pathtracer/, imported on first press";
// docs/architecture.md lazy folders `pathtracer/`). The source side of AC-3 (the browser test checks the scripts the
// page loads): outside this folder nothing imports the path tracer, its library or three-mesh-bvh statically, and the
// one way in is render-setup/device-render.ts's import(), which the press runs.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.join(__dirname, '..', '..');
const HERE = path.join(SRC, 'lazy', 'pathtracer');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

// A static import or export of a module (type-only imports are erased and load nothing).
const STATIC = /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

const isTracer = (from: string, spec: string) =>
  spec === 'three-gpu-pathtracer' ||
  spec.startsWith('three-gpu-pathtracer/') ||
  spec === 'three-mesh-bvh' ||
  spec.startsWith('three-mesh-bvh/') ||
  (spec.startsWith('.') && path.resolve(path.dirname(from), spec).startsWith(HERE));

describe('EZD-1105 the path tracer is loaded only on the press', () => {
  const files = sources(SRC).filter((f) => !f.startsWith(HERE));

  it('AC-EZD-1105-3 no file outside lazy/pathtracer imports it, its library or three-mesh-bvh statically', () => {
    const found: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(STATIC)) {
        if (isTracer(f, m[1]!)) found.push(`${path.relative(SRC, f)}: ${m[1]}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('AC-EZD-1105-3 the one import() of it is Render on this device’s, behind the press', () => {
    const found: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(DYNAMIC)) {
        if (isTracer(f, m[1]!)) found.push(`${path.relative(SRC, f)}: ${m[1]}`);
      }
    }
    expect(found).toEqual(['lazy/render-setup/device-render.ts: ../pathtracer']);
    const owner = fs.readFileSync(
      path.join(SRC, 'lazy', 'render-setup', 'device-render.ts'),
      'utf8',
    );
    expect(owner).toMatch(
      /export const pathTracer = lazyModule\(\(\) => import\('\.\.\/pathtracer'\)\);/,
    );
  });

  it('the tracer and its libraries use three’s source modules, never the build the editor entry shares', () => {
    // docs/architecture.md "Path tracer's own three": a bare `three` import here would put the classes only the
    // tracer names into the editor's first download (11 Budgets, 500 KB).
    for (const f of sources(HERE)) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(STATIC)) {
        expect(m[1], path.relative(SRC, f)).not.toBe('three');
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loader = require('../../../tools/pathtracer-three-loader.cjs') as (s: string) => string;
    expect(
      loader(
        "import {\n\tLine3,\n\tClock\n} from 'three';\nimport { MeshBVH } from 'three-mesh-bvh';",
      ),
    ).toBe(
      "import {\n\tLine3,\n\tClock\n} from 'three/src/Three.js';\nimport { MeshBVH } from 'three-mesh-bvh';",
    );
    const config = fs.readFileSync(path.join(SRC, '..', 'next.config.ts'), 'utf8');
    expect(config).toContain("'**/node_modules/{three-gpu-pathtracer,three-mesh-bvh}/src/**/*.js'");
    expect(config).toContain("'pathtracer-three-loader.cjs'");
  });
});
