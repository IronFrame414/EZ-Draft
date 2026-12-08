// EZD-1405 (vault/build/assumptions/EZD-1405.md Settled "Detail bubbles": "A detail with an EZD-813 extrusion also
// shows its small orbit viewer read-only"; S10 Extrude to 3D "a simple 3D piece the crew can rotate"; EZD-813's worked
// example, a 10" x 1 3/4" profile extruded 48" is a 10 x 1 3/4 x 48 box): the field pack's 3D piece card as drawn
// (static markup: the unit project has no DOM; the tap is in e2e/field-pack-plan.spec.ts) and the scene it shows.
import { renderToStaticMarkup } from 'react-dom/server';
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createSolidView } from '../../editor/details/detail-solid';
import { MessagesProvider } from '../../lib/messages';
import type { Language } from '../../lib/messages/types';
import { catalogFor } from '../../server/messages/catalog';
import { DetailSolid } from './DetailSolid';

const SHELF = [
  {
    id: 'p',
    polygon: [
      { x: 0, y: 2 },
      { x: 10, y: 2 },
      { x: 10, y: 3.75 },
      { x: 0, y: 3.75 },
    ],
    length: 48,
  },
];

const html = (language: Language) =>
  renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <DetailSolid pieces={SHELF} />
    </MessagesProvider>,
  );

describe('EZD-1405 the detail view’s 3D piece', () => {
  it('the card: its name, the canvas and the hint, with nothing to type in or press (read only)', () => {
    const card = html('en');
    expect(card).toMatch(/<section[^>]*aria-label="3D piece"[^>]*data-testid="detail-solid"/);
    expect(card).toContain('data-testid="detail-solid-canvas"');
    expect(card).toContain('Drag to rotate');
    expect(card).not.toMatch(/<input|<textarea|<button|contenteditable/);
  });

  it('Spanish words', () => {
    expect(html('es')).toContain('Pieza 3D');
    expect(html('es')).toContain('Arrastra para girar');
  });

  it('the scene of pieces worked out on the server: the 10 x 1 3/4 x 48 box, and none once cleared', () => {
    const view = createSolidView();
    view.showPieces(SHELF);
    const size = new Box3().setFromObject(view.scene).getSize(new Vector3());
    expect([size.x, size.y, size.z]).toEqual([10, 1.75, 48]);
    view.showPieces([]);
    expect(new Box3().setFromObject(view.scene).isEmpty()).toBe(true);
    view.dispose();
  });
});
