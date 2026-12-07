// EZD-1612 (S19 Decision 2; S15d Waste factors; Q-0697 03; vault/build/assumptions/EZD-1612.md "Project overrides",
// "How a pattern changes waste"): the data of the takeoff inspector's "Waste by material" and the project's copy of a
// waste factor reaching the takeoff. Expected numbers are worked by hand from 09i and the fixture
// (packages/geometry/src/takeoff/fixtures/kitchen-bath.md: the kitchen's net floor is 108 SF, laid straight).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { effectiveDefaults } from '../../lib/defaults/values';
import { PATTERN_KEYS, WASTE_KEYS, type ProjectSettings } from '../../lib/projects/project-settings';
import { runTakeoff, takeoffSettingsFrom } from '../../workers/takeoff-job';
import { patternRows, resetPatch, wastePatch, wasteRows } from './waste-by-material';

const read = (s: Partial<ProjectSettings> = {}): ProjectSettings => ({
  project: { id: 'p1', name: 'Lee kitchen', address: '1 Oak St', type: 'kitchen', scopeOfWork: '' },
  client: null,
  // The project's copy has tile 12 and drywall 12; the rest read the company (paint 5), LVP and the others unset.
  defaults: {
    waste_tile: 12,
    waste_lvp: null,
    waste_drywall: 12,
    waste_paint: 5,
    waste_trim: null,
    waste_countertop: null,
    overhang_standard: 1.5,
  },
  company: {
    waste_tile: 10,
    waste_lvp: null,
    waste_drywall: 12,
    waste_paint: 5,
    waste_trim: null,
    waste_countertop: null,
    pattern_straight: 0,
    pattern_diagonal: 10,
    pattern_herringbone: 5,
  },
  codeEdition: { own: null, effective: 'fbc9_nec2023' },
  can: { details: true, client: false, typeAndDefaults: true },
  ...s,
});

describe('EZD-1612 waste by material', () => {
  it('lists the six waste rows (S15d order) with company and project values, and the three pattern rows', () => {
    expect(WASTE_KEYS).toEqual([
      'waste_tile',
      'waste_lvp',
      'waste_drywall',
      'waste_paint',
      'waste_trim',
      'waste_countertop',
    ]);
    expect(PATTERN_KEYS).toEqual(['pattern_straight', 'pattern_diagonal', 'pattern_herringbone']);
    expect(wasteRows(read()).map((r) => [r.key, r.company, r.project])).toEqual([
      ['waste_tile', 10, 12],
      ['waste_lvp', null, null],
      ['waste_drywall', 12, 12],
      ['waste_paint', 5, 5],
      ['waste_trim', null, null],
      ['waste_countertop', null, null],
    ]);
    expect(wasteRows(read())[0]!.label).toBe('office.defaults.row.waste_tile');
    expect(patternRows(read()).map((r) => [r.key, r.company])).toEqual([
      ['pattern_straight', 0],
      ['pattern_diagonal', 10],
      ['pattern_herringbone', 5],
    ]);
  });

  it('a typed project value is sent with the lock epoch; unchanged, bad and cleared values are not', () => {
    const s = read();
    expect(wastePatch(s, 'waste_tile', '15', 7)).toEqual({
      ok: true,
      body: { defaults: { waste_tile: 15 }, lockEpoch: 7 },
    });
    expect(wastePatch(s, 'waste_tile', '12', 7)).toEqual({ ok: true, body: null });
    // A cleared value that was set is refused, as EZD-130's dialog refuses it.
    expect(wastePatch(s, 'waste_tile', '', 7)).toEqual({
      ok: false,
      key: 'waste_tile',
      message: 'office.project_settings.default_required',
    });
    // Not a percent: refused with the Defaults row's message.
    const bad = wastePatch(s, 'waste_tile', 'ten', 7);
    expect(bad.ok).toBe(false);
    // A pattern row is company only (Q-0697 03): nothing to send.
    expect(wastePatch(s, 'pattern_herringbone', '20', 7)).toEqual({ ok: true, body: null });
  });

  it('Reset to company defaults writes the set company values that differ; an unset company value is left', () => {
    expect(resetPatch(read(), 3)).toEqual({ defaults: { waste_tile: 10 }, lockEpoch: 3 });
    const same = read({ defaults: { ...read().defaults, waste_tile: 10 } });
    expect(resetPatch(same, 3)).toBeNull();
  });
});

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/geometry/src/takeoff/fixtures',
);
const model = JSON.parse(readFileSync(path.join(fixtures, 'kitchen-bath.model.json'), 'utf8')) as {
  objects: unknown[];
};
const kitchenFloor = (lines: unknown[]) =>
  (lines as { roomName: string | null; item: string; total: number | null; waste: unknown; count: unknown }[]).find(
    (l) => l.roomName === 'Kitchen' && l.item === 'floor_tile',
  );

describe('EZD-1612 the project copy reaches the takeoff (Q-0697 03: the project copy first, then the company)', () => {
  it('a project tile waste of 12% over the company 10% moves the kitchen floor from 118.8 SF to 121.0 SF', () => {
    const company = { waste_tile: 10, pattern_straight: 0, pattern_herringbone: 5 };
    // Company only: 108 x 1.10 = 118.8 SF; 118.8 / 10 = 11.88, 12 boxes.
    const own = takeoffSettingsFrom((k) => effectiveDefaults(company, {})[k]);
    expect(kitchenFloor(runTakeoff({ objects: model.objects, settings: own }))).toMatchObject({
      waste: { material: 'tile', pct: 10 },
      total: 118.8,
      count: { value: 12 },
    });
    // Project copy 12, patterns from the company:
    // 108 x 1.12 = 120.96, up to 121.0 SF; 120.96 / 10 = 12.096, 13 boxes.
    const project = takeoffSettingsFrom(
      (k) => effectiveDefaults(company, { waste_tile: 12 })[k],
    );
    expect(project.waste.tile).toBe(12);
    expect(project.pattern).toEqual({ straight: 0, diagonal: null, herringbone: 5 });
    expect(kitchenFloor(runTakeoff({ objects: model.objects, settings: project }))).toMatchObject({
      waste: { material: 'tile', pct: 12 },
      total: 121,
      count: { value: 13 },
    });
  });
});
