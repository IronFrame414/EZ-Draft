// EZD-3075a (AC-EZD-3075a-1, -2). Expected lists are the ticket's new set, written out by hand: "A-0 Cover, A-1
// Existing layout, A-2 Floor plan, A-3 Elevations, A-4 Details, A-5 Tile layout, then the countertop sheets in the A
// group as today, D-1 Demolition plan, E-1 Electrical and lighting plan, E-2 Panel + load calc, P-1 Plumbing plan, P-2
// Riser diagram + fixture units, K-1 Cabinet plan, K-2 Cabinet elevations, R-1 Finish schedule + renders, X-1 Custom";
// "A-1, A-2 and D-1 get a copy per floor numbered A-1.1 and so on, and E and P layouts take whole steps with the panel
// and riser after the last layout"; "K sheets are in the set when the model has a cabinet; X-1 is last". The kept
// mechanical sheets (M-1, M-2) and RCP (A-6) numbers are vault/build/assumptions/EZD-3075a.md choices.
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { isElectricalSheet } from './electrical-kinds';
import { loadCalcSheetOf } from './issue-checklist';
import {
  electricalLayoutFloor,
  floorCopyOf,
  panelSheetNumber,
  sheetsForSet,
  withCountertopSheets,
  withFloorSheets,
  type SheetFloor,
} from './sheet-set';
import { isTileSheet } from './tile-signoff';
import {
  NO_TRADES,
  isRiserSheet,
  isTradeSheet,
  tileSheetFloor,
  tradeFacts,
  tradeLayoutFloor,
  withTradeSheets,
  type TradeFacts,
} from './trade-sheets';
import { FLOOR_ID, base, sink } from './trade-fixtures';

const numbers = (s: readonly { number: string }[]) => s.map((x) => x.number);
const one: SheetFloor[] = [{ id: 'f1', name: 'Floor 1' }];
const two: SheetFloor[] = [...one, { id: 'f2', name: 'Second floor' }];
const PLUMBING_TILE_CABINET: TradeFacts = { ...NO_TRADES, plumbing: true, tile: true, cabinet: true };

// The permit set the Sheets screen and the PDF build: floor copies, then the trade sheets.
const permit = (floors: readonly SheetFloor[], facts: TradeFacts) =>
  withTradeSheets(withFloorSheets(sheetsForSet('permit', []), floors), 'permit', facts, floors);

const cabinetBox: StoredObject = {
  id: '75555555-5555-4555-8555-555555555555',
  type: 'cabinet_box',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    status: 'new',
    level: FLOOR_ID,
    attributes: {
      code: 'B24',
      boxType: 'base',
      width: 24,
      depth: 24,
      height: 34.5,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
    },
  },
};

describe('EZD-3075a AC-EZD-3075a-1 the new sheet list', () => {
  it('one floor: the new numbers and titles in set order, K sheets with a cabinet, X-1 last', () => {
    const sheets = permit(one, PLUMBING_TILE_CABINET);
    expect(sheets.map((s) => [s.number, s.title])).toEqual([
      ['A-0', 'Cover'],
      ['A-1', 'Existing layout'],
      ['A-2', 'Floor plan'],
      ['A-3', 'Elevations'],
      ['A-4', 'Details'],
      ['A-5', 'Tile layout'],
      ['D-1', 'Demolition plan'],
      ['E-1', 'Electrical and lighting plan'],
      ['E-2', 'Panel + load calc'],
      ['P-1', 'Plumbing plan'],
      ['P-2', 'Riser diagram + fixture units'],
      ['K-1', 'Cabinet plan'],
      ['K-2', 'Cabinet elevations'],
      ['R-1', 'Finish schedule + renders'],
      ['X-1', 'Custom'],
    ]);
  });

  it('two floors: A-1, A-2 and D-1 get .1 copies; E and P layouts take whole steps with the panel and riser last', () => {
    const sheets = permit(two, PLUMBING_TILE_CABINET);
    expect(numbers(sheets)).toEqual([
      'A-0',
      'A-1',
      'A-1.1',
      'A-2',
      'A-2.1',
      'A-3',
      'A-4',
      'A-5',
      'A-5.1',
      'D-1',
      'D-1.1',
      'E-1',
      'E-2',
      'E-3',
      'P-1',
      'P-2',
      'P-3',
      'K-1',
      'K-2',
      'R-1',
      'X-1',
    ]);
    const by = new Map(sheets.map((s) => [s.number, s]));
    expect(by.get('A-1.1')?.title).toBe('Existing layout · Second floor');
    expect(by.get('A-2.1')?.title).toBe('Floor plan · Second floor');
    expect(by.get('D-1.1')).toMatchObject({ title: 'Demolition plan · Second floor', group: 'demolition' });
    expect(by.get('E-2')?.title).toBe('Electrical and lighting plan · Second floor');
    expect(by.get('E-3')?.title).toBe('Panel + load calc');
    expect(by.get('P-2')?.title).toBe('Plumbing plan · Second floor');
    expect(by.get('P-3')?.title).toBe('Riser diagram + fixture units');
    expect(by.get('K-1')).toMatchObject({ group: 'cabinets' });
    expect(by.get('X-1')).toMatchObject({ group: 'custom' });
  });

  it('applying the trade sheets before the floor copies gives the same set', () => {
    const other = withFloorSheets(
      withTradeSheets(sheetsForSet('permit', []), 'permit', PLUMBING_TILE_CABINET, two),
      two,
    );
    expect(other).toEqual(permit(two, PLUMBING_TILE_CABINET));
  });

  it('the K sheets come only with a cabinet in the model and leave with it', () => {
    expect(tradeFacts([...base, sink()]).cabinet).toBe(false);
    expect(tradeFacts([...base, cabinetBox]).cabinet).toBe(true);
    const without = permit(one, NO_TRADES);
    expect(numbers(without)).toEqual(['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1']);
    const withK = permit(one, tradeFacts([...base, cabinetBox]));
    expect(numbers(withK).slice(-4)).toEqual(['K-1', 'K-2', 'R-1', 'X-1']);
    expect(withTradeSheets(withK, 'permit', NO_TRADES, one)).toEqual(without);
  });

  it('the client set holds the countertop sheets and R-1, never K or X sheets', () => {
    const client = withTradeSheets(sheetsForSet('client', []), 'client', PLUMBING_TILE_CABINET, one);
    expect(numbers(withCountertopSheets(client, 'client', 2))).toEqual(['A-8', 'A-9', 'R-1']);
    expect(numbers(withCountertopSheets(permit(one, NO_TRADES), 'permit', 2))).not.toContain('A-8');
  });
});

describe('EZD-3075a AC-EZD-3075a-2 the code that knows sheets by number reads the new format and refuses the old one', () => {
  it('floorCopyOf', () => {
    expect(floorCopyOf('A-1')).toEqual({ base: 'A-1', floor: 0 });
    expect(floorCopyOf('A-1.1')).toEqual({ base: 'A-1', floor: 1 });
    expect(floorCopyOf('A-2.2')).toEqual({ base: 'A-2', floor: 2 });
    expect(floorCopyOf('D-1.1')).toEqual({ base: 'D-1', floor: 1 });
    for (const old of ['A1.0', 'A1.1', 'A2.0', 'A3.1', 'A6.0']) expect(floorCopyOf(old), old).toBeNull();
    // Only the plan sheets have floor copies.
    for (const n of ['A-3.1', 'A-4.1', 'E-1.1', 'A-0']) expect(floorCopyOf(n), n).toBeNull();
  });

  it('electricalLayoutFloor, panelSheetNumber and the electrical number pattern', () => {
    expect(electricalLayoutFloor('E-1', 1)).toBe(0);
    expect(electricalLayoutFloor('E-2', 2)).toBe(1);
    expect(electricalLayoutFloor('E-2', 1)).toBeNull();
    expect(electricalLayoutFloor('E1.0', 1)).toBeNull();
    expect(electricalLayoutFloor('E2.0', 2)).toBeNull();
    expect(panelSheetNumber(1)).toBe('E-2');
    expect(panelSheetNumber(2)).toBe('E-3');
    expect(isElectricalSheet('E-2')).toBe(true);
    expect(isElectricalSheet('E2.0')).toBe(false);
    expect(loadCalcSheetOf(['A-0', 'E-1', 'E-2', 'R-1'])).toBe('E-2');
    expect(loadCalcSheetOf(['A0.0', 'E1.0', 'E2.0', 'R1.0'])).toBeNull();
  });

  it('the trade and tile number patterns', () => {
    expect(tradeLayoutFloor('P-1', 1)).toEqual({ trade: 'plumbing', floor: 0 });
    expect(tradeLayoutFloor('P-2', 2)).toEqual({ trade: 'plumbing', floor: 1 });
    expect(tradeLayoutFloor('P1.0', 1)).toBeNull();
    expect(tradeLayoutFloor('P2.0', 2)).toBeNull();
    expect(isRiserSheet('P-2', 1)).toBe(true);
    expect(isRiserSheet('P2.0', 1)).toBe(false);
    for (const n of ['P-1', 'P-2', 'A-5', 'A-5.1', 'K-1', 'K-2']) expect(isTradeSheet(n), n).toBe(true);
    // EZD-3091: M-1 is no longer a sheet of the set.
    for (const old of ['P1.0', 'P2.0', 'M1.0', 'M-1', 'A7.0', 'A7.1']) expect(isTradeSheet(old), old).toBe(false);
    expect(tileSheetFloor('A-5')).toBe(0);
    expect(tileSheetFloor('A-5.1')).toBe(1);
    expect(tileSheetFloor('A7.0')).toBeNull();
    expect(tileSheetFloor('A7.1')).toBeNull();
    expect(isTileSheet('A-5.1')).toBe(true);
    expect(isTileSheet('A7.0')).toBe(false);
  });
});
