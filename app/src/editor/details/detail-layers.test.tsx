// EZD-808 (S10 Tab: Layers "toggling layers is one way to show steps"; S10 Decision 4; vault/build/assumptions/EZD-808.md
// Settled "Layers": the Layers tab lists layers ("Layer 1" to start): add, rename, show or hide; new shapes go on the
// active layer; hidden layers do not print): the layer helpers and the Layers tab, as markup in the real office
// catalog, English. Wording from the ticket's Open rows ("Name of {name}", "Draw on {name}").
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailLeftPanel } from './DetailLeftPanel';
import {
  activeLayerFor,
  detailEdit,
  withLayerName,
  withLayerVisible,
  withNewLayer,
} from './detail-model';

const D = '11111111-1111-4111-8111-111111111111';
const L1 = '22222222-2222-4222-8222-222222222222';
const L2 = '33333333-3333-4333-8333-333333333333';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const start = (): DetailData =>
  newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '1-1/2',
    start: 'blank',
    layerId: L1,
    layerName: 'Layer 1',
  });
const two = () => withNewLayer(start(), L2, 'Layer 2');

const tab = (d: DetailData, o: { edit?: boolean; active?: string | null } = {}) =>
  render(
    <DetailLeftPanel
      tab="layers"
      onTab={() => {}}
      detail={d}
      details={[]}
      library={[]}
      currentId={null}
      onOpen={() => {}}
      role="cut"
      onRole={() => {}}
      hatch={{ pattern: 'wood', libraryHatchId: null }}
      onHatch={() => {}}
      edit={o.edit === false ? undefined : () => {}}
      activeLayer={o.active ?? null}
      onActiveLayer={() => {}}
    />,
  );

// The <input> whose aria-label is `label`.
const input = (html: string, label: string) =>
  new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`).exec(html)?.[0] ?? null;

describe('EZD-808 layers: add, rename, show or hide', () => {
  it('a new detail has "Layer 1", shown', () => {
    expect(start().layers).toEqual([{ id: L1, name: 'Layer 1', visible: true, locked: false }]);
  });

  it('rename saves the name as one line, trimmed, and the schema takes it', () => {
    const d = withLayerName(two(), L2, '  Step 2\tblocking ');
    expect(d?.layers.map((l) => l.name)).toEqual(['Layer 1', 'Step 2 blocking']);
    expect(detailEdit(D, d!)).not.toBeNull();
  });

  it('a blank name is refused (the field goes back to the stored name)', () => {
    expect(withLayerName(two(), L2, '   ')).toBeNull();
    expect(withLayerName(two(), L2, '')).toBeNull();
  });

  it('hide and show a layer', () => {
    const hidden = withLayerVisible(two(), L2, false);
    expect(hidden.layers.map((l) => l.visible)).toEqual([true, false]);
    expect(withLayerVisible(hidden, L2, true).layers.map((l) => l.visible)).toEqual([true, true]);
  });

  it('each row shows a Show box, a name field and a Draw on choice', () => {
    const html = tab(withLayerVisible(two(), L2, false));
    expect(input(html, 'Show Layer 1')).toMatch(/checked/);
    expect(input(html, 'Show Layer 2')).not.toMatch(/checked/);
    expect(input(html, 'Name of Layer 1')).toMatch(/value="Layer 1"/);
    expect(input(html, 'Name of Layer 2')).toMatch(/value="Layer 2"/);
    expect(input(html, 'Draw on Layer 1')).toMatch(/type="radio"/);
    expect(html).toContain('Add layer');
  });

  it('view only: every field is read-only or off, no Add layer', () => {
    const html = tab(two(), { edit: false });
    expect(input(html, 'Name of Layer 1')).toMatch(/readonly/i);
    expect(input(html, 'Show Layer 1')).toMatch(/disabled/);
    expect(input(html, 'Draw on Layer 1')).toMatch(/disabled/);
    expect(html).not.toContain('Add layer');
  });
});

describe('EZD-808 new shapes go on the active layer', () => {
  it('none picked: the first shown, unlocked layer', () => {
    expect(activeLayerFor(two(), null)).toBe(L1);
  });

  it('the picked layer while it is shown', () => {
    expect(activeLayerFor(two(), L2)).toBe(L2);
    const html = tab(two(), { active: L2 });
    expect(input(html, 'Draw on Layer 2')).toMatch(/checked/);
    expect(input(html, 'Draw on Layer 1')).not.toMatch(/checked/);
  });

  it('the picked layer hidden: back to the first shown layer, and it cannot be picked while hidden', () => {
    const d = withLayerVisible(two(), L2, false);
    expect(activeLayerFor(d, L2)).toBe(L1);
    expect(input(tab(d, { active: L2 }), 'Draw on Layer 2')).toMatch(/disabled/);
    expect(input(tab(d, { active: L2 }), 'Draw on Layer 1')).toMatch(/checked/);
  });

  it('the first layer hidden and none picked: the next shown layer', () => {
    expect(activeLayerFor(withLayerVisible(two(), L1, false), null)).toBe(L2);
  });

  it('a picked layer that is gone (another detail opened) falls back', () => {
    expect(activeLayerFor(start(), L2)).toBe(L1);
  });

  it('every layer hidden: no layer, nothing is drawn', () => {
    const d = withLayerVisible(withLayerVisible(two(), L1, false), L2, false);
    expect(activeLayerFor(d, L2)).toBeNull();
  });
});
