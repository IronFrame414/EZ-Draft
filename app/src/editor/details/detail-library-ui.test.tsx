// EZD-814 (S10 Decision 10 "Copy saved detail"; S10 Tab: Library "copy a saved detail into the job"; S10 "Save to
// company library"; S10 Decision 9 Edit catalog; vault/build/assumptions/EZD-814.md Settled "Library copy", "Save to
// company library"): the Copy saved detail tile's library select and the Library tab's copy and save controls.
// Expected text: the spec's ("Copy saved detail", "Company library", "Save to company library") and the wording rows
// of vault/build/assumptions/EZD-814.md.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { newDetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { textOf } from '../../../test-harness/projects-markup';
import { NewDetailDialog } from './NewDetailDialog';
import { DetailLeftPanel } from './DetailLeftPanel';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const text = (html: string) => textOf(html).replace(/\s+/g, ' ').trim();

const LIBRARY = [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Shower curb', scale: '1-1/2' },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Tile threshold', scale: '3' },
];

const detail = newDetailData({
  number: 1,
  title: 'Hood framing',
  scale: '1-1/2',
  start: 'blank',
  layerId: '33333333-3333-4333-8333-333333333333',
  layerName: 'Layer 1',
});

const panel = (o: { onCopy?: (id: string) => void; onSaveToLibrary?: () => void }) =>
  render(
    <DetailLeftPanel
      tab="library"
      onTab={() => {}}
      detail={detail}
      details={[{ id: '44444444-4444-4444-8444-444444444444', data: detail }]}
      library={LIBRARY}
      currentId="44444444-4444-4444-8444-444444444444"
      onOpen={() => {}}
      role="cut"
      onRole={() => {}}
      hatch={{ pattern: 'wood', libraryHatchId: null }}
      onHatch={() => {}}
      {...o}
    />,
  );

describe('EZD-814 Copy saved detail tile', () => {
  it('with Copy saved detail chosen, a Saved detail select lists the company library', () => {
    const html = render(
      <NewDetailDialog
        scales={['1-1/2', '3']}
        initialStart="copy"
        library={LIBRARY}
        onCreate={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(html).toContain('data-testid="new-detail-saved"');
    const all = text(html);
    for (const w of ['Saved detail', 'Choose a saved detail', 'Shower curb', 'Tile threshold'])
      expect(all).toContain(w);
  });

  it('an empty library says so', () => {
    const html = render(
      <NewDetailDialog
        scales={['1-1/2']}
        initialStart="copy"
        onCreate={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(text(html)).toContain('No saved details yet');
  });

  it('other starts show no Saved detail select', () => {
    const html = render(
      <NewDetailDialog
        scales={['1-1/2']}
        library={LIBRARY}
        onCreate={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(html).not.toContain('data-testid="new-detail-saved"');
  });
});

describe('EZD-814 Library tab', () => {
  it('with editing on, each Company library row copies into the job', () => {
    const html = panel({ onCopy: () => {} });
    expect(html.match(/data-testid="detail-library-copy"/g)?.length).toBe(2);
    expect(html).toContain('aria-label="Copy Shower curb into this job"');
  });

  it('view only: library rows are listed, not copy buttons', () => {
    const html = panel({});
    expect(html).not.toContain('detail-library-copy');
    expect(text(html)).toContain('Shower curb');
  });

  it('Save to company library shows only with Edit catalog (S10 Decision 9)', () => {
    expect(text(panel({ onSaveToLibrary: () => {} }))).toContain('Save to company library');
    expect(text(panel({}))).not.toContain('Save to company library');
  });
});
