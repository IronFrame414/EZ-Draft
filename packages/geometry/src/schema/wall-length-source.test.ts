// EZD-724 (13a #10): a wall may say its length was read off a scan or a scaled PDF; every stored wall without the
// field stays valid, so the schema version stays.
import { describe, expect, it } from 'vitest';
import { wallDataSchema } from './wall';

const wall = (lengthSource?: unknown) => ({
  geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
  status: 'existing',
  level: '00000000-0000-4000-8000-000000000900',
  attributes: {
    thickness: 4.5,
    thicknessSide: 'left',
    height: 96,
    topCutToCeiling: false,
    bearing: false,
    layers: [{ material: 'stud', thickness: 4.5 }],
    ...(lengthSource === undefined ? {} : { lengthSource }),
  },
});

describe('EZD-724 wall lengthSource', () => {
  it('scan and pdf are valid, absent is valid, anything else is not', () => {
    expect(wallDataSchema.safeParse(wall()).success).toBe(true);
    expect(wallDataSchema.safeParse(wall('scan')).success).toBe(true);
    expect(wallDataSchema.safeParse(wall('pdf')).success).toBe(true);
    expect(wallDataSchema.safeParse(wall('laser')).success).toBe(false);
  });
});
