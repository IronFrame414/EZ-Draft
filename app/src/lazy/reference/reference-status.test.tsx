// EZD-901b (board S11 status bar "Units inches · 1 unit = 1""; ticket "Loading layers {n} of {m}";
// vault/build/assumptions/EZD-901b.md Settled "Units readout"): the reference drawing's status bar items, rendered
// with the reference screen's own messages only (what the browser has once the reference module has loaded).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { screenSlice } from '../../server/messages/screen-messages';
import { notDrawnRows, ReferenceStatusItems } from './ReferenceStatusItems';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={screenSlice('reference')}>
      {ui}
    </MessagesProvider>,
  );

describe('EZD-901b reference status items', () => {
  const statusOf = (value: ReturnType<ReferenceStatusStore['get']>): ReferenceStatusStore => ({
    get: () => value,
    set: () => {},
    subscribe: () => () => {},
  });

  it('EZD-901b no reference, no items', () => {
    const html = render(<ReferenceStatusItems status={statusOf(null)} />);
    expect(html).not.toContain('data-status-item');
    expect(html).not.toContain('Units');
  });

  it('EZD-901b while layers load: "Loading layers 2 of 5" and the units', () => {
    const html = render(
      <ReferenceStatusItems status={statusOf({ units: 'inches', loading: { n: 2, m: 5 } })} />,
    );
    expect(html).toContain('Loading layers 2 of 5');
    expect(html).toContain('Units');
    expect(html).toContain('inches · 1 unit = 1&quot;');
  });

  it('EZD-901b loaded: the units only, in each unit the conversion writes', () => {
    const cases: Array<[string, string]> = [
      ['inches', 'inches · 1 unit = 1&quot;'],
      ['feet', 'feet · 1 unit = 1&#x27;'],
      ['millimeters', 'millimeters · 1 unit = 1 mm'],
      ['centimeters', 'centimeters · 1 unit = 1 cm'],
      ['meters', 'meters · 1 unit = 1 m'],
      ['unitless', 'unitless · 1 unit = 1&quot;'],
    ];
    for (const [units, text] of cases) {
      const html = render(<ReferenceStatusItems status={statusOf({ units, loading: null })} />);
      expect(html, units).toContain(text);
      expect(html, units).not.toContain('Loading layers');
    }
  });
});

// EZD-922a (R26 R16 "N entities of type X not drawn"; board S11 status bar "Not drawn 3 entities · 1 type";
// vault/build/assumptions/EZD-922a.md Settled "Not drawn readout"): the drawn version's not-read counts.
describe('EZD-922a Not drawn readout', () => {
  const loaded: ReferenceStatusStore = {
    get: () => ({ units: 'inches', loading: null }),
    set: () => {},
    subscribe: () => () => {},
  };

  it('AC-EZD-922a-5 the board\'s case: 3 entities of one type read "3 entities · 1 type"', () => {
    const html = render(<ReferenceStatusItems status={loaded} notRead={{ LEADER: 3 }} />);
    expect(html).toContain('data-testid="status-reference-not-drawn"');
    expect(html).toContain('Not drawn');
    expect(html).toContain('3 entities · 1 type');
    // The list opens on a press (EZD-219 popover), so it is not in the bar.
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('status-reference-not-drawn-row');
  });

  it('one entity and several types read in the singular and plural', () => {
    expect(render(<ReferenceStatusItems status={loaded} notRead={{ LEADER: 1 }} />)).toContain(
      '1 entity · 1 type',
    );
    expect(
      render(<ReferenceStatusItems status={loaded} notRead={{ LEADER: 2, MLINE: 5, TOLERANCE: 1 }} />),
    ).toContain('8 entities · 3 types');
  });

  it('hidden at 0 and without counts', () => {
    expect(render(<ReferenceStatusItems status={loaded} notRead={{}} />)).not.toContain('Not drawn');
    expect(render(<ReferenceStatusItems status={loaded} />)).not.toContain('Not drawn');
  });

  it('the popover rows: most first, then by type name', () => {
    expect(notDrawnRows({ MLINE: 2, LEADER: 5, ACAD_TABLE: 2 })).toEqual({
      rows: [
        { type: 'LEADER', count: 5 },
        { type: 'ACAD_TABLE', count: 2 },
        { type: 'MLINE', count: 2 },
      ],
      entities: 9,
      types: 3,
    });
    // Anything but a positive whole count is left out (the editor passes the list's counts as sent).
    expect(notDrawnRows({ A: 0, B: -1, C: 1.5, D: '2' as unknown as number })).toEqual({
      rows: [],
      entities: 0,
      types: 0,
    });
  });
});
