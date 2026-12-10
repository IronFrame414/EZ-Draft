// EZD-1206 (S18 "Option group ... with A/B/C cards"; S18 Controls "Option card ... shows the option thumbnail";
// vault/build/assumptions/EZD-1206.md Settled "The client page shows the 400 px snapshot as the option thumbnail"): the
// client page's option cards, in the real client catalog, English. No cost is shown (none is sent).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { OptionCards } from './OptionCards';

const G = '70000000-0000-4000-8000-000000000001';

const html = renderToStaticMarkup(
  <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
    <OptionCards
      groups={[
        {
          groupId: G,
          // EZD-1207: each group carries its option_group offer id.
          offerId: '90000000-0000-4000-8000-000000000001',
          name: 'Ceiling beams',
          chosen: null,
          options: [
            { optionId: 'a', label: 'A', name: 'Box beams', spec: '6 beams · 24" o.c.', thumb: 'https://x.test/a-400.jpg', src: null },
            { optionId: 'b', label: 'B', name: 'Solid beams', spec: null, thumb: 'https://x.test/b-400.jpg', src: null },
            { optionId: 'c', label: 'C', name: 'Faux beams', spec: null, thumb: null, src: null },
          ],
        },
      ]}
    />
  </MessagesProvider>,
);

describe('EZD-1206 client option cards', () => {
  it('shows the group name and one card per option with its 400 px picture, letter, name and spec line', () => {
    expect(html).toContain('Ceiling beams');
    expect(html).toContain('data-testid="client-option-A"');
    expect(html).toContain('data-testid="client-option-B"');
    expect(html).toContain('data-testid="client-option-C"');
    expect(html).toContain('src="https://x.test/a-400.jpg"');
    expect(html).toContain('alt="Option A: Box beams"');
    expect(html).toContain('6 beams · 24&quot; o.c.');
    // C's picture could not be signed: a blank frame, no broken image.
    expect(html.match(/<img/g)).toHaveLength(2);
    expect(html).not.toContain('$');
  });

  it('shows nothing with no groups', () => {
    expect(
      renderToStaticMarkup(
        <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
          <OptionCards groups={[]} />
        </MessagesProvider>,
      ),
    ).not.toContain('client-option-group');
  });
});
