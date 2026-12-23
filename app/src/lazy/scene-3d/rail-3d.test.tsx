// EZD-1008 (AC-EZD-1008-1 "Pressing Wall in 3D opens Plan with the Wall tool"; S07 Layout "Tool rail: standard rail
// plus the code Check button. Drawing tools switch to the Plan tab with that tool active"; 04 Tool rail "Shown on";
// vault/build/assumptions/EZD-1008.md Settled "Rail on 3D"): the 3D screen's use of the standard rail (rail-3d.ts), as
// markup and as its press rules (node environment). app/e2e/scene-3d-rail.spec.ts presses the tools in the browser.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { catalogFor } from '../../server/messages/catalog';
import { createSurfaceSetting } from '../../editor/ceiling/surface';
import { railToolsWithKeys } from '../../editor/help/rail-keys';
import { editorRail } from '../../editor/selection/selection-controller';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { DrawingRail, type RailScreen } from '../../editor/tools/DrawingRail';
import { RAIL_3D_TOOLS, rail3d } from './rail-3d';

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

// A stand-in for the 3D Measure (lazy/scene-3d/measure.ts MeasureTool3d's on/set).
function fakeMeasure(start = false) {
  let on = start;
  return { on: () => on, set: (v: boolean) => (on = v), subscribe: () => noop };
}

function on3d(measure = fakeMeasure()) {
  const page = createFeaturePage('3d');
  const pressed: string[] = [];
  page.viewPressed.add((v) => pressed.push(v));
  return { screen: rail3d(measure, page), page, pressed, measure };
}

// The rail's tools for a viewer: may edit, Edit model without the lock (paused), or view only (EZD-225).
function railFor(who: 'edit' | 'paused' | 'view', screen: RailScreen | null) {
  const spec = editorRail({
    editor: 'ready',
    canEdit: who === 'edit',
    canEditModel: who !== 'view',
    canvasFailed: false,
    controllerEnabled: true,
  })!;
  return render(
    <DrawingRail
      drawing={null}
      selection={null}
      rail={{ ...spec, tools: railToolsWithKeys(spec.tools, DEFAULT_BINDINGS) }}
      surface={createSurfaceSetting()}
      catalog={{ open: false, onToggle: noop }}
      check={{ shortcut: 'Shift+C', onRun: noop }}
      help={{ shortcut: '?', onOpen: noop }}
      detail={{ projectId: 'p1' }}
      reference={{ on: false, onToggle: noop }}
      bindings={DEFAULT_BINDINGS}
      screen={screen}
    />,
  );
}

describe('EZD-1008 the standard rail on the 3D tab', () => {
  it('lists the tools 04 Tool rail shows on 3D: Plan-and-3D tools and the every-tab ones', () => {
    expect([...RAIL_3D_TOOLS].sort()).toEqual(
      [
        'select',
        'move',
        'wall',
        'room-rect',
        'door',
        'window',
        'garage-door',
        'cased-opening', // EZD-3062: on Plan and 3D, as Garage door
        'cabinets',
        'countertops',
        'fixtures',
        'electrical',
        'ceiling',
        'catalog',
        'dimension',
        'measure',
        'assistant',
        'check',
        'help',
      ].sort(),
    );
  });

  it('on 3D the rail shows those tools and leaves out Text, Sketch, Revision cloud, Detail and Reference', () => {
    const shown = ids(railFor('edit', on3d().screen));
    for (const t of ['select', 'move', 'wall', 'room-rect', 'door', 'window', 'cabinets', 'countertops'])
      expect(shown).toContain(t);
    for (const t of ['fixtures', 'electrical', 'ceiling', 'catalog', 'dimension', 'measure', 'check', 'help'])
      expect(shown).toContain(t);
    for (const t of ['text', 'sketch', 'revision-cloud', 'detail-callout', 'reference'])
      expect(shown).not.toContain(t);
    // On Plan the same rail has them.
    const plan = ids(railFor('edit', null));
    for (const t of ['text', 'sketch', 'revision-cloud', 'detail-callout', 'reference']) expect(plan).toContain(t);
  });

  it('keeps Plan\'s hidden and paused states: view only has no drawing tools, no lock shows them paused', () => {
    const view = ids(railFor('view', on3d().screen));
    for (const t of ['wall', 'room-rect', 'door', 'window', 'move', 'dimension']) expect(view).not.toContain(t);
    expect(view).toContain('measure');
    const paused = railFor('paused', on3d().screen);
    expect(button(paused, 'wall')).toContain('data-rail-paused');
    expect(button(paused, 'measure')).not.toContain('data-rail-paused');
  });

  it('shows Select pressed, or Measure while the 3D Measure is on', () => {
    const off = railFor('edit', on3d().screen);
    expect(button(off, 'select')).toContain('aria-pressed="true"');
    expect(button(off, 'measure')).toContain('aria-pressed="false"');
    const on = railFor('edit', on3d(fakeMeasure(true)).screen);
    expect(button(on, 'measure')).toContain('aria-pressed="true"');
    expect(button(on, 'select')).toContain('aria-pressed="false"');
  });

  it('AC-EZD-1008-1: Wall on 3D opens Plan and lets the rail turn the tool on there', () => {
    const { screen, page, pressed } = on3d();
    expect(screen.onSelect('wall')).toBe(false);
    expect(page.view.get()).toBe('plan');
    expect(pressed).toEqual(['plan']);
  });

  it('every drawing tool and Ceiling open Plan the same way', () => {
    for (const t of ['move', 'room-rect', 'door', 'window', 'cabinets', 'fixtures', 'electrical', 'ceiling', 'dimension']) {
      const { screen, page } = on3d();
      expect(screen.onSelect(t)).toBe(false);
      expect(page.view.get()).toBe('plan');
    }
  });

  it('Measure and Select stay on 3D and turn the 3D Measure on and off', () => {
    const { screen, page, measure } = on3d();
    expect(screen.onSelect('measure')).toBe(true);
    expect(measure.on()).toBe(true);
    expect(screen.onSelect('measure')).toBe(true);
    expect(measure.on()).toBe(false);
    measure.set(true);
    expect(screen.onSelect('select')).toBe(true);
    expect(measure.on()).toBe(false);
    expect(page.view.get()).toBe('3d');
  });

  it('Catalog, Check, Help and the Assistant stay on 3D and do what they do on Plan', () => {
    for (const t of ['catalog', 'check', 'help', 'assistant']) {
      const { screen, page, pressed } = on3d();
      expect(screen.onSelect(t)).toBe(false);
      expect(page.view.get()).toBe('3d');
      expect(pressed).toEqual([]);
    }
  });
});
