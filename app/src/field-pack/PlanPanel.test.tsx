// EZD-1405 (S17 Tab: Plan; Layout "layers button top right"; AC-EZD-1405-2): the Plan tab's frame: the drawing with
// the Layers button over it, and a pack stored before EZD-1405 (no drawing) saying so. Static markup.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { PlanPanel } from './PlanPanel';
import { DEFAULT_LAYERS } from './plan-layers';
import { fieldPlanData } from './plan/plan-drawing';
import { ROOM, seededStored } from './plan/test-model';

function render(p: Partial<Parameters<typeof PlanPanel>[0]>): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('field', 'en')}>
      <PlanPanel
        model={{ objects: seededStored(), finishNames: {}, plan: fieldPlanData(seededStored(), {}) }}
        room={ROOM}
        layers={DEFAULT_LAYERS}
        onToggle={() => {}}
        {...p}
      />
    </MessagesProvider>,
  );
}

describe('EZD-1405 Plan panel', () => {
  it('draws the plan with the Layers button', () => {
    const html = render({});
    expect(html).toContain('data-state="ready"');
    expect(html).toContain('data-testid="field-plan-svg"');
    expect(html).toContain('data-testid="layers-button"');
  });

  it('a pack stored before the drawing was sent says it has none', () => {
    const html = render({ model: undefined });
    expect(html).toContain('data-state="no-drawing"');
    expect(html).toContain('This field pack has no drawing. Ask the office to issue it again.');
  });
});
