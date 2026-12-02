// EZD-904 (S11 Controls, left panel; board S11 left panel; AC-EZD-904-1 "Hiding a layer dims its row";
// vault/build/assumptions/EZD-904.md Settled "Which tabs and rows now", "Layer list", "Options and opacity"): the
// reference panel and the status items in reference mode, rendered with the reference screen's messages and the left
// panel's eye labels (what the browser has once the reference module is in).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { createModelStore } from '../../editor/model/model-store';
import { baseObjects } from '../../editor/tools/test-utils/fixtures';
import { ReferenceFileRow, ReferencePanel } from './ReferencePanel';
import { ReferenceStatusItems } from './ReferenceStatusItems';
import { createReferenceView } from './reference-view';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const FILES = [
  { name: 'A-WALL', color: '#ffffff', visible: true, count: 9 },
  { name: 'A-DOOR', color: '#00ff00', visible: true, count: 2 },
  { name: 'A-FURN', color: '#808080', visible: true, count: 38, converted: true },
];

function rowOf(html: string, name: string): string {
  const start = html.indexOf(`data-testid="reference-layer-${name}"`);
  expect(start, name).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf('<div', start), html.indexOf('</div>', start));
}

describe('EZD-904 reference panel', () => {
  it('EZD-904 tabs Layers and Files; This project with the EZ model and its object count; DXF layers in file order', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', FILES);
    const store = createModelStore({ objects: baseObjects() });
    const html = render(<ReferencePanel view={view} store={store} />);
    expect(html).toContain('>Layers<');
    expect(html).toContain('>Files<');
    expect(html).not.toContain('>Markup<');
    expect(html).toContain('This project');
    expect(html).toContain('EZ model');
    expect(html).toContain(`data-testid="reference-model-count">${store.getState().objects.size}<`);
    expect(html).toContain('DXF layers');
    expect(html).toContain('3 · 3 shown');
    const order = ['A-WALL', 'A-DOOR', 'A-FURN'].map((n) => html.indexOf(`reference-layer-${n}"`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(rowOf(html, 'A-WALL')).toContain('>9<');
    expect(rowOf(html, 'A-FURN')).toContain('Converted');
    expect(rowOf(html, 'A-FURN')).not.toContain('>38<');
    // The opacity slider at the board's 60%, 10 to 100 in steps of 5.
    expect(html).toContain('min="10"');
    expect(html).toContain('max="100"');
    expect(html).toContain('step="5"');
    expect(html).toContain('>60%<');
  });

  it('EZD-904 AC-1: a hidden layer row is dimmed with visibility_off; the header counts it out', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', FILES);
    view.setEye('A-DOOR', false);
    const html = render(<ReferencePanel view={view} store={null} />);
    const row = rowOf(html, 'A-DOOR');
    expect(row).toContain('data-visible="false"');
    expect(row).toContain('#ez-icon-visibility_off"');
    expect(row).toContain('aria-label="Show A-DOOR"');
    expect(rowOf(html, 'A-WALL')).toContain('#ez-icon-visibility"');
    expect(rowOf(html, 'A-WALL')).not.toContain('data-visible="false"');
    expect(html).toContain('3 · 2 shown');
  });

  it('EZD-904 the swatch shows the drawn colour; a selected layer shows its action box', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', FILES);
    view.select('A-FURN');
    const html = render(<ReferencePanel view={view} store={null} />);
    // ACI 3 green at its readable shade (reference-color.test.ts: 0.65509 × 255 = 167, so #00a700).
    expect(rowOf(html, 'A-DOOR')).toContain('data-color="#00a700"');
    expect(html).toContain('data-testid="reference-action-box"');
    expect(html).toContain('A-FURN · 38 objects');
    expect(html).toContain('data-testid="reference-options"');
  });

  it('EZD-904 past 50 layers the list is virtualized', () => {
    const view = createReferenceView();
    view.setFiles(
      'r1',
      null,
      Array.from({ length: 300 }, (_, i) => ({
        name: `L-${i}`,
        color: '#000000',
        visible: true,
        count: 1,
      })),
    );
    const html = render(<ReferencePanel view={view} store={null} />);
    expect(html).toContain('data-virtual="true"');
    expect(html).toContain('reference-layer-L-0"');
    expect(html).not.toContain('reference-layer-L-299"');
  });

  it('EZD-904 in reference mode the status bar adds File and Layers', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101_FloorPlan_RevC.dxf', FILES);
    view.setEye('A-WALL', false);
    const status: ReferenceStatusStore = {
      get: () => ({ units: 'inches', loading: null }),
      set: () => {},
      subscribe: () => () => {},
    };
    const html = render(<ReferenceStatusItems status={status} view={view} />);
    expect(html).toContain('File');
    expect(html).toContain('A-101_FloorPlan_RevC.dxf');
    expect(html).toContain('3 · 2 shown · 1 converted');
    expect(html.indexOf('A-101_FloorPlan_RevC.dxf')).toBeLessThan(html.indexOf('Units'));
    expect(html.indexOf('Units')).toBeLessThan(html.indexOf('3 · 2 shown'));
    const plain = render(<ReferenceStatusItems status={status} />);
    expect(plain).not.toContain('A-101_FloorPlan_RevC.dxf');
    expect(plain).not.toContain('shown');
  });
});

// EZD-921 (S11 Decisions 9 "Architect versions are labeled "Arch rev" plus the architect's letter ... so they never
// read like permit "Rev N""; vault/build/assumptions/EZD-921.md Settled "One label" Files tab row "{file name} · Arch
// rev {X} · {received date}", "A row with a null letter shows no revision text"; proposed AC-3 "no app text ... matches
// "Rev C" without "Arch " before it").
describe('EZD-921 Files tab row', () => {
  const text = (html: string) => html.replace(/<[^>]*>/g, '');

  it('reads "{file name} · Arch rev C · {received date}" from the reference view', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', FILES, { revLabel: 'C', receivedAt: '2026-11-21T15:00:00Z' });
    const html = render(<ReferenceFileRow state={view.get()} timeZone="UTC" />);
    expect(text(html)).toBe('A-101.dxf · Arch rev C · Nov 21, 2026');
    expect(text(html)).not.toMatch(/(?<!Arch )Rev C/);
  });

  it('a reference with no letter shows no revision text', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', FILES, { revLabel: null, receivedAt: '2026-11-21T15:00:00Z' });
    const html = render(<ReferenceFileRow state={view.get()} timeZone="UTC" />);
    expect(text(html)).toBe('A-101.dxf · Nov 21, 2026');
    expect(text(html)).not.toMatch(/rev/i);
  });

  it('the panel itself shows no "Rev {X}" text without "Arch " before it', () => {
    const view = createReferenceView();
    view.setFiles('r1', 'A-101.dxf', FILES, { revLabel: 'C', receivedAt: '2026-11-21T15:00:00Z' });
    expect(text(render(<ReferencePanel view={view} store={null} />))).not.toMatch(/(?<!Arch )Rev [A-Z0-9]/);
  });
});
