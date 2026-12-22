// EZD-3093 (AC-EZD-3093-5 "No first-load chunk of any route contains three-edge-projection or clipper2-js, and no
// download budget is raised"; ticket: "The library must be imported only from a lazy module or worker, never a first
// load. No app feature is added here"; CLAUDE.md rule 11). The source side of AC-5: the library and its clipper are
// imported only in this folder, only the hidden-line worker's job loads the folder (EZD-3094, AC-EZD-3094-4), the bundle contents check counts both as heavy (so the
// gate fails a first-load chunk holding either), and the build points the library at three's source modules.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HEAVY_PACKAGES, LAZY_PLACES } from '../../../../eslint-rules/boundaries.mjs';

const SRC = path.join(__dirname, '..', '..');
const HERE = path.join(SRC, 'lazy', 'edge-projection');
const LIBS = ['three-edge-projection', 'clipper2-js'];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (
      /\.(ts|tsx|mjs|js)$/.test(e.name) &&
      !/\.test\.(ts|tsx)$/.test(e.name) &&
      !/\.d\.ts$/.test(e.name)
    )
      out.push(p);
  }
  return out;
}

// A static import or export of a module (type-only imports are erased and load nothing), and an import().
const STATIC = /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

const isLib = (spec: string) => LIBS.some((l) => spec === l || spec.startsWith(`${l}/`));
const isHere = (from: string, spec: string) =>
  (spec.startsWith('.') && path.resolve(path.dirname(from), spec).startsWith(HERE)) ||
  spec === '@/lazy/edge-projection' ||
  spec.startsWith('@/lazy/edge-projection/');

describe('EZD-3093 the edge projection library stays out of first loads', () => {
  const outside = sources(SRC).filter((f) => !f.startsWith(HERE));

  it('AC-EZD-3093-5 no file outside lazy/edge-projection imports three-edge-projection or clipper2-js', () => {
    const found: string[] = [];
    for (const f of outside) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of [...text.matchAll(STATIC), ...text.matchAll(DYNAMIC)]) {
        if (isLib(m[1]!)) found.push(`${path.relative(SRC, f)}: ${m[1]}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('AC-EZD-3094-4 only the hidden-line worker’s job loads the edge projection module, and only its worker loads the job', () => {
    // EZD-3094 replaces EZD-3093's "nothing loads the edge projection module yet": the hidden-line job is its one
    // reader, and the job is read only by its worker, so the function and the library load in the worker's chunk.
    const JOB = path.join(SRC, 'workers', 'hidden-line-job.ts');
    const WORKER = path.join(SRC, 'workers', 'hidden-line.worker.ts');
    const isJob = (from: string, spec: string) =>
      spec.startsWith('.') && path.resolve(path.dirname(from), spec).replace(/\.ts$/, '') === JOB.replace(/\.ts$/, '');
    const readers: string[] = [];
    const jobReaders: string[] = [];
    for (const f of outside) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of [...text.matchAll(STATIC), ...text.matchAll(DYNAMIC)]) {
        if (isHere(f, m[1]!)) readers.push(path.relative(SRC, f));
        if (isJob(f, m[1]!)) jobReaders.push(path.relative(SRC, f));
      }
    }
    expect([...new Set(readers)]).toEqual([path.relative(SRC, JOB)]);
    // EZD-3096: the PDF job runs the same function on the server, loaded by import() so only a 3D drawing loads it.
    const PDF_JOB = path.join(SRC, 'server', 'jobs', 'pdf-export', 'sheet-3d-lines.ts');
    expect([...new Set(jobReaders)].sort()).toEqual([path.relative(SRC, PDF_JOB), path.relative(SRC, WORKER)].sort());
    const pdfJob = fs.readFileSync(PDF_JOB, 'utf8');
    expect([...pdfJob.matchAll(STATIC)].filter((m) => isJob(PDF_JOB, m[1]!))).toEqual([]);
    // The worker is a module worker serving the job, the takeoff worker's pattern.
    expect(fs.readFileSync(WORKER, 'utf8')).toMatch(/serveJobs\(self as unknown as JobScope, \{ \[HIDDEN_LINE_JOB\]/);
  });

  it('AC-EZD-3093-5 both libraries are heavy, allowed only in lazy modules and workers', () => {
    // HEAVY_PACKAGES feeds the import lint and the bundle contents check (scripts/perf/js-contents.mjs), whose
    // heavy category fails any first-load chunk holding the package.
    for (const lib of LIBS) {
      const entry = HEAVY_PACKAGES.find((p) => p.match.includes(lib));
      expect(entry?.category, lib).toBe('heavy');
      expect(entry?.allowed, lib).toEqual([...LAZY_PLACES]);
    }
  });

  it('the module and the library use three’s source modules, never the build the editor entry shares', () => {
    // docs/architecture.md "Path tracer's own three": a bare `three` import would put the classes only the library
    // names into the editor's first download (11 Budgets, 500 KB).
    for (const f of sources(HERE)) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(STATIC)) {
        expect(m[1], path.relative(SRC, f)).not.toBe('three');
        // The library builds its own BVH; three-mesh-bvh stays the path tracer's import (pathtracer/lazy-import).
        expect(m[1]!.startsWith('three-mesh-bvh'), path.relative(SRC, f)).toBe(false);
      }
    }
    const config = fs.readFileSync(path.join(SRC, '..', 'next.config.ts'), 'utf8');
    expect(config).toMatch(
      /'\*\*\/node_modules\/three-edge-projection\/src\/\*\*\/\*\.js': \{\s*loaders: \[path\.join\(__dirname, 'tools', 'pathtracer-three-loader\.cjs'\)\],/,
    );
  });

  it('AC-EZD-3093-1 package.json pins three-edge-projection to the v0.0.12 tag’s commit on GitHub', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(SRC, '..', 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    // The v0.0.12 tag of gkjohnson/three-edge-projection points at commit 6389f52b04d2104953d96aa104b82b1508c20dd5
    // (audit decision on spec Q4: installed from the tag, pinned to a commit).
    expect(pkg.dependencies['three-edge-projection']).toBe(
      'github:gkjohnson/three-edge-projection#6389f52b04d2104953d96aa104b82b1508c20dd5',
    );
    // three-edge-projection needs three-mesh-bvh 0.10 or later and clipper2-js ^0.9.0 (its peers).
    const [major, minor] = pkg.dependencies['three-mesh-bvh']!.split('.').map(Number);
    expect(major === 0 && minor! >= 10).toBe(true);
    expect(pkg.dependencies['clipper2-js']).toMatch(/^0\.9\.\d+$/);
  });
});
