// EZD-804 (AC-EZD-804-1 "A closed region takes the active hatch"; S10 Line role row "Sets role of selected or next
// lines", Hatch swatch "Applies hatch to the selected closed region", Tool: Hatch "Click a closed region to fill with
// the active hatch"; vault/build/assumptions/EZD-804.md Settled "The ten standard hatches", "Closed region for Hatch
// and Extrude", "Custom hatches"): the editor's line role and hatch edits, and the Parts tab's swatch row in the real
// office catalog, English. Expected values: the shapes' own ids and layers; the spec's hatch names.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  detailDataSchema,
  newDetailData,
  type DetailData,
  type DetailShape,
} from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { textOf } from '../../../test-harness/projects-markup';
import { deleteShapes, hatchAt, hatchShapes, withRole } from './detail-arrange';
import { detailEdit } from './detail-model';
import { detailCanvasItems } from './detail-render';
import { DetailLeftPanel } from './DetailLeftPanel';

const L = '22222222-2222-4222-8222-222222222222';
const L2 = '44444444-4444-4444-8444-444444444444';
const D = '33333333-3333-4333-8333-333333333333';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = (x: number, y: number) => ({ x, y });
const line = (n: number, a: [number, number], b: [number, number], layer = L): DetailShape => ({
  id: id(n),
  role: 'cut',
  layer,
  kind: 'line',
  a: P(...a),
  b: P(...b),
});
const rect = (n: number, a: [number, number], b: [number, number], layer = L): DetailShape => ({
  id: id(n),
  role: 'cut',
  layer,
  kind: 'rectangle',
  a: P(...a),
  b: P(...b),
});

function detail(shapes: DetailShape[]): DetailData {
  const d = newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  });
  return {
    ...d,
    layers: [...d.layers, { id: L2, name: 'Layer 2', visible: true, locked: false }],
    shapes,
  };
}

const ids = () => {
  let n = 500;
  return () => id((n += 1));
};
const STEEL = { pattern: 'steel', libraryHatchId: null } as const;

describe('EZD-804 line role on the selection', () => {
  it('the selected shapes take the picked role; others keep theirs', () => {
    const d = detail([line(1, [0, 0], [4, 0]), line(2, [0, 1], [4, 1]), rect(3, [0, 2], [4, 4])]);
    const next = withRole(d, [id(1), id(3)], 'hidden')!;
    expect(next.shapes.map((s) => s.role)).toEqual(['hidden', 'cut', 'hidden']);
    expect(detailEdit(D, next)).not.toBeNull();
  });

  it('nothing selected, or nothing changing, is no edit', () => {
    const d = detail([line(1, [0, 0], [4, 0])]);
    expect(withRole(d, [], 'hidden')).toBeNull();
    expect(withRole(d, [id(1)], 'cut')).toBeNull();
  });
});

describe('EZD-804 AC-EZD-804-1 a closed region takes the active hatch', () => {
  it("the Hatch tool: a click inside a rectangle fills it with the active hatch, on the rectangle's layer", () => {
    const d = detail([rect(1, [0, 0], [10, 2], L2)]);
    const next = hatchAt(d, P(5, 1), STEEL, ids())!;
    expect(next.hatches).toEqual([
      { id: id(501), pattern: 'steel', libraryHatchId: null, shapeId: id(1), layer: L2 },
    ]);
    // Saved as one edit the detail schema accepts.
    expect(detailEdit(D, next)).not.toBeNull();
    // The canvas draws it under the rectangle's lines.
    const items = detailCanvasItems(next, new Set([L, L2]));
    expect(items[0]).toMatchObject({ kind: 'hatch', objectId: id(501) });
    expect(items.slice(1).every((i) => i.kind === 'line')).toBe(true);
  });

  it('a click in a loop of four lines fills the loop; a click outside every closed region does nothing', () => {
    const d = detail([
      line(1, [0, 0], [4, 0]),
      line(2, [4, 0], [4, 4]),
      line(3, [4, 4], [0, 4]),
      line(4, [0, 4], [0, 0]),
    ]);
    const next = hatchAt(d, P(2, 2), { pattern: 'cmu', libraryHatchId: null }, ids())!;
    expect(next.hatches).toHaveLength(1);
    expect([...next.hatches[0]!.edges!].sort()).toEqual([id(1), id(2), id(3), id(4)]);
    expect(detailDataSchema.safeParse(next).success).toBe(true);
    expect(hatchAt(d, P(9, 9), STEEL, ids())).toBeNull();
  });

  it("the smallest region holding the click takes it; a hidden layer's shapes are not clicked", () => {
    const d = detail([rect(1, [0, 0], [10, 10]), rect(2, [2, 2], [4, 4], L2)]);
    expect(hatchAt(d, P(3, 3), STEEL, ids())!.hatches[0]!.shapeId).toBe(id(2));
    const hidden = {
      ...d,
      layers: d.layers.map((l) => (l.id === L2 ? { ...l, visible: false } : l)),
    };
    expect(hatchAt(hidden, P(3, 3), STEEL, ids())!.hatches[0]!.shapeId).toBe(id(1));
  });

  it('hatching a hatched region changes its pattern', () => {
    const d = detail([rect(1, [0, 0], [10, 2])]);
    const once = hatchAt(d, P(5, 1), STEEL, ids())!;
    const twice = hatchAt(once, P(5, 1), { pattern: 'gypsum', libraryHatchId: null }, ids())!;
    expect(twice.hatches).toHaveLength(1);
    expect(twice.hatches[0]!.pattern).toBe('gypsum');
  });

  it('a swatch fills the selected closed shapes; an open line in the selection is skipped', () => {
    const d = detail([rect(1, [0, 0], [10, 2]), line(2, [0, 5], [4, 5])]);
    const next = hatchShapes(d, [id(1), id(2)], STEEL, ids())!;
    expect(next.hatches.map((h) => [h.shapeId, h.pattern])).toEqual([[id(1), 'steel']]);
    expect(hatchShapes(d, [id(2)], STEEL, ids())).toBeNull();
    expect(hatchShapes(d, [], STEEL, ids())).toBeNull();
  });

  it("a custom hatch keeps its library hatch; deleting a loop line drops the loop's hatch", () => {
    const d = detail([
      line(1, [0, 0], [4, 0]),
      line(2, [4, 0], [4, 4]),
      line(3, [4, 4], [0, 4]),
      line(4, [0, 4], [0, 0]),
    ]);
    const lib = id(900);
    const next = hatchAt(d, P(2, 2), { pattern: 'custom', libraryHatchId: lib }, ids())!;
    expect(next.hatches[0]!.libraryHatchId).toBe(lib);
    expect(deleteShapes(next, [id(3)])!.hatches).toEqual([]);
  });
});

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

describe('EZD-804 Parts tab hatch swatches', () => {
  it("shows the ten standard hatches, board four first, then the company's custom hatches; the pick is checked", () => {
    const html = render(
      <DetailLeftPanel
        tab="parts"
        onTab={() => {}}
        detail={detail([])}
        details={[]}
        library={[]}
        currentId={null}
        onOpen={() => {}}
        role="cut"
        onRole={() => {}}
        hatch={{ pattern: 'custom', libraryHatchId: id(900) }}
        onHatch={() => {}}
        customHatches={[{ id: id(900), name: 'Stone veneer' }]}
        edit={() => {}}
      />,
    );
    const group = html.slice(html.indexOf('role="radiogroup" aria-label="Hatch"'));
    const names = [...group.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => textOf(m[1]!));
    expect(names).toEqual([
      'Wood',
      'Steel',
      'Gypsum',
      'CMU',
      'Plywood',
      'MDF',
      'Concrete',
      'Insulation',
      'Tile',
      'Epoxy/grout',
      'Stone veneer',
    ]);
    expect(group).toMatch(/aria-checked="true"[^>]*>(?:(?!<\/button>).)*Stone veneer/);
    expect((group.match(/aria-checked="true"/g) ?? []).length).toBe(1);
  });
});
