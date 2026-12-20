// EZD-3027 (2.5D model build spec "Model data > Catalog item"): a stored row's view data as the server answers it.
// Expected values: the AC-EZD-3027-1 item, and none for a row with every view column null.
import { describe, expect, it } from 'vitest';
import { viewDataOf } from './view-data';

describe('EZD-3027 viewDataOf', () => {
  it('reads the AC item, mounting height from numeric text', () => {
    expect(
      viewDataOf({
        shape: { kind: 'box' },
        plan_symbols: {
          floor_plan: 'cabinet_box',
          electrical: 'dedicated_circuit',
          plumbing: 'supply_drain_tag',
        },
        elevation_symbol: 'dishwasher_front',
        mounting_height: '16',
        discipline: 'electrical',
        layer: 'electrical',
      }),
    ).toEqual({
      shape: { kind: 'box' },
      planSymbols: {
        floor_plan: 'cabinet_box',
        electrical: 'dedicated_circuit',
        plumbing: 'supply_drain_tag',
      },
      elevationSymbol: 'dishwasher_front',
      mountingHeight: 16,
      discipline: 'electrical',
      layer: 'electrical',
    });
  });

  it('reads a mesh shape with its path, and a row with nothing as all null', () => {
    expect(
      viewDataOf({
        shape: { kind: 'mesh', path: 'meshes/dw.glb' },
        plan_symbols: null,
        elevation_symbol: null,
        mounting_height: null,
        discipline: null,
        layer: null,
      }).shape,
    ).toEqual({ kind: 'mesh', path: 'meshes/dw.glb' });
    expect(
      viewDataOf({
        shape: null,
        plan_symbols: null,
        elevation_symbol: null,
        mounting_height: null,
        discipline: null,
        layer: null,
      }),
    ).toEqual({
      shape: null,
      planSymbols: null,
      elevationSymbol: null,
      mountingHeight: null,
      discipline: null,
      layer: null,
    });
  });
});
