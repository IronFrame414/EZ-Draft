// EZD-3090a (spec "Out of scope": the reflected ceiling plan; audit decision 2 "Sheet set: no reflected ceiling plan";
// AC-EZD-3090a-1, -2). Expected values come from the ticket: no sheet set lists a reflected ceiling plan sheet, even
// with the Reflected ceiling plan box still stored ticked and a second floor (no A-6, no A-6.1, no "RCP" title); a set
// saved with viewports and notes on A-6, A-6.1 and the old A6.0 opens without them and keeps every other sheet's
// viewports, in order, and notes, on the server (loadProjectSheetSets reads withoutRcpSheet) and on the Sheets screen
// (viewport-edit reads it); the RCP sheet module, its checks, its kinds and its schedule table are deleted and no
// source file imports them. The PDF side is server/jobs/pdf-export/set-pages-no-rcp.test.ts.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type SheetSetData } from '@ezdraft/geometry';
import { readSetData, setAnnotations } from '../../lazy/sheets-screen/viewport-edit';
import { defaultSheetSet, sheetsForSet, withFloorSheets, type SheetFloor, type SheetSetSummary } from './sheet-set';
import { isRemovedRcpSheet, withoutRcpSheet } from './rcp-sheet-removed';
import { setViewports } from './viewport';

const two: SheetFloor[] = [
  { id: 'f1', name: 'Floor 1' },
  { id: 'f2', name: 'Floor 2' },
];
const numbers = (s: readonly { number: string }[]) => s.map((x) => x.number);

describe('EZD-3090a AC-EZD-3090a-1 no sheet set lists a reflected ceiling plan sheet', () => {
  it('the box ticked, two floors: no A-6, no A-6.1 and no RCP title in either set', () => {
    for (const kind of ['permit', 'client'] as const) {
      const sheets = withFloorSheets(sheetsForSet(kind, ['rcp', 'electrical']), two);
      expect(numbers(sheets).filter((n) => n.startsWith('A-6'))).toEqual([]);
      expect(sheets.map((s) => s.title)).not.toContain('RCP');
    }
    expect(numbers(defaultSheetSet(['rcp']))).toEqual(numbers(defaultSheetSet([])));
  });
});

describe('EZD-3090a AC-EZD-3090a-1 a saved set that holds the RCP sheet', () => {
  const SET = '11111111-1111-4111-8111-111111111111';
  const vp = (n: string, sheet: string) => ({
    id: `aaaaaaaa-0000-4000-8000-00000000000${n}`,
    sheet,
    kind: 'plan' as const,
    level: null,
    view: 'proposed' as const,
    scale: '1/4' as const,
  });
  const note = (n: string, sheet: string, text: string) => ({
    id: `bbbbbbbb-0000-4000-8000-00000000000${n}`,
    sheet,
    kind: 'text' as const,
    at: { x: 2, y: 3 },
    text,
  });
  // A callout on A-2 that points to the old RCP sheet: A-2's own note (vault/build/assumptions/EZD-3090a.md).
  const callout = {
    id: 'bbbbbbbb-0000-4000-8000-000000000009',
    sheet: 'A-2',
    kind: 'callout' as const,
    at: { x: 4, y: 4 },
    callout: 'detail' as const,
    label: '1',
    target: 'A-6',
  };
  const saved = (): SheetSetData => ({
    kind: 'permit',
    sheetIds: [],
    size: '24x36',
    keyPlacement: 'every_sheet',
    submittalProfileId: null,
    lastIssuedVersionId: null,
    viewports: [vp('1', 'A-2'), vp('2', 'A-6'), vp('3', 'E-1'), vp('4', 'A6.0'), vp('5', 'A-6.1'), vp('6', 'D-1')],
    viewportSheets: ['A-2', 'A-6', 'E-1', 'A-6.1'],
    annotations: [
      note('1', 'A-2', 'Verify'),
      note('2', 'A-6', 'Ceiling'),
      note('3', 'E-1', 'GFCI'),
      note('4', 'A6.1', 'Ceiling 2'),
      callout,
    ],
  });
  const KEPT_VIEWPORTS = [
    [vp('1', 'A-2').id, 'A-2'],
    [vp('3', 'E-1').id, 'E-1'],
    [vp('6', 'D-1').id, 'D-1'],
  ];
  const KEPT_NOTES = [
    'bbbbbbbb-0000-4000-8000-000000000001',
    'bbbbbbbb-0000-4000-8000-000000000003',
    'bbbbbbbb-0000-4000-8000-000000000009',
  ];

  it('names A-6 and its floor copies as the removed sheet, and nothing else', () => {
    for (const n of ['A-6', 'A-6.1', 'A-6.12']) expect(isRemovedRcpSheet(n), n).toBe(true);
    for (const n of ['A-0', 'A-5', 'A-5.1', 'A-4.6', 'A-60', 'E-6', 'D-1', undefined])
      expect(isRemovedRcpSheet(n), n).toBe(false);
  });

  it("opens without the RCP sheet's viewports, marks and notes, and keeps every other sheet's, in order", () => {
    // As the server reads it: the stored object is parsed (old A6.0 reads as A-6), then the RCP sheet is dropped.
    const parsed = parseStoredObject({ id: SET, type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data: saved() });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.object.type !== 'sheet_set') return;
    const opened = withoutRcpSheet(parsed.object.data);
    expect(opened.viewports?.map((v) => [v.id, v.sheet])).toEqual(KEPT_VIEWPORTS);
    expect(opened.viewportSheets).toEqual(['A-2', 'E-1']);
    expect(opened.annotations?.map((a) => a.id)).toEqual(KEPT_NOTES);
    // The kept set still draws A-2's saved viewport where it was.
    const sheets = numbers(withFloorSheets(sheetsForSet('permit', ['rcp']), two));
    expect(setViewports(opened, sheets, two).filter((v) => v.sheet === 'A-2').map((v) => v.id)).toEqual([
      vp('1', 'A-2').id,
    ]);
  });

  it('the Sheets screen reads the saved set the same way, so an edit saves it without the RCP sheet', () => {
    const objects = new Map([[SET, { type: 'sheet_set', schemaVersion: CURRENT_SCHEMA_VERSION, data: saved() }]]);
    const summary: SheetSetSummary = {
      id: SET,
      kind: 'permit',
      size: '24x36',
      keyPlacement: 'every_sheet',
      lastIssuedVersionId: null,
      sheets: sheetsForSet('permit', ['rcp']),
    };
    const data = readSetData(objects, summary);
    expect(data.viewports?.map((v) => [v.id, v.sheet])).toEqual(KEPT_VIEWPORTS);
    expect(data.viewportSheets).toEqual(['A-2', 'E-1']);
    expect(setAnnotations(objects, summary).map((a) => a.id)).toEqual(KEPT_NOTES);
  });

  it('a set with nothing on the RCP sheet is the same object; none stored stays none', () => {
    const d = { viewports: [vp('1', 'A-2')], viewportSheets: ['A-2'], annotations: [note('1', 'A-2', 'Verify')] };
    expect(withoutRcpSheet(d)).toBe(d);
    const none = { viewports: null, viewportSheets: null };
    expect(withoutRcpSheet(none)).toEqual(none);
  });
});

describe('EZD-3090a AC-EZD-3090a-2 no source file imports the removed RCP sheet code', () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  // Built here so this file does not name the modules itself. The Ceiling editor's own code (editor/ceiling/rcp*.ts,
  // lazy/rcp) stays and is not one of them.
  const removed = [
    ['lazy', 'rcp-sheet'],
    ['lib', 'sheets', 'rcp-checks'],
    ['lib', 'sheets', 'rcp-kinds'],
    ['lib', 'sheets', 'fixture-schedule-table'],
    ['lib', 'sheets', 'fixture-schedule-rows'],
  ].map((p) => p.join('/'));

  function* files(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) yield* files(p);
      else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) yield p;
    }
  }

  it('the modules are gone, with the tests of the sheet', () => {
    expect(existsSync(join(src, 'lazy', 'rcp-sheet'))).toBe(false);
    for (const f of ['rcp-checks.ts', 'rcp-kinds.ts', 'fixture-schedule-table.ts', 'fixture-schedule-rows.ts', 'rcp-sheet.test.ts'])
      expect(existsSync(join(src, 'lib', 'sheets', f)), f).toBe(false);
    expect(existsSync(join(src, 'lazy', 'sheets-screen', 'sheet-render-rcp-checks.test.tsx'))).toBe(false);
    expect(existsSync(join(src, 'server', 'jobs', 'pdf-export', 'set-pages-rcp-defaults.test.ts'))).toBe(false);
    expect(existsSync(join(src, 'server', 'jobs', 'handlers', 'pdf-export-rcp.db.test.ts'))).toBe(false);
  });

  it('no import or import() names them', () => {
    const spec = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
    const found: string[] = [];
    for (const f of files(src))
      for (const m of readFileSync(f, 'utf8').matchAll(spec)) {
        const target = m[1]!.replace(/\/index$/, '').replace(/\.(ts|tsx)$/, '');
        if (removed.some((r) => target.endsWith(r))) found.push(`${f}: ${m[1]}`);
      }
    expect(found).toEqual([]);
  });
});
