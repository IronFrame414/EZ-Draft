// EZD-723 (S13 Data shown "Output readout | Inspector | 'PDF, 1 file per set'. ... A Download one page at a time option
// is also offered (Round 25)"; board S13Sheets inspector "Output  1 PDF per set · One page at a time"; assumptions
// EZD-723 Settled "Where the choice is ... Default follows the profile's file split"): the permit set's Output row in
// the Sheets inspector, between the checklist and the revision log. The choice in force is plain and pressed, the
// other a link; with no choice made the profile's split is in force; before the default is read (or without Export,
// when it cannot be) there is no row; the client set has none. Picking is e2e (app/e2e/download-one-page.spec.ts).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outputChoice } from '../../components/shell/export-actions';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import sheetsSlice from '../../lib/messages/screens/sheets-screen.messages';
import { createSheetsScreen } from './sheets-screen-store';
import { OutputSettings } from './OutputSettings';
import { SheetsInspector } from './SheetsInspector';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  ).replace(/&#x27;/g, "'");

const PROJECT = '00000000-0000-4000-8000-000000000723';
const screenOf = () => createSheetsScreen(PROJECT, vi.fn(async () => new Response('{}', { status: 404 })));
const noFetch = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;

describe('EZD-723 Output row', () => {
  afterEach(() => outputChoice.reset());

  it('draws no row before the default is read', () => {
    expect(html(<OutputSettings screen={screenOf()} fetchFn={noFetch} />)).not.toContain('sheets-output');
  });

  it('with the profile split "set": "Output", 1 PDF per set in force, One page at a time a link', () => {
    outputChoice.setDefault(PROJECT, 'set');
    const out = html(<OutputSettings screen={screenOf()} fetchFn={noFetch} />);
    expect(out).toContain('data-testid="sheets-output"');
    expect(out).toContain('>Output<');
    expect(out).toMatch(/aria-pressed="true" data-output="set">1 PDF per set</);
    expect(out).toMatch(/aria-pressed="false" data-output="sheet">One page at a time</);
    expect(out.indexOf('1 PDF per set')).toBeLessThan(out.indexOf('One page at a time'));
  });

  it('the choice wins over the profile split', () => {
    outputChoice.setDefault(PROJECT, 'set');
    outputChoice.choose(PROJECT, 'sheet');
    const out = html(<OutputSettings screen={screenOf()} fetchFn={noFetch} />);
    expect(out).toMatch(/aria-pressed="true" data-output="sheet">One page at a time</);
    expect(out).toMatch(/aria-pressed="false" data-output="set">1 PDF per set</);
  });

  it('a per-sheet profile puts One page at a time in force', () => {
    outputChoice.setDefault(PROJECT, 'sheet');
    expect(html(<OutputSettings screen={screenOf()} fetchFn={noFetch} />)).toMatch(
      /aria-pressed="true" data-output="sheet">One page at a time</,
    );
  });

  it('the client set has no Output row', () => {
    outputChoice.setDefault(PROJECT, 'set');
    const screen = screenOf();
    screen.chooseSet('client');
    expect(screen.get().kind).toBe('client');
    expect(html(<OutputSettings screen={screen} fetchFn={noFetch} />)).not.toContain('sheets-output');
  });

  it('sits in the inspector before the revision log', () => {
    outputChoice.setDefault(PROJECT, 'set');
    const screen = screenOf();
    const out = html(<SheetsInspector screen={screen} reviewing={false} onReview={() => {}} />);
    expect(out).toContain('data-testid="sheets-output"');
  });

  it('its words come with the Sheets screen slice', () => {
    expect(sheetsSlice['office.sheets.output.label']).toBe('Output');
    expect(sheetsSlice['office.sheets.output.set']).toBe('1 PDF per set');
    expect(sheetsSlice['office.sheets.output.sheet']).toBe('One page at a time');
  });
});
