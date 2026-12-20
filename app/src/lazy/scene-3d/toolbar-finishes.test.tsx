// EZD-3072 (AC-EZD-3072-3 "The Finishes toggle is a labeled button with a pressed state and a visible focus ring, and
// X-ray still works"; 2.5D build spec "3D view": "Selections and colors show only when the user turns on finishes";
// vault/build/assumptions/EZD-3072.md): the 3D display group, rendered in the real office catalog, English. The
// pressed state after a click and the ring on keyboard focus are in e2e/scene-3d-section.spec.ts; the ring is the
// one the Projects search box has (EZD-2135: 2px solid var(--ez-cobalt), offset 2px).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { createScene3d } from './scene';
import { Toolbar3d } from './Toolbar3d';

const here = path.dirname(fileURLToPath(import.meta.url));

const render = () => {
  const scene = createScene3d({ store: createModelStore({ objects: new Map() }) });
  const html = renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <Toolbar3d scene={scene} />
    </MessagesProvider>,
  );
  scene.dispose();
  return html;
};

describe('EZD-3072 the Finishes toggle on the 3D display group', () => {
  it('is a labeled toggle button in the display group after the three styles, not pressed at first', () => {
    const html = render();
    expect(en['office.scene3d.finishes']).toBe('Finishes');
    const group = html.slice(html.indexOf('data-testid="scene-3d-display"'));
    const button = group.match(
      /<button[^>]*data-testid="scene-3d-finishes"[^>]*>([^<]*)<\/button>/,
    );
    expect(button).not.toBeNull();
    expect(button![0]).toContain('type="button"');
    expect(button![0]).toContain('aria-pressed="false"');
    expect(button![1]).toBe('Finishes');
    // Shaded, Lines and X-ray are still there, before it.
    const order = ['shaded', 'lines', 'xray', 'finishes'].map((m) =>
      group.indexOf(m === 'finishes' ? 'scene-3d-finishes' : `scene-3d-display-${m}`),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('the toolbar buttons have a visible keyboard focus ring', () => {
    const css = readFileSync(path.join(here, 'Toolbar3d.module.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const rule = css.match(/\.tool:focus-visible\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    const decls = rule![1]!
      .split(';')
      .map((d) => d.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    expect(decls).toEqual(['outline: 2px solid var(--ez-cobalt)', 'outline-offset: 2px']);
  });

  it('the pressed toggle is drawn as the pressed display style is (cobalt tint)', () => {
    const css = readFileSync(path.join(here, 'Toolbar3d.module.css'), 'utf8');
    expect(css).toMatch(
      /\.tool\[aria-pressed='true'\]\s*\{[^}]*background: var\(--ez-cobalt-tint\)/,
    );
  });
});
