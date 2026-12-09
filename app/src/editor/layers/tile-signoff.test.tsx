// EZD-734 (AC-EZD-734-1, -2; vault/build/assumptions/EZD-734.md Settled "Where who signed and when shows": "in the tile
// layout panel (EZD-733). Text: "Tile layout signed off by {name} · {Mon D, YYYY}", or "Tile layout changed since
// sign-off", or nothing before any sign-off"): the line under the room's floor tile fields and the wall tile bar. Markup through
// renderToStaticMarkup in the real office catalog, English (as room-photos.test.tsx).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { TileSignoff } from '../../lib/sheets/tile-signoff';
import { catalogFor } from '../../server/messages/catalog';
import { TileSignoffNote } from '../shared/tile-signoff';

const html = (signoff: TileSignoff | null) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <TileSignoffNote signoff={signoff} testId="room-floor-tile-signoff" />
    </MessagesProvider>,
  );

const SIGNED: TileSignoff = {
  printedName: 'Jo Hendricks',
  approvedAt: '2026-12-09T15:00:00.000Z',
  timeZone: 'America/Chicago',
  changed: false,
};

describe('EZD-734 tile layout panel: the sign-off line', () => {
  it('AC-EZD-734-1 shows who signed off and when', () => {
    const line = elements(html(SIGNED), 'room-floor-tile-signoff');
    expect(line).toHaveLength(1);
    expect(textOf(line[0].inner)).toBe('Tile layout signed off by Jo Hendricks · Dec 9, 2026');
  });

  it('AC-EZD-734-2 a changed layout shows it needs a new sign-off', () => {
    const line = elements(html({ ...SIGNED, changed: true }), 'room-floor-tile-signoff');
    expect(textOf(line[0].inner)).toBe('Tile layout changed since sign-off');
  });

  it('shows nothing before any sign-off', () => {
    expect(elements(html(null), 'room-floor-tile-signoff')).toHaveLength(0);
  });
});
