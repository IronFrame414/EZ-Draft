// EZD-2074: MONEY_ROUTE_CASES, built from every case file in this folder (one file per route, each exporting CASES),
// so a route ticket adds a file and edits no shared list. The folder is read when the tests load, not through Vite's
// import.meta.glob: Vitest keeps transformed modules on disk between runs (fsModuleCache) and a glob's file list would
// stay as it was when first transformed. The cases run in `order`, then by case file path, then in file order.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MoneyCaseEntry, MoneyRouteCase } from '../route-cases';

export type MoneyCaseFile = { path: string; cases: readonly MoneyCaseEntry[] };

const HERE = path.dirname(fileURLToPath(import.meta.url));

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every case file below `dir` as a path from it (`./api/health.ts`), sorted; not index.ts and not tests. */
export function caseFilePaths(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.ts') || e.name.endsWith('.test.ts')) continue;
    const rel = path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/');
    if (rel !== 'index.ts') out.push(`./${rel}`);
  }
  return out.sort(byText);
}

async function loadCaseFiles(): Promise<MoneyCaseFile[]> {
  const files: MoneyCaseFile[] = [];
  for (const p of caseFilePaths(HERE)) {
    const mod = (await import(/* @vite-ignore */ path.join(HERE, p))) as { CASES?: unknown };
    if (!Array.isArray(mod.CASES)) throw new Error(`money case file ${p} exports no CASES list`);
    files.push({ path: p, cases: mod.CASES as readonly MoneyCaseEntry[] });
  }
  return files;
}

/** Every case file below cases/, by path, with its cases. */
export const MONEY_CASE_FILES: readonly MoneyCaseFile[] = await loadCaseFiles();

/** The cases of `files` in run order: `order`, then case file path, then their place in the file. */
export function orderCases(files: readonly MoneyCaseFile[]): MoneyRouteCase[] {
  const all = files.flatMap((f) => f.cases.map((c, i) => ({ c, path: f.path, i })));
  all.sort((a, b) => a.c.order - b.c.order || byText(a.path, b.path) || a.i - b.i);
  return all.map(({ c }) => c);
}

export const MONEY_ROUTE_CASES: readonly MoneyRouteCase[] = orderCases(MONEY_CASE_FILES);
