// EZD-2035 (AC-EZD-2035-1 "on an elevation view of the Elevations sheet, the Detail callout tool draws a section
// line; a two-point line opens New detail with Cut from model chosen"; AC-EZD-2035-3 "The elevation keeps a section
// callout linked to the new detail, '{n}' before placement and '{n} / {sheet}' after"): the sheet worker draws a wall
// elevation inside a group that maps a sheet point back to the wall, and draws the section callouts cut from it.
// Fixture: a 120" wall with no run, so its left face reads from the wall's end to its start (EZD-707): x = 120 - s.
import { CURRENT_SCHEMA_VERSION, newDetailData, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { sheetJob, type SheetJobInput } from '../../workers/sheet-job';
import { sheetDrawingArea } from '../../lib/sheets/sheet-set';
import { viewportScaleFactor } from '../../lib/sheets/viewport';
import { elevationPoint, elevationSectionRequest, type SheetElevation } from './sheet-elevation-section';
import { calloutHref, calloutRequestOf } from '../../editor/details/detail-rail';

const F1 = '11111111-1111-4111-8111-111111111111';
const W1 = '31111111-1111-4111-8111-111111111111';
const DETAIL = '81111111-1111-4111-8111-111111111111';
const CALLOUT = '82222222-2222-4222-8222-222222222222';
const P = '00000000-0000-4000-8000-0000000000aa';

const stored = (id: string, type: string, data: unknown): StoredObject => ({
  id,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});

const objects = (placed: boolean): StoredObject[] => [
  stored(F1, 'floor', { name: 'Floor 1', order: 1 }),
  stored(W1, 'wall', {
    geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
    status: 'existing',
    level: F1,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  }),
  stored(DETAIL, 'detail', {
    ...newDetailData({
      number: 3,
      title: 'Section',
      scale: '1-1/2',
      start: 'cut',
      layerId: '83333333-3333-4333-8333-333333333333',
      layerName: 'Layer 1',
    }),
    placement: placed ? { sheet: 'A5.0', position: { x: 1, y: 1 } } : null,
  }),
  stored(CALLOUT, 'detail_callout', {
    geometry: {
      points: [
        { x: 30, y: 60 },
        { x: 30, y: 10 },
      ],
    },
    level: F1,
    attributes: { kind: 'section', detailId: DETAIL, elevation: { wallId: W1, side: 'left' } },
  }),
];

const input = (placed: boolean): SheetJobInput => ({
  objects: objects(placed),
  level: F1,
  scale: viewportScaleFactor('1/2')!,
  area: sheetDrawingArea('24x36'),
  view: 'proposed',
  elevation: { walls: [W1] },
});

function elevationOf(markup: string): SheetElevation {
  const g = /<g data-elevation-wall="([^"]+)" data-elevation-side="(\w+)" data-elevation-level="([^"]+)" data-elevation-map="([^"]+)">/.exec(markup);
  if (g === null) throw new Error('no elevation group');
  return { wallId: g[1]!, side: g[2] as 'left' | 'right', level: g[3]!, map: g[4]!.split(' ').map(Number) };
}

const texts = (markup: string, id: string) =>
  [...markup.matchAll(new RegExp(`<text [^>]*data-object-id="${id}"[^>]*>([^<]*)</text>`, 'g'))].map((m) => m[1]);

describe('EZD-2035 section from an Elevations sheet view', () => {
  it('draws the wall face\'s section callout, "{n}" before placement and "{n} / {sheet}" after', () => {
    expect(texts(sheetJob(input(false)).markup, CALLOUT)).toEqual(['3']);
    expect(texts(sheetJob(input(true)).markup, CALLOUT)).toEqual(['3', 'A5.0']);
  });

  it('maps a sheet point back to the distance along the wall and the height', () => {
    const { markup } = sheetJob(input(false));
    const e = elevationOf(markup);
    expect(e).toMatchObject({ wallId: W1, side: 'left', level: F1 });
    // The callout's line runs from the bubble's edge down to its second point, at the wall's 30" mark.
    const line = new RegExp(`<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"[^>]*data-object-id="${CALLOUT}"`).exec(markup);
    expect(line).not.toBeNull();
    const end = elevationPoint(e, { x: Number(line![3]), y: Number(line![4]) });
    expect(end.x).toBeCloseTo(30, 2);
    expect(end.y).toBeCloseTo(10, 2);
  });

  it('a drag on the view asks New detail for a vertical section at the press, on that wall face', () => {
    const e = elevationOf(sheetJob(input(false)).markup);
    const [cx, cy, mx, my, k, offset, along] = e.map as number[];
    // The sheet points of the wall's 45" mark at 80" and (a little to the side) at 5".
    const paper = (s: number, h: number) => ({ x: cx! + (offset! + along! * s - mx!) * k!, y: cy! - (h - my!) * k! });
    const r = elevationSectionRequest(e, paper(45, 80), { x: paper(45, 5).x + 0.05, y: paper(45, 5).y });
    expect(r.kind).toBe('section');
    expect(r.elevation).toEqual({ wallId: W1, side: 'left' });
    expect(r.level).toBe(F1);
    expect(r.points[0]!.x).toBeCloseTo(45, 6);
    expect(r.points[1]!.x).toBeCloseTo(45, 6);
    expect(r.points[0]!.y).toBeCloseTo(80, 6);
    expect(r.points[1]!.y).toBeCloseTo(5, 6);
    const href = calloutHref(P, r);
    expect(calloutRequestOf(href.slice(href.indexOf('?')))?.elevation).toEqual({ wallId: W1, side: 'left' });
  });
});
