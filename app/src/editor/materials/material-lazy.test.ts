// EZD-3125 AC-EZD-3125-4 ("The editor entry's download budget is unchanged and the picker code is absent from the
// editor's first-load chunk"; ticket "The picker reads the project's rows once per open, in the inspector's lazy chunk
// (app/src/lazy/inspector-panel), not in the editor's first load"; CLAUDE.md rule 11). The source side: the editor
// route's budget row is still 11 Budgets' 500 KB; the Material section is imported only by InspectorPanel.tsx, which
// only the lazy inspector module exports, and the editor loads that module only through import(); the section's code
// imports no full zod. The gate's bundle check measures the built editor route against the same row.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUDGETS, KB_BYTES } from '../../../../scripts/perf/budgets.mjs';

const SRC = path.join(__dirname, '..', '..');
const rel = (f: string) => path.relative(SRC, f).split(path.sep).join('/');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name))
      out.push(p);
  }
  return out;
}

// A static import or export (type-only ones load nothing), and an import().
const STATIC = /^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

const resolveSpec = (from: string, spec: string): string | null => {
  if (spec.startsWith('@/')) return path.join(SRC, spec.slice(2));
  if (!spec.startsWith('.')) return null;
  return path.resolve(path.dirname(from), spec);
};
const same = (resolved: string | null, target: string) =>
  resolved !== null && resolved.replace(/\.(ts|tsx)$/, '').replace(/\/index$/, '') === target;

function importers(target: string, kind: 'static' | 'dynamic'): string[] {
  const want = path.join(SRC, target);
  const out: string[] = [];
  for (const f of sources(SRC)) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(kind === 'static' ? STATIC : DYNAMIC))
      if (same(resolveSpec(f, m[1]!), want)) out.push(rel(f));
  }
  return [...new Set(out)].sort();
}

describe('EZD-3125 AC-EZD-3125-4 the picker stays in the inspector lazy chunk', () => {
  it('the editor route’s download budget is unchanged: 500 KB (11 Budgets "editor before its lazy parts")', () => {
    expect(BUDGETS['download.editor']).toMatchObject({ kind: 'gate', unit: 'bytes', value: 500 * KB_BYTES });
    expect(KB_BYTES).toBe(1000);
  });

  it('the Material section and its picker are imported only along the lazy inspector path', () => {
    expect(importers('editor/inspector/MaterialSection', 'static')).toEqual(['editor/inspector/InspectorPanel.tsx']);
    expect(importers('lib/selections/selection-picker', 'static')).toEqual(['editor/inspector/MaterialSection.tsx']);
    expect(importers('editor/materials/object-slots', 'static')).toEqual(['editor/inspector/MaterialSection.tsx']);
    expect(importers('editor/inspector/InspectorPanel', 'static')).toEqual(['lazy/inspector-panel/index.ts']);
    // Nothing imports the lazy module statically; the editor loads it through import() (editor-lazy-parts.tsx).
    expect(importers('lazy/inspector-panel', 'static')).toEqual([]);
    expect(importers('lazy/inspector-panel', 'dynamic')).toEqual(['editor/editor-lazy-parts.tsx']);
  });

  it('the section’s own code imports no full zod', () => {
    for (const f of [
      'editor/inspector/MaterialSection.tsx',
      'editor/materials/object-slots.ts',
      'lib/selections/selection-picker.ts',
      'lib/selections/kinds.ts',
      'components/selections/company-catalog.ts',
    ]) {
      const text = fs.readFileSync(path.join(SRC, f), 'utf8');
      const specs = [...text.matchAll(STATIC)].map((m) => m[1]);
      expect(specs.filter((s) => s === 'zod' || s?.startsWith('zod/')), f).toEqual([]);
      expect(specs, f).not.toContain('../../lib/selections/material-selection');
    }
  });

  // EZD-3128: the tile or plank form rides in the same lazy chunk; the texture painter is loaded only by import().
  it('EZD-3128 the tile form is imported only by the section, the painter by nothing static, and neither takes zod or three', () => {
    expect(importers('editor/inspector/TilePlankForm', 'static')).toEqual(['editor/inspector/MaterialSection.tsx']);
    expect(importers('editor/materials/tile-texture', 'static')).toEqual([]);
    for (const f of ['editor/inspector/TilePlankForm.tsx', 'editor/inspector/tile-plank-form.ts', 'editor/materials/tile-texture.ts']) {
      const text = fs.readFileSync(path.join(SRC, f), 'utf8');
      const specs = [...text.matchAll(STATIC)].map((m) => m[1]);
      expect(specs.filter((s) => s === 'zod' || s?.startsWith('zod/') || s === 'three' || s?.startsWith('three/')), f).toEqual([]);
      expect(specs, f).not.toContain('../../lib/selections/material-selection');
    }
  });

  // EZD-3129: the stone or slab form rides in the same lazy chunk.
  it('EZD-3129 the slab form is imported only by the section and takes neither zod nor three', () => {
    expect(importers('editor/inspector/StoneSlabForm', 'static')).toEqual(['editor/inspector/MaterialSection.tsx']);
    for (const f of ['editor/inspector/StoneSlabForm.tsx', 'editor/inspector/stone-slab-form.ts']) {
      const text = fs.readFileSync(path.join(SRC, f), 'utf8');
      const specs = [...text.matchAll(STATIC)].map((m) => m[1]);
      expect(specs.filter((s) => s === 'zod' || s?.startsWith('zod/') || s === 'three' || s?.startsWith('three/')), f).toEqual([]);
      expect(specs, f).not.toContain('../../lib/selections/material-selection');
    }
  });
});
