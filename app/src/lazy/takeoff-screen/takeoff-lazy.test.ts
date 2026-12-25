// EZD-3113 (AC-EZD-3113-5 "The takeoff module is in no first-load chunk and the editor route's download budget is
// unchanged"; ticket: "The takeoff code and worker still load only after the editor's first load, so no budget is
// raised"; CLAUDE.md rule 11). The source side of it, as layout-review-lazy.test.ts walks it: the static imports (type
// imports load nothing; import() is its own chunk) from the editor's Plan page and its layout reach the Takeoff feature
// but never the takeoff screen's folder, the takeoff job or worker, or the geometry takeoff; the feature reaches the
// live takeoff and the screen only through import(). The real page's download is measured by the gate's perf check
// against the unchanged download.editor row.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUDGETS, KB_BYTES } from '../../../../scripts/perf/budgets.mjs';

const SRC = path.join(__dirname, '..', '..');
const SCREEN = path.join(SRC, 'lazy', 'takeoff-screen');
const FEATURE = path.join(SRC, 'editor', 'features', 'takeoff.tsx');
const JOB = path.join(SRC, 'workers', 'takeoff-job.ts');
const WORKER = path.join(SRC, 'workers', 'takeoff.worker.ts');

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

/** Every source file a static import chain reaches from the entries, with the bare packages each imports. */
function staticGraph(entries: string[]): { files: Set<string>; packages: Map<string, string[]> } {
  const files = new Set<string>();
  const packages = new Map<string, string[]>();
  const queue = [...entries];
  while (queue.length > 0) {
    const f = queue.pop()!;
    if (files.has(f)) continue;
    files.add(f);
    if (!/\.(ts|tsx)$/.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(STATIC)) {
      const r = resolve(f, m[1]!);
      if (r) queue.push(r);
      else if (!m[1]!.startsWith('.')) packages.set(m[1]!, [...(packages.get(m[1]!) ?? []), path.relative(SRC, f)]);
    }
  }
  return { files, packages };
}

const page = (...p: string[]) => path.join(SRC, 'app', '(editor)', ...p);

describe('EZD-3113 the takeoff stays out of the editor’s first load', () => {
  const { files, packages } = staticGraph([page('layout.tsx'), page('projects', '[id]', 'page.tsx')]);

  it('AC-EZD-3113-5: the editor page reaches the Takeoff feature but no takeoff screen, job, worker or geometry takeoff', () => {
    expect(files.has(FEATURE)).toBe(true);
    expect([...files].filter((f) => f.startsWith(SCREEN + path.sep)).map((f) => path.relative(SRC, f))).toEqual([]);
    expect(files.has(JOB)).toBe(false);
    expect(files.has(WORKER)).toBe(false);
    expect(packages.get('@ezdraft/geometry/takeoff')).toBeUndefined();
  });

  it('AC-EZD-3113-5: the feature loads the live takeoff and the screen only through import()', () => {
    const text = fs.readFileSync(FEATURE, 'utf8');
    const dynamic = [...text.matchAll(DYNAMIC)].map((m) => m[1]);
    expect(dynamic).toContain('../../lazy/takeoff-screen/live-takeoff');
    expect(dynamic).toContain('../../lazy/takeoff-screen/load');
    // The live takeoff loads the job through import() too, so the job (and the geometry takeoff) is its own chunk.
    const live = fs.readFileSync(path.join(SCREEN, 'live-takeoff.ts'), 'utf8');
    expect([...live.matchAll(STATIC)].map((m) => m[1])).not.toContain('../../workers/takeoff-job');
    expect([...live.matchAll(DYNAMIC)].map((m) => m[1])).toContain('../../workers/takeoff-job');
  });

  it('AC-EZD-3113-5: the editor route’s download budget is unchanged (500 KB, 11 Budgets)', () => {
    expect(BUDGETS['download.editor']!.value).toBe(500 * KB_BYTES);
  });
});
