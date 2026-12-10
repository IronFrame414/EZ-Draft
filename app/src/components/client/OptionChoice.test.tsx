// EZD-1207 (AC-EZD-1207-1, -3, -4; S18 Option card "Selects one option; border + check badge, aria-pressed. Render
// switches to that option's client-ready render; if none, shows the option thumbnail with 'No rendering for this
// option'"; S18 Compare; board S18Client "Ceiling beams", "Choose one"; vault/build/assumptions/EZD-1207.md Settled rows
// "Option cards", "Swaps to that option's render", "Compare"): the server render of the option cards, the render card
// with option renders and the Compare sheet, in the real client catalog, English. Tapping in a real browser:
// app/e2e/option-choice.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { CompareSheet } from './CompareSheet';
import { OptionCards } from './OptionCards';
import { RenderGallery } from './RenderGallery';
import { gallerySlides, type ClientOptionGroup, type ClientRenderView, type OptionChoices } from './client-page-model';

const G = '70000000-0000-4000-8000-000000000001';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const C = '80000000-0000-4000-8000-00000000000c';
const opt = (optionId: string, label: string, name: string) => ({
  optionId,
  label,
  name,
  spec: null,
  thumb: `https://x.test/${label}-400.jpg`,
  src: `https://x.test/${label}-1600.jpg`,
});
const GROUP: ClientOptionGroup = {
  groupId: G,
  offerId: '90000000-0000-4000-8000-000000000001',
  name: 'Ceiling beams',
  chosen: null,
  options: [opt(A, 'A', 'Ridge only'), opt(B, 'B', 'Three beams'), opt(C, 'C', 'Coffered')],
};
const r = (id: string, designOptionId: string): ClientRenderView => ({
  id,
  code: 'K01',
  name: null,
  src: `https://x.test/${id}-1600.jpg`,
  thumb: `https://x.test/${id}-400.jpg`,
  before: null,
  designOptionId,
  cameraViewId: 'view-1',
  sitePhotoId: null,
});
// A and B have a render from view 1; C has none.
const RENDERS = [r('ra', A), r('rb', B)];

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      {node}
    </MessagesProvider>,
  );
const gallery = (choices: OptionChoices) =>
  wrap(<RenderGallery token="t" initial={RENDERS} groups={[GROUP]} choices={choices} />);
// The one slide the card holds (A and B share the angle), its image src.
const shownSrc = (html: string) => /data-testid="client-render-slide"[^>]*>[\s\S]*?src="([^"]+)"/.exec(html)?.[1];

describe('EZD-1207 option cards', () => {
  it('shows "Ceiling beams" and "Choose one", and marks the chosen card with aria-pressed and the check badge', () => {
    const html = wrap(<OptionCards groups={[GROUP]} choices={{ [G]: B }} />);
    expect(html).toContain('aria-label="Ceiling beams · Choose one"');
    expect(html).toContain('>Ceiling beams<');
    expect(html).toContain('>Choose one<');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="client-option-B"/);
    expect(html.match(/data-testid="client-option-check"/g)).toHaveLength(1);
    expect(html).not.toContain('disabled');
  });

  it('shows no choice before one is made, and the cards are read-only after approval', () => {
    const open = wrap(<OptionCards groups={[GROUP]} />);
    expect(open).not.toContain('aria-pressed="true"');
    expect(open).not.toContain('client-option-check');
    const locked = wrap(<OptionCards groups={[{ ...GROUP, chosen: A }]} locked />);
    expect(locked.match(/disabled=""/g)).toHaveLength(3);
    expect(locked).toMatch(/aria-pressed="true"[^>]*data-testid="client-option-A"/);
  });
});

describe('EZD-1207 render card follows the choice', () => {
  it('AC-EZD-1207-1: before a choice it shows A’s render; choosing B swaps it to B’s', () => {
    expect(shownSrc(gallery({}))).toBe('https://x.test/ra-1600.jpg');
    const html = gallery({ [G]: B });
    expect(shownSrc(html)).toBe('https://x.test/rb-1600.jpg');
    expect(html).not.toContain('ra-1600.jpg');
  });

  it('AC-EZD-1207-3: an option with no render shows its snapshot and "No rendering for this option"', () => {
    const html = gallery({ [G]: C });
    expect(html).toContain('No rendering for this option');
    expect(html).toContain('src="https://x.test/C-400.jpg"');
    expect(html).toContain('alt="Option C: Coffered"');
    expect(html).not.toContain('AI rendering');
  });

  it('shows Compare for a group of two or more options, and not without one', () => {
    expect(gallery({})).toContain('>Compare<');
    const plain = wrap(<RenderGallery token="t" initial={[{ ...r('rp', A), designOptionId: null }]} />);
    expect(plain).not.toContain('Compare');
  });
});

describe('EZD-1207 Compare sheet', () => {
  it('AC-EZD-1207-4: A, B and C side by side on one angle; C has no render there', () => {
    const slides = gallerySlides(RENDERS, [GROUP], {});
    const html = wrap(
      <CompareSheet
        renders={RENDERS}
        group={GROUP}
        current={slides[0]}
        chosen={B}
        locked={false}
        onClose={() => {}}
        onChoose={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Compare Ceiling beams"');
    expect(html).toContain('aria-label="Close"');
    expect(html).toMatch(/data-testid="client-compare-A" data-render-id="ra"/);
    expect(html).toMatch(/data-testid="client-compare-B" data-render-id="rb"/);
    expect(html).toContain('src="https://x.test/ra-1600.jpg"');
    expect(html).toContain('src="https://x.test/rb-1600.jpg"');
    expect(html).toContain('src="https://x.test/C-400.jpg"');
    expect(html.match(/No rendering for this option/g)).toHaveLength(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="client-compare-B"/);
    expect(html).toContain('Three beams');
  });
});
