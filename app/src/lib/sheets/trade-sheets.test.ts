// EZD-738 (AC-EZD-738-1; Q-0763; vault/build/assumptions/EZD-738.md Settled "Which sheets", "When the sheets exist and
// where listed"): the plumbing, mechanical and tile sheets join the permit set while the model has that trade's data.
import { describe, expect, it } from 'vitest';
import { parseStoredObject } from '@ezdraft/geometry';
import { sheetsForSet, withFloorSheets, type SheetFloor } from './sheet-set';
import { defaultViewports } from './viewport';
import {
  isEquipmentScheduleSheet,
  isRiserSheet,
  NO_TRADES,
  tradeFacts,
  tradeLayoutFloor,
  withTradeSheets,
} from './trade-sheets';
import {
  FLOOR2_ID,
  airHandler,
  allTrades,
  base,
  duct,
  floorTile,
  range,
  sink,
  supply,
  toilet,
  wallTile,
} from './trade-fixtures';

const numbers = (s: readonly { number: string }[]) => s.map((x) => x.number);
const ALL = { plumbing: true, mechanical: true, tile: true };
const one: SheetFloor[] = [{ id: 'f1', name: 'Floor 1' }];
const two: SheetFloor[] = [...one, { id: FLOOR2_ID, name: 'Floor 2' }];

describe('EZD-738 fixtures', () => {
  it('every fixture object is a valid stored object', () => {
    for (const o of allTrades()) expect(parseStoredObject(o).ok, o.type).toBe(true);
  });
});

describe('tradeFacts', () => {
  it('a model with no trade data brings no trade sheets', () => {
    expect(tradeFacts([...base, range()])).toEqual(NO_TRADES);
  });

  it('a sink (plumbing locations) or a toilet (riser diagram) is plumbing', () => {
    expect(tradeFacts([...base, sink()]).plumbing).toBe(true);
    expect(tradeFacts([...base, toilet()]).plumbing).toBe(true);
  });

  it('a register, an air handler or a duct run is mechanical', () => {
    expect(tradeFacts([...base, supply()]).mechanical).toBe(true);
    expect(tradeFacts([...base, airHandler()]).mechanical).toBe(true);
    expect(tradeFacts([...base, duct()]).mechanical).toBe(true);
  });

  it('a floor or a wall tile layout is tile', () => {
    expect(tradeFacts([...base, floorTile()]).tile).toBe(true);
    expect(tradeFacts([...base, wallTile()]).tile).toBe(true);
  });

  it('the model with all three has all three', () => {
    expect(tradeFacts(allTrades())).toEqual(ALL);
  });
});

describe('withTradeSheets', () => {
  it('a one-floor project gets P1.0, P2.0, M1.0, M2.0 and A7.0 (Q-0763), titled as Settled', () => {
    const sheets = withTradeSheets(withFloorSheets(sheetsForSet('permit', []), one), 'permit', ALL, one);
    expect(numbers(sheets)).toEqual([
      'A0.0',
      'A1.0',
      'A2.0',
      'A3.0',
      'A4.0',
      'A5.0',
      'A7.0',
      'E1.0',
      'E2.0',
      'P1.0',
      'P2.0',
      'M1.0',
      'M2.0',
      'R1.0',
    ]);
    const by = new Map(sheets.map((s) => [s.number, s]));
    expect(by.get('P1.0')).toMatchObject({ title: 'Plumbing', group: 'plumbing' });
    expect(by.get('P2.0')).toMatchObject({ title: 'Riser diagram + fixture units', group: 'plumbing' });
    expect(by.get('M1.0')).toMatchObject({ title: 'Mechanical', group: 'mechanical' });
    expect(by.get('M2.0')).toMatchObject({ title: 'Equipment schedule', group: 'mechanical' });
    expect(by.get('A7.0')).toMatchObject({ title: 'Tile layout', group: 'architectural' });
  });

  it('A7.0 follows A6.0 when the RCP is in the set', () => {
    const sheets = withTradeSheets(sheetsForSet('permit', ['rcp']), 'permit', { ...NO_TRADES, tile: true }, one);
    expect(numbers(sheets).slice(6, 9)).toEqual(['A6.0', 'A7.0', 'E1.0']);
  });

  it('each trade joins on its own', () => {
    const p = withTradeSheets(sheetsForSet('permit', []), 'permit', { ...NO_TRADES, plumbing: true }, one);
    expect(numbers(p).filter((n) => /^[PMA]7?/.test(n) && !n.startsWith('A'))).toEqual(['P1.0', 'P2.0']);
    const m = withTradeSheets(sheetsForSet('permit', []), 'permit', { ...NO_TRADES, mechanical: true }, one);
    expect(numbers(m).filter((n) => /^[PM]/.test(n))).toEqual(['M1.0', 'M2.0']);
    expect(numbers(m)).not.toContain('A7.0');
  });

  it('each further floor adds a layout sheet and moves the riser and schedule after it (Q-0763)', () => {
    const sheets = withTradeSheets(withFloorSheets(sheetsForSet('permit', []), two), 'permit', ALL, two);
    const trade = sheets.filter((s) => /^[PM]|^A7/.test(s.number)).map((s) => [s.number, s.title]);
    expect(trade).toEqual([
      ['A7.0', 'Tile layout'],
      ['A7.1', 'Tile layout · Floor 2'],
      ['P1.0', 'Plumbing'],
      ['P2.0', 'Plumbing · Floor 2'],
      ['P3.0', 'Riser diagram + fixture units'],
      ['M1.0', 'Mechanical'],
      ['M2.0', 'Mechanical · Floor 2'],
      ['M3.0', 'Equipment schedule'],
    ]);
    expect(isRiserSheet('P3.0', 2)).toBe(true);
    expect(isEquipmentScheduleSheet('M3.0', 2)).toBe(true);
    expect(tradeLayoutFloor('P2.0', 2)).toEqual({ trade: 'plumbing', floor: 1 });
    expect(tradeLayoutFloor('M3.0', 2)).toBeNull();
  });

  it('the sheets leave with the last of the trade data, and applying twice changes nothing', () => {
    const once = withTradeSheets(sheetsForSet('permit', []), 'permit', ALL, two);
    expect(withTradeSheets(once, 'permit', ALL, two)).toEqual(once);
    expect(withTradeSheets(once, 'permit', NO_TRADES, two)).toEqual(sheetsForSet('permit', []));
    expect(withTradeSheets(once, 'permit', ALL, one)).toEqual(withTradeSheets(sheetsForSet('permit', []), 'permit', ALL, one));
  });

  it('the client set never holds them', () => {
    const client = sheetsForSet('client', []);
    expect(withTradeSheets(client, 'client', ALL, one)).toEqual(client);
  });
});

describe('default viewports', () => {
  it('P1.0, M1.0 and A7.0 draw the proposed plan of the lowest floor at 1/4"; the riser and schedule sheets none', () => {
    for (const s of ['P1.0', 'M1.0', 'A7.0'])
      expect(defaultViewports(s, one)).toEqual([
        { id: null, sheet: s, kind: 'plan', level: null, view: 'proposed', scale: '1/4' },
      ]);
    expect(defaultViewports('P2.0', one)).toEqual([]);
    expect(defaultViewports('M2.0', one)).toEqual([]);
  });

  it('a further floor\'s layout sheet draws its own floor', () => {
    expect(defaultViewports('P2.0', two)[0]?.level).toBe(FLOOR2_ID);
    expect(defaultViewports('M2.0', two)[0]?.level).toBe(FLOOR2_ID);
    expect(defaultViewports('A7.1', two)[0]?.level).toBe(FLOOR2_ID);
    expect(defaultViewports('P3.0', two)).toEqual([]);
  });
});
