// EZD-3071 AC-EZD-3071-4 ("The tool is a labeled rail button with a keyboard path"; 2.5D build spec "Tools by view",
// 3D "Select, and place on a face"; vault/build/assumptions/EZD-3071.md): the 3D rail's place on a face button, as
// markup and as its press rules (node environment). app/e2e/scene-3d-place-device.spec.ts presses it with the
// keyboard in the browser.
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
import { rail3d } from './rail-3d';
import { createPlaceTool3d, PLACE_ON_FACE_TOOL_ID } from './place-tool-3d';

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

function fakeMeasure(start = false) {
  let on = start;
  return { on: () => on, set: (v: boolean) => (on = v) };
}

function on3d() {
  const measure = fakeMeasure();
  const place = createPlaceTool3d();
  const page = createFeaturePage('3d');
  return { measure, place, page, screen: () => rail3d(measure, page, place) };
}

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

describe('EZD-3071 the 3D rail\'s place on a face button', () => {
  it('AC-EZD-3071-4: is a labeled rail button on 3D, shown where Wall is and paused where Wall is', () => {
    const edit = railFor('edit', on3d().screen());
    const b = button(edit, PLACE_ON_FACE_TOOL_ID);
    // A native button (Tab reaches it, Enter and Space press it) with its spoken name.
    expect(b).toContain('<button type="button"');
    expect(b).toContain('aria-label="Place device on wall"');
    expect(b).not.toContain('tabindex="-1"');
    expect(b).not.toContain('disabled');
    expect(b).toContain('aria-pressed="false"');
    // Its key, as every rail tool has one (EZD-1708), shown in its tooltip.
    expect(b).toContain('aria-keyshortcuts="Shift+E"');
    expect(edit).toMatch(/Place device on wall<kbd[^>]*>Shift\+E<\/kbd>/);
    // Paused with Wall for Edit model without the lock; not there for view only, as Wall is not; not on Plan.
    expect(button(railFor('paused', on3d().screen()), PLACE_ON_FACE_TOOL_ID)).toContain('data-rail-paused');
    expect(ids(railFor('view', on3d().screen()))).not.toContain(PLACE_ON_FACE_TOOL_ID);
    expect(ids(railFor('edit', null))).not.toContain(PLACE_ON_FACE_TOOL_ID);
  });

  it('a press turns the tool on and shows it pressed; a second press, Select or Measure turns it off', () => {
    const r = on3d();
    expect(r.screen().onSelect(PLACE_ON_FACE_TOOL_ID)).toBe(true);
    expect(r.place.on()).toBe(true);
    expect(r.page.view.get()).toBe('3d');
    const html = railFor('edit', r.screen());
    expect(button(html, PLACE_ON_FACE_TOOL_ID)).toContain('aria-pressed="true"');
    expect(button(html, 'select')).toContain('aria-pressed="false"');
    expect(r.screen().onSelect(PLACE_ON_FACE_TOOL_ID)).toBe(true);
    expect(r.place.on()).toBe(false);
    r.screen().onSelect(PLACE_ON_FACE_TOOL_ID);
    r.screen().onSelect('select');
    expect(r.place.on()).toBe(false);
    r.screen().onSelect(PLACE_ON_FACE_TOOL_ID);
    r.screen().onSelect('measure');
    expect(r.place.on()).toBe(false);
    expect(r.measure.on()).toBe(true);
    // And back: the tool turns Measure off.
    r.screen().onSelect(PLACE_ON_FACE_TOOL_ID);
    expect(r.measure.on()).toBe(false);
    expect(r.place.on()).toBe(true);
  });
});
