// EZD-3152 (AC-EZD-3152-4 "the review screen's code is not in the editor's first-load chunk"; CLAUDE.md rule 11): the
// layout review (LayoutReview.tsx) is loaded only on demand. The source side of it: walking the static imports (type
// imports load nothing; import() is a separate chunk) from the editor's Plan page and its layout never reaches the
// layout review, and the Import review page reaches it only through ImportReview.tsx's import().
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.join(__dirname, '..', '..');
const LAYOUT_REVIEW = path.join(SRC, 'editor', 'import-review', 'LayoutReview.tsx');
const LAYOUT_CSS = path.join(SRC, 'editor', 'import-review', 'LayoutReview.module.css');

const STATIC = /^\s*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2));
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

/** Every source file a static import chain reaches from the entries. */
function staticGraph(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const f = queue.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (!/\.(ts|tsx)$/.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(STATIC)) {
      const r = resolve(f, m[1]!);
      if (r) queue.push(r);
    }
  }
  return seen;
}

const page = (...p: string[]) => path.join(SRC, 'app', '(editor)', ...p);

describe('EZD-3152 the layout review stays out of first loads', () => {
  it('AC-EZD-3152-4: the editor Plan page and its layout never import the layout review', () => {
    const reached = staticGraph([page('layout.tsx'), page('projects', '[id]', 'page.tsx')]);
    expect(reached.size).toBeGreaterThan(10);
    expect(reached.has(LAYOUT_REVIEW)).toBe(false);
    expect(reached.has(LAYOUT_CSS)).toBe(false);
  });

  it('AC-EZD-3152-4: the Import review page reaches it only through import()', () => {
    const reviewPage = page('projects', '[id]', 'import', '[jobId]', 'page.tsx');
    const reached = staticGraph([page('layout.tsx'), reviewPage]);
    expect(reached.has(path.join(SRC, 'editor', 'import-review', 'ImportReview.tsx'))).toBe(true);
    expect(reached.has(LAYOUT_REVIEW)).toBe(false);
    const importReview = fs.readFileSync(path.join(SRC, 'editor', 'import-review', 'ImportReview.tsx'), 'utf8');
    const dynamic = [...importReview.matchAll(DYNAMIC)].map((m) => m[1]);
    expect(dynamic).toContain('./LayoutReview');
  });
});
