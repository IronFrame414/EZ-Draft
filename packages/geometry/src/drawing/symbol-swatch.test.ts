// EZD-2244 AC-EZD-2244-1 and -2 (spec readiness audit 2027-01-02 R5: "draw each key swatch from planSymbol, and add
// counted rows for dedicated_circuit and supply_drain_tag"; build spec "Every sheet carries" "Legend on discipline
// sheets: each symbol used on the sheet, its name and count"). Every device kind's key row draws with the symbol the
// plan draws it with; a library swatch is planSymbol's drawing fitted into the swatch. Expected sizes come from the
// symbol library's documented shapes (drawing/symbols.ts: the duplex is a 4" circle crossed by two lines 1.5 radii
// each way, a third of the radius from the centre).
import { describe, expect, it } from 'vitest';
import { DEVICE_KINDS } from '../schema/existing-details';
import {
  DEDICATED_CIRCUIT_KEY_ID,
  DEVICE_KEY_TEXT,
  DEVICE_PLAN_SYMBOL,
  P1_FIXTURE_SYMBOLS,
  SUPPLY_DRAIN_KEY_ID,
  SYSTEM_SYMBOLS,
} from './symbol-key';
import { planSymbol, SYMBOL_ID_LIST, SYMBOL_NAMES } from './symbols';
import { deviceMark } from './device-marks';
import { deviceSwatch, glyphSwatch, symbolSwatch } from './symbol-swatch';

const rowOf = (id: string) => SYSTEM_SYMBOLS.find((s) => s.id === id);
const W = 0.5;
const H = 0.2;

describe('EZD-2244 the key swatch is the plan symbol', () => {
  it('AC-EZD-2244-1: every device kind with a library symbol keys that symbol; the others their own plan mark', () => {
    for (const kind of DEVICE_KINDS) {
      const row = rowOf(`device.${kind}`);
      expect(row, kind).toBeDefined();
      if (Object.hasOwn(DEVICE_PLAN_SYMBOL, kind))
        expect(row!.glyph, kind).toEqual({ kind: 'symbol', id: DEVICE_PLAN_SYMBOL[kind as keyof typeof DEVICE_PLAN_SYMBOL] });
      else expect(row!.glyph, kind).toEqual({ kind: 'device', device: kind });
    }
  });

  it('AC-EZD-2244-1: a device kind the library does not draw keys its own plan mark (device-marks.ts)', () => {
    const o = { layer: 'new' as const, objectId: '', textPt: 6.75 };
    for (const kind of DEVICE_KINDS) {
      if (Object.hasOwn(DEVICE_PLAN_SYMBOL, kind)) {
        expect(deviceMark(kind, { x: 0, y: 0 }, o), kind).toEqual([]);
        continue;
      }
      const items = deviceMark(kind, { x: 0, y: 0 }, o);
      const marks = deviceSwatch(kind, 0, 0, W, H);
      expect(marks.length, kind).toBe(items.length);
      expect(marks.length, kind).toBeGreaterThan(0);
    }
    // The lettered circle: 4" radius with its letters; the EV charger a 12" x 6" box with EV; the disconnect a 6" x 4"
    // box, its diagonal and DS (vault/build/assumptions EZD-229, EZD-671, EZD-668).
    const sd = deviceMark('smoke_detector', { x: 10, y: 20 }, o);
    expect(sd[0]).toMatchObject({ kind: 'arc', center: { x: 10, y: 20 }, radius: 4, startAngle: 0, endAngle: 360 });
    expect(sd[1]).toMatchObject({ kind: 'text', text: DEVICE_KEY_TEXT.smoke_detector, at: { x: 10, y: 20 } });
    const ev = deviceMark('ev_charger', { x: 0, y: 0 }, o);
    expect(ev.filter((i) => i.kind === 'line').map((i) => (i.kind === 'line' ? i.from : null))).toEqual([
      { x: -6, y: -3 },
      { x: 6, y: -3 },
      { x: 6, y: 3 },
      { x: -6, y: 3 },
    ]);
    expect(ev.at(-1)).toMatchObject({ kind: 'text', text: 'EV' });
    const ds = deviceMark('disconnect', { x: 0, y: 0 }, o);
    expect(ds.filter((i) => i.kind === 'line')).toHaveLength(5);
    expect(ds[4]).toMatchObject({ kind: 'line', from: { x: -3, y: -2 }, to: { x: 3, y: 2 } });
    expect(ds.at(-1)).toMatchObject({ kind: 'text', text: 'DS' });
  });

  it('the six kinds the audit named no longer share the duplex or plain circle', () => {
    const glyph = (k: string) => rowOf(`device.${k}`)!.glyph;
    expect(glyph('receptacle_gfci')).toEqual({ kind: 'symbol', id: 'receptacle_gfci' });
    expect(glyph('receptacle_dedicated')).toEqual({ kind: 'symbol', id: 'receptacle_dedicated' });
    expect(glyph('receptacle_floor')).toEqual({ kind: 'symbol', id: 'receptacle_floor' });
    expect(glyph('wall_sconce')).toEqual({ kind: 'symbol', id: 'wall_sconce' });
    expect(glyph('pendant')).toEqual({ kind: 'symbol', id: 'pendant' });
    expect(glyph('ice_maker_box')).toEqual({ kind: 'symbol', id: 'ice_maker_box' });
  });

  it('every library symbol swatch holds one mark per planSymbol item, of the same kind and text', () => {
    for (const id of SYMBOL_ID_LIST) {
      const items = planSymbol(id, { x: 0, y: 0 }, 0);
      const marks = symbolSwatch(id, 0, 0, W, H);
      expect(marks.length, id).toBe(items.length);
      items.forEach((item, i) => {
        const m = marks[i]!;
        if (item.kind === 'arc')
          expect(m.kind, id).toBe(item.endAngle - item.startAngle >= 360 ? 'circle' : 'polyline');
        else expect(m.kind, id).toBe(item.kind);
        if (item.kind === 'text' && m.kind === 'text') expect(m.text).toBe(item.text);
      });
    }
  });

  it('a swatch fits its box, centred', () => {
    for (const id of SYMBOL_ID_LIST) {
      const pts = symbolSwatch(id, 1, 2, W, H).flatMap((m) =>
        m.kind === 'line'
          ? [m.from, m.to]
          : m.kind === 'circle'
            ? [
                { x: m.center.x - m.radius, y: m.center.y - m.radius },
                { x: m.center.x + m.radius, y: m.center.y + m.radius },
              ]
            : m.kind === 'text'
              ? [m.at]
              : m.points,
      );
      const e = 1e-9;
      for (const p of pts) {
        expect(p.x, id).toBeGreaterThanOrEqual(1 - e);
        expect(p.x, id).toBeLessThanOrEqual(1 + W + e);
        expect(p.y, id).toBeGreaterThanOrEqual(2 - e);
        expect(p.y, id).toBeLessThanOrEqual(2 + H + e);
      }
    }
  });

  it('the duplex: its 8" x 12" drawing scaled by 0.2 / 12 into the swatch, its circle at the centre', () => {
    const s = H / 12;
    const marks = symbolSwatch('receptacle', 0, 0, W, H);
    expect(marks[0]).toEqual({ kind: 'circle', center: { x: 0.25, y: 0.1 }, radius: 4 * s });
    // The two lines a third of the radius from the centre, top to bottom of the swatch (y down).
    const [l1, l2] = marks.slice(1);
    expect(l1).toMatchObject({ kind: 'line' });
    expect(l2).toMatchObject({ kind: 'line' });
    if (l1!.kind !== 'line' || l2!.kind !== 'line') return;
    expect(l1.from.x).toBeCloseTo(0.25 - (4 / 3) * s, 12);
    expect(l2.from.x).toBeCloseTo(0.25 + (4 / 3) * s, 12);
    expect(l1.from.y).toBeCloseTo(H, 12);
    expect(l1.to.y).toBeCloseTo(0, 12);
  });

  it('the pendant and dedicated receptacle keep their solid marks; the sconce its half circle', () => {
    expect(symbolSwatch('pendant', 0, 0, W, H).some((m) => m.kind === 'fill')).toBe(true);
    expect(symbolSwatch('receptacle_dedicated', 0, 0, W, H).some((m) => m.kind === 'fill')).toBe(true);
    expect(symbolSwatch('wall_sconce', 0, 0, W, H).some((m) => m.kind === 'polyline')).toBe(true);
    expect(symbolSwatch('receptacle_gfci', 0, 0, W, H).find((m) => m.kind === 'text')).toMatchObject({ text: 'GFCI' });
  });

  it('an unknown id draws nothing; the key\'s own glyphs have no plan-drawn swatch', () => {
    expect(symbolSwatch('no_such_symbol', 0, 0, W, H)).toEqual([]);
    expect(glyphSwatch({ kind: 'outline' }, 0, 0, W, H)).toBeNull();
    expect(glyphSwatch({ kind: 'symbol', id: 'pendant' }, 0, 0, W, H)).toEqual(symbolSwatch('pendant', 0, 0, W, H));
  });
});

describe('EZD-2244 the catalog symbols have their own rows', () => {
  it('AC-EZD-2244-2: Dedicated circuit (electrical) and Supply and drain (plumbing), named as the library names them', () => {
    expect(rowOf(DEDICATED_CIRCUIT_KEY_ID)).toEqual({
      id: 'symbol.dedicated_circuit',
      group: 'electrical',
      label: SYMBOL_NAMES.dedicated_circuit,
      glyph: { kind: 'symbol', id: 'dedicated_circuit' },
    });
    expect(rowOf(SUPPLY_DRAIN_KEY_ID)).toEqual({
      id: 'symbol.supply_drain_tag',
      group: 'plumbing',
      label: SYMBOL_NAMES.supply_drain_tag,
      glyph: { kind: 'symbol', id: 'supply_drain_tag' },
    });
    expect(new Set(SYSTEM_SYMBOLS.map((s) => s.id)).size).toBe(SYSTEM_SYMBOLS.length);
  });

  it("P-1's fixture symbols are library symbols", () => {
    for (const id of Object.values(P1_FIXTURE_SYMBOLS)) expect(SYMBOL_ID_LIST).toContain(id);
  });
});
