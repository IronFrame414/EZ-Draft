// EZD-3091 (spec "Out of scope": "Reflected ceiling plan and mechanical sheets"; audit decision 2 "Nothing outside the
// RCP sheet and view, the mechanical sheet and AI client renders is removed"; AC-EZD-3091-1, -2, -4). Expected values
// come from the ticket: a project with an air handler, a condenser, registers and a duct run gets no sheet in the M
// group and no equipment schedule, while its plumbing (P-1, P-2) and tile (A-5) sheets stay; a saved set that holds M
// sheets opens without them and keeps every other sheet's viewports and notes; no source file imports the removed
// mechanical sheet module.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type SheetSetData } from '@ezdraft/geometry';
import { sheetsForSet, withFloorSheets, type SheetFloor } from './sheet-set';
import { setViewports } from './viewport';
import { isMechanicalSheet, tradeFacts, withTradeSheets, withoutMechanicalSheets } from './trade-sheets';
import { airHandler, base, condenser, duct, floorTile, returnGrille, sink, supply, toilet } from './trade-fixtures';

const one: SheetFloor[] = [{ id: 'f1', name: 'Floor 1' }];
const numbers = (s: readonly { number: string }[]) => s.map((x) => x.number);

describe('EZD-3091 AC-EZD-3091-1 no mechanical sheet', () => {
  const mechanical = [airHandler(), condenser(), supply(), returnGrille(), duct()];

  it('equipment, registers and a duct run bring no M sheet and no equipment schedule', () => {
    const sheets = withTradeSheets(
      withFloorSheets(sheetsForSet('permit', []), one),
      'permit',
      tradeFacts([...base, ...mechanical]),
      one,
    );
    expect(numbers(sheets).filter((n) => n.startsWith('M'))).toEqual([]);
    expect(sheets.map((s) => s.title.toLowerCase())).not.toContain('equipment schedule');
    expect(sheets.map((s) => s.group)).not.toContain('mechanical');
  });

  it('the same project with a sink, a toilet and a floor tile layout keeps its plumbing and tile sheets', () => {
    const sheets = withTradeSheets(
      withFloorSheets(sheetsForSet('permit', []), one),
      'permit',
      tradeFacts([...base, ...mechanical, sink(), toilet(), floorTile()]),
      one,
    );
    const n = numbers(sheets);
    for (const s of ['P-1', 'P-2', 'A-5']) expect(n).toContain(s);
    expect(n.filter((x) => x.startsWith('M'))).toEqual([]);
  });
});

describe('EZD-3091 AC-EZD-3091-2 a saved set that holds M sheets', () => {
  const SET = '11111111-1111-4111-8111-111111111111';
  const vp = (n: string, sheet: string) => ({
    id: `aaaaaaaa-0000-4000-8000-00000000000${n}`,
    sheet,
    kind: 'plan' as const,
    level: null,
    view: 'proposed' as const,
    scale: '1/4' as const,
  });
  const saved = (): SheetSetData => ({
    kind: 'permit',
    sheetIds: [],
    size: '24x36',
    keyPlacement: 'every_sheet',
    submittalProfileId: null,
    lastIssuedVersionId: null,
    viewports: [vp('1', 'A-2'), vp('2', 'M-1'), vp('3', 'E-1'), vp('4', 'M1.0'), vp('5', 'M-2.1')],
    viewportSheets: ['A-2', 'M-1', 'E-1', 'M-2'],
    annotations: [
      { id: 'bbbbbbbb-0000-4000-8000-000000000001', sheet: 'A-2', kind: 'text', at: { x: 2, y: 3 }, text: 'Verify' },
      { id: 'bbbbbbbb-0000-4000-8000-000000000002', sheet: 'M-1', kind: 'text', at: { x: 2, y: 3 }, text: 'Duct' },
    ],
  });

  it('names M-1, M-2 and their floor copies as removed sheets, and nothing else', () => {
    for (const n of ['M-1', 'M-2', 'M-3', 'M-1.1']) expect(isMechanicalSheet(n), n).toBe(true);
    for (const n of ['A-2', 'E-1', 'P-1', 'K-1', 'X-1', 'M1.0', undefined]) expect(isMechanicalSheet(n), n).toBe(false);
  });

  it('opens without the M sheets and keeps every other sheet\'s viewports, in order, and notes', () => {
    // As the server reads it: the stored object is parsed (old M1.0 reads as M-1), then the M sheets are dropped.
    const parsed = parseStoredObject({ id: SET, type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data: saved() });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.object.type !== 'sheet_set') return;
    const opened = withoutMechanicalSheets(parsed.object.data);
    expect(opened.viewports?.map((v) => [v.id, v.sheet])).toEqual([
      [vp('1', 'A-2').id, 'A-2'],
      [vp('3', 'E-1').id, 'E-1'],
    ]);
    expect(opened.viewportSheets).toEqual(['A-2', 'E-1']);
    expect(opened.annotations?.filter((a) => a.sheet === 'A-2').map((a) => a.id)).toEqual([
      'bbbbbbbb-0000-4000-8000-000000000001',
    ]);
    // The set lists no M sheet, so none of its viewports draw.
    const sheets = numbers(withTradeSheets(sheetsForSet('permit', []), 'permit', tradeFacts([...base, duct()]), one));
    expect(sheets.some((n) => n.startsWith('M'))).toBe(false);
    expect(setViewports(opened, sheets, one).filter((v) => v.sheet === 'A-2').map((v) => v.id)).toEqual([
      vp('1', 'A-2').id,
    ]);
  });

  it('a set with no stored viewports stays as it was', () => {
    const d = { viewports: null, viewportSheets: null };
    expect(withoutMechanicalSheets(d)).toEqual(d);
  });
});

describe('EZD-3091 AC-EZD-3091-4 no source file imports the mechanical sheet module', () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  // Built here so this file does not name the module itself.
  const removed = ['lazy', 'mechanical-sheet'].join('/');

  function* files(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) yield* files(p);
      else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) yield p;
    }
  }

  it('the module is gone', () => {
    expect(existsSync(join(src, 'lazy', 'mechanical-sheet'))).toBe(false);
  });

  it('no import or import() names it', () => {
    const spec = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
    const found: string[] = [];
    for (const f of files(src))
      for (const m of readFileSync(f, 'utf8').matchAll(spec))
        if (m[1]!.replace(/\/index$/, '').endsWith(removed)) found.push(`${f}: ${m[1]}`);
    expect(found).toEqual([]);
  });
});
