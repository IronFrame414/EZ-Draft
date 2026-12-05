// EZD-1616 (AC-EZD-1616-1 "Pressing P on the 3D tab opens the catalog drawer"; S09 Entry points "Left rail Catalog
// tool (P). The Catalog button (icon inventory_2) sits on the standard rail (Plan, 3D, Render tabs) between Ceiling and
// Dimension"; S09 Controls "Catalog rail button (P) | Opens/closes the catalog drawer. | Shortcut P. Pressed state while
// drawer open"; 04 Tool rail "Catalog | P | Plan, 3D, Render"; S05: P is the ceiling rail's Access panel key on the
// Ceiling and Both views). Markup and the feature's rules (node environment); app/e2e/catalog-rail.spec.ts presses P
// in the browser on the Plan and 3D tabs.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { DEFAULT_BINDINGS, commandForKey, shortcutCommand } from '../../lib/defaults/shortcuts';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { createSurfaceSetting, type PlanSurface } from '../ceiling/surface';
import { railToolsWithKeys } from '../help/rail-keys';
import { editorRail } from '../selection/selection-controller';
import { createFeaturePage } from '../shared/feature-page';
import { CATALOG_RAIL_TOOL, DrawingRail } from '../tools/DrawingRail';
import { catalogOn, feature, type CatalogOwn } from './catalog';
import { features } from './index.generated';
import type { EditorFeatureContext, FeatureReady } from './types';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );
const noop = () => {};
const ids = (html: string) => [...html.matchAll(/data-rail-tool="([a-z0-9-]+)"/g)].map((m) => m[1]!);
const button = (html: string, id: string) =>
  new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>`).exec(html)?.[0] ?? '';
const tooltip = (html: string, id: string) =>
  new RegExp(
    `<button[^>]*data-rail-tool="${id}"[^>]*>.*?</button><span[^>]*data-rail-tooltip[^>]*>(.*?)</span>`,
  ).exec(html)?.[1] ?? '';

const tools = (canEdit: boolean) =>
  railToolsWithKeys(
    editorRail({ editor: 'ready', canEdit, canvasFailed: false, controllerEnabled: true })!.tools,
    DEFAULT_BINDINGS,
  );

const rail = (catalog: { open: boolean; onToggle: () => void } | null, canEdit = true) =>
  render(
    <DrawingRail
      drawing={null}
      selection={null}
      rail={{ tools: tools(canEdit), disabled: false }}
      surface={createSurfaceSetting()}
      catalog={catalog}
      bindings={DEFAULT_BINDINGS}
    />,
  );

describe('EZD-1616 Catalog on the standard rail', () => {
  it('the Catalog button follows Ceiling on the rail, icon inventory_2, tooltip "Catalog" with key P', () => {
    const html = rail({ open: false, onToggle: noop });
    const shown = ids(html);
    expect(shown.indexOf('catalog')).toBe(shown.indexOf('ceiling') + 1);
    expect(CATALOG_RAIL_TOOL.icon).toBe('inventory_2');
    expect(tooltip(html, 'catalog')).toMatch(/^Catalog.*<kbd[^>]*>P<\/kbd>$/);
  });

  it('a view-only viewer has the Catalog button too (S09 Permissions "View catalog drawer: View projects")', () => {
    expect(ids(rail({ open: false, onToggle: noop }, false))).toContain('catalog');
  });

  it('shows pressed while the drawer is open, and not while it is closed', () => {
    expect(button(rail({ open: true, onToggle: noop }), 'catalog')).toContain('aria-pressed="true"');
    expect(button(rail({ open: false, onToggle: noop }), 'catalog')).toContain('aria-pressed="false"');
  });

  it('without the catalog there is no Catalog button', () => {
    expect(ids(rail(null))).not.toContain('catalog');
  });

  it('the company key map has Catalog P, shown on Plan, 3D and Render (04 Tool rail)', () => {
    expect(DEFAULT_BINDINGS.catalog).toBe('P');
    expect(shortcutCommand('catalog')?.views).toEqual(['plan', '3d', 'render']);
    const p = { key: 'p', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
    expect(commandForKey(DEFAULT_BINDINGS, p)).toBe('catalog');
  });

  it('is a listed feature, and loads the drawer with the catalog-drawer messages', () => {
    expect(features.map((f) => f.id)).toContain('catalog');
    expect(SCREEN_MESSAGES['catalog-drawer']).toEqual([
      'office.catalog.categories',
      'office.catalog.category.',
      'office.catalog.load_failed',
      'office.catalog_drawer.',
      // EZD-1602: a cabinet card drop inserts a cabinet library row.
      'office.cabinets.library.row.',
      // EZD-1606: the editor's drawer hosts the Add product card.
      'office.add_product.',
    ]);
  });
});

describe('EZD-1616 the Catalog key', () => {
  const page = createFeaturePage();
  const ctx = (o: {
    view?: 'plan' | '3d' | 'sheets' | 'render';
    surface?: PlanSurface;
    ready?: boolean;
    own?: CatalogOwn;
  }): EditorFeatureContext => {
    page.surface.setSurface(o.surface ?? 'floor');
    return {
      projectId: 'p1',
      tool: null,
      store: null,
      floors: undefined,
      mayEdit: true,
      defaults: null,
      canManageDefaults: false,
      page,
      ready: o.ready === false ? undefined : ({ bindings: DEFAULT_BINDINGS } as unknown as FeatureReady),
      shownView: o.view ?? 'plan',
      own: o.own === undefined ? undefined : new Map([['catalog', o.own]]),
    };
  };

  it('AC-EZD-1616-1: P works on the 3D tab, whatever the plan view', () => {
    expect(catalogOn(ctx({ view: '3d' }), true)).toBe(true);
    expect(catalogOn(ctx({ view: '3d', surface: 'ceiling' }), true)).toBe(true);
  });

  it('P works on the Plan tab floor view and on Render', () => {
    expect(catalogOn(ctx({ view: 'plan' }), true)).toBe(true);
    expect(catalogOn(ctx({ view: 'render' }), true)).toBe(true);
  });

  it('P is the Access panel key on the Ceiling and Both views, so it does not open the catalog there', () => {
    expect(catalogOn(ctx({ surface: 'ceiling' }), true)).toBe(false);
    expect(catalogOn(ctx({ surface: 'both' }), true)).toBe(false);
  });

  it('P does nothing on Sheets (04 "Shown on Plan, 3D, Render") or before the editor is open', () => {
    expect(catalogOn(ctx({ view: 'sheets' }), true)).toBe(false);
    expect(catalogOn(ctx({ view: 'sheets' }))).toBe(false);
    // The drawer itself shows on the Ceiling view too (opened by the button there).
    expect(catalogOn(ctx({ surface: 'ceiling' }))).toBe(true);
    expect(catalogOn(ctx({ ready: false }), true)).toBe(false);
  });

  const own = (open: boolean): CatalogOwn => [open, noop];

  it('the rail gets the drawer state from the feature, and no button before the editor is open', () => {
    expect(feature.railProps!(ctx({ own: own(true) })).catalog?.open).toBe(true);
    expect(feature.railProps!(ctx({ own: own(false) })).catalog?.open).toBe(false);
    expect(feature.railProps!(ctx({ ready: false, own: own(false) })).catalog).toBeNull();
  });

  // A slot part draws unless it is null, undefined or false (shared/feature-slots.tsx).
  const drawn = (n: unknown) => n !== null && n !== undefined && n !== false;

  it('the drawer and its status items draw only while open, on Plan and 3D, not on Sheets', () => {
    const part = feature.canvasItems![0]!.part;
    const status = feature.statusStartItems![0]!.part;
    expect(drawn(part(ctx({ own: own(false) })))).toBe(false);
    expect(drawn(part(ctx({ own: own(true) })))).toBe(true);
    expect(drawn(part(ctx({ view: '3d', own: own(true) })))).toBe(true);
    expect(drawn(part(ctx({ view: 'sheets', own: own(true) })))).toBe(false);
    expect(drawn(status(ctx({ own: own(false) })))).toBe(false);
    expect(drawn(status(ctx({ own: own(true) })))).toBe(true);
  });
});
