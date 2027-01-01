// EZD-2133 (AC-EZD-2133-1, AC-EZD-2133-3; a11y audit 2026-12-11 A16): the extra-cost confirm, Place preview and New
// detail are drawn through the shared InlineDialog (its marker, a modal dialog), with the look they had (the same
// class, test id, name and, for New detail, the same <form>). The unit tests have no DOM: focus in, Escape, Tab and
// focus return are in e2e/ezd-2133-inline-dialogs.spec.ts, with the finish picker and Save view (which open on a
// press). The confirm's text is Q-0372's "This render is extra: $N on your next bill" (EZD-1714).
// AC-EZD-2133-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2133-inline-dialogs.spec.ts.
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NewDetailDialog } from '../editor/details/NewDetailDialog';
import { PlacePreview } from '../editor/details/PlacePreview';
import { createValueStore } from '../editor/shared/value-store';
import { INITIAL_SETUP, type RenderSetupState } from '../lazy/render-setup/angle';
import type { Generate, GenerateState } from '../lazy/render-setup/generate';
import { GenerateButton } from '../lazy/render-setup/GenerateButton';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';

const office = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const L = '00000000-0000-4000-8000-0000000000aa';
const D = '00000000-0000-4000-8000-000000000003';
const detail = (): DetailData =>
  newDetailData({
    number: 3,
    title: 'Floating shelf at range wall',
    scale: '3',
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  });

describe('EZD-2133 dialogs built on InlineDialog', () => {
  it('AC-EZD-2133-1 the extra-cost confirm is a modal alert dialog with the marker, named by its text', () => {
    const state: GenerateState = {
      tiers: {
        status: 'ready',
        list: [{ tier: 'photoreal', hasModel: true, outputSize: '4k', credits: 5 }],
      },
      picked: 'photoreal',
      quality: 'final',
      bundle: false,
      count: 1,
      result: { status: 'confirm', extraUsd: 5 },
    };
    const generate = {
      get: () => state,
      subscribe: () => () => {},
      confirmExtra: async () => {},
      cancelExtra: () => {},
    } as unknown as Generate;
    const html = office(
      <GenerateButton
        setup={createValueStore<RenderSetupState>(INITIAL_SETUP)}
        generate={generate}
      />,
    );
    const open = html.match(/<div[^>]*data-testid="render-extra"[^>]*>/)?.[0] ?? '';
    expect(open).toContain('data-inline-dialog=""');
    expect(open).toContain('role="alertdialog"');
    expect(open).toContain('aria-modal="true"');
    expect(open).toContain('aria-labelledby="render-extra-confirm"');
    expect(html).toMatch(
      /id="render-extra-confirm"[^>]*>This render is extra: \$5\.00 on your next bill</,
    );
    // Generate is not drawn under the confirm.
    expect(html).not.toContain('data-testid="render-generate"');
  });

  it('AC-EZD-2133-2 Place preview is a modal dialog with the marker, named by its title', () => {
    const html = office(
      <PlacePreview
        id={D}
        detail={detail()}
        details={[]}
        sheet="A5.0"
        setSize="24x36"
        canPlace
        onPlace={() => {}}
        onCancel={() => {}}
      />,
    );
    const open = html.match(/<div[^>]*data-testid="place-preview"[^>]*>/)?.[0] ?? '';
    expect(open).toContain('data-inline-dialog=""');
    expect(open).toContain('role="dialog"');
    expect(open).toContain('aria-modal="true"');
    const titleId = open.match(/aria-labelledby="([^"]*)"/)?.[1] ?? 'none';
    expect(html).toContain(`<h2 id="${titleId}"`);
    expect(html).toContain('Print preview</h2>');
  });

  it('AC-EZD-2133-2 New detail is still a form, now a modal dialog with the marker, named by its title', () => {
    const html = office(
      <NewDetailDialog scales={['1-1/2', '3', 'nts']} onCreate={() => {}} onCancel={() => {}} />,
    );
    const open = html.match(/<form[^>]*>/)?.[0] ?? '';
    expect(open).toContain('data-inline-dialog=""');
    expect(open).toContain('role="dialog"');
    expect(open).toContain('aria-modal="true"');
    expect(open).toContain('noValidate=""');
    const titleId = open.match(/aria-labelledby="([^"]*)"/)?.[1] ?? 'none';
    expect(html).toContain(`<h2 id="${titleId}"`);
    expect(html).toContain('New detail</h2>');
  });
});
