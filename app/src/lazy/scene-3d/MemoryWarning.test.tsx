// EZD-1015 (AC-EZD-1015-1 "shows the warning"; S07 States "Error: ... show message and a lighter display mode";
// Validation "warn and offer lighter mode when memory is low"; Settled "What 'lighter mode' is": "a control switches
// back"): the 3D's warning, rendered in the real office catalog, English, over a scene of an empty model.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import { createContextGuard } from './memory';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { MemoryWarning } from './MemoryWarning';
import { createScene3d } from './scene';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

describe('EZD-1015 the 3D low-memory warning', () => {
  it('shows only in the lighter mode, with its message and Full detail', () => {
    const guard = createContextGuard();
    const scene = createScene3d({ store: createModelStore({ objects: new Map() }), memory: guard });
    expect(render(<MemoryWarning scene={scene} />)).toBe(render(<></>));
    guard.contextLost();
    const html = render(<MemoryWarning scene={scene} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-testid="scene-3d-memory"');
    expect(html).toContain(en['office.scene3d_layers.memory.warning']);
    expect(html).toContain(`>${en['office.scene3d_layers.memory.full_detail']}</button>`);
    scene.lighter.set(false);
    expect(render(<MemoryWarning scene={scene} />)).toBe(render(<></>));
    scene.dispose();
  });
});
