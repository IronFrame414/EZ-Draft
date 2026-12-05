// EZD-811 (AC-EZD-811-1 "A section line across the fixture wall opens a new detail holding one closed region per wall
// layer."; vault/build/assumptions/EZD-811.md Settled "What the cut makes": a perpendicular cut across the 4 1/2"
// default wall gives 3 rectangles, 1/2", 3 1/2", 1/2" wide by 96", cut role, no hatch; "Plan bubble data").
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, createWallData, parseStoredObject } from '@ezdraft/geometry';
import type { Objects } from '../model/patches';
import { calloutChange, cutShapes, startsFor } from './detail-cut';
import { calloutHref, calloutRequestOf, type CalloutRequest } from './detail-rail';
import { createDetail } from './detail-model';

const P = '00000000-0000-4000-8000-0000000000aa';
const LEVEL = '00000000-0000-4000-8000-000000000001';
const WALL = '00000000-0000-4000-8000-000000000002';
const DETAIL = '00000000-0000-4000-8000-000000000003';
const LAYER = '00000000-0000-4000-8000-000000000004';

function objects(): Objects {
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level: LEVEL });
  if (!made.ok) throw new Error('wall');
  return new Map([
    [
      WALL,
      {
        type: 'wall',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: made.data as unknown as Record<string, unknown>,
      },
    ],
  ]);
}

const section: CalloutRequest = {
  kind: 'section',
  points: [
    { x: 60, y: 24 },
    { x: 60, y: -24 },
  ],
  level: LEVEL,
};

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('EZD-811 Cut from model', () => {
  it('a section line across the wall gives one closed cut rectangle per layer', () => {
    const shapes = cutShapes(objects(), section, LAYER, newId);
    expect(shapes).toHaveLength(3);
    const widths = shapes.map((s) => (s.kind === 'rectangle' ? Math.abs(s.b.x - s.a.x) : NaN));
    expect(widths.map((w) => Math.round(w * 1e6) / 1e6)).toEqual([0.5, 3.5, 0.5]);
    for (const s of shapes) {
      expect(s).toMatchObject({ kind: 'rectangle', role: 'cut', layer: LAYER });
      if (s.kind === 'rectangle') expect(Math.abs(s.b.y - s.a.y)).toBe(96);
    }
  });

  it('the new detail holds the cut and no hatch, and its callout names it', () => {
    const shapes = cutShapes(objects(), section, LAYER, newId);
    const change = createDetail({
      id: DETAIL,
      number: 1,
      title: 'Section at fixture wall',
      scale: '1-1/2',
      start: 'cut',
      layerId: LAYER,
      layerName: 'Layer 1',
      shapes,
    });
    expect(change).not.toBeNull();
    const data = change!.value!.data as { shapes: unknown[]; hatches: unknown[]; start: string };
    expect(data.start).toBe('cut');
    expect(data.shapes).toHaveLength(3);
    expect(data.hatches).toEqual([]);
    const linked = calloutChange('00000000-0000-4000-8000-0000000000bb', section, DETAIL);
    expect(linked).not.toBeNull();
    const parsed = parseStoredObject({
      id: linked!.id,
      type: linked!.value!.type,
      schema_version: linked!.value!.schemaVersion,
      data: linked!.value!.data,
    });
    expect(parsed.ok).toBe(true);
    expect(linked!.value!.data).toMatchObject({ attributes: { kind: 'section', detailId: DETAIL } });
  });

  it('a bubble start has no cut', () => {
    const bubble: CalloutRequest = { kind: 'bubble', points: [{ x: 60, y: 0 }], level: LEVEL };
    expect(cutShapes(objects(), bubble, LAYER, newId)).toEqual([]);
  });

  it('a section line opens New detail with Cut from model chosen; otherwise the tiles stand', () => {
    expect(startsFor(section)).toEqual({ starts: ['blank', 'cut', 'parts', 'underlay', 'copy'], initial: 'cut' });
    expect(startsFor(null)).toEqual({ starts: ['blank', 'parts', 'underlay', 'copy'], initial: 'blank' });
  });

  it('the plan passes the callout on the address and the detail page reads it back', () => {
    const href = calloutHref(P, section);
    expect(href.startsWith(`/projects/${P}/details/new?`)).toBe(true);
    expect(calloutRequestOf(href.slice(href.indexOf('?')))).toEqual(section);
    expect(calloutRequestOf('?callout=section&at=1,2,3&level=' + LEVEL)).toBeNull();
    expect(calloutRequestOf('?callout=bubble&at=1,2&level=nope')).toBeNull();
    expect(calloutRequestOf('')).toBeNull();
  });
});
