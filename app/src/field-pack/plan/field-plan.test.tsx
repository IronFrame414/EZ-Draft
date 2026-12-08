// EZD-1405 (AC-EZD-1405-1 "Tapping a detail bubble opens the detail read-only"; AC-EZD-1405-2 "The room plan shows its
// dimensions, and each layer toggle hides its objects"; S17 Tab: Plan "elevations, selected finishes, detail
// callouts"; Controls "Zoom + / −"; vault/build/assumptions/EZD-1405.md Settled rows and wording). The Plan tab as
// drawn (static markup, as the other field pack component tests; the taps are in e2e/field-pack-plan.spec.ts).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { planViewsModule } from '../LazyPart';
import { DEFAULT_LAYERS } from '../plan-layers';
import type { StoredObject } from '@ezdraft/geometry';
import { FieldPlan, type FieldPlanProps } from './FieldPlan';
import { fieldPlanData } from './plan-drawing';
import { DETAIL, DEMO_WALL, EXISTING_WALL, FLOOR_TILE, ROOM, seededStored } from './test-model';

const objects = seededStored();

type RenderProps = Partial<Omit<FieldPlanProps, 'plan'>> & {
  objects?: readonly StoredObject[];
  finishNames?: Record<string, string>;
};

function render(p: RenderProps = {}, language: 'en' | 'es' = 'en'): string {
  const { objects: o = objects, finishNames = {}, ...rest } = p;
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <FieldPlan plan={fieldPlanData(o, finishNames)} room={ROOM} layers={DEFAULT_LAYERS} {...rest} />
    </MessagesProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

// The opened detail's code loads on the first tap (LazyPart.tsx); here it is loaded before the markup is drawn.
beforeAll(() => planViewsModule.load());

describe('EZD-1405 Plan tab', () => {
  it('AC-EZD-1405-2: draws the room plan with its dimensions and zoom buttons', () => {
    const html = render();
    expect(html).toContain('data-testid="field-plan-svg"');
    expect(text(html)).toContain(`12' 6"`);
    expect(text(html)).toContain(`10' 6"`);
    expect(html).toContain('aria-label="Zoom in"');
    expect(html).toContain('aria-label="Zoom out"');
  });

  it('AC-EZD-1405-2: a layer switched off draws none of its objects', () => {
    const noDims = render({ layers: new Set(['existing', 'new', 'electrical']) });
    expect(text(noDims)).not.toContain(`12' 6"`);
    expect(render()).not.toContain(`data-object-id="${DEMO_WALL}"`);
    expect(render({ layers: new Set([...DEFAULT_LAYERS, 'demo']) })).toContain(`data-object-id="${DEMO_WALL}"`);
    expect(render()).toContain(`data-object-id="${EXISTING_WALL}"`);
    expect(render({ layers: new Set(['new']) })).not.toContain(`data-object-id="${EXISTING_WALL}"`);
  });

  it('AC-EZD-1405-1: the detail bubble is a button that names its detail', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`role="button"[^>]*aria-label="Detail 3"[^>]*data-detail-id="${DETAIL}"`));
    expect(html).not.toContain('data-testid="detail-view"');
  });

  it('AC-EZD-1405-1: an opened detail is read only: its number and title, the drawing, Close, nothing to edit', () => {
    const html = render({ initialDetail: DETAIL });
    const view = html.slice(html.indexOf('data-testid="detail-view"') - 200);
    expect(view).toMatch(/role="dialog"[^>]*aria-label="Detail 3"[^>]*data-testid="detail-view" data-readonly="true"/);
    expect(text(view)).toContain('Detail 3');
    expect(text(view)).toContain('Sink base blocking');
    expect(view).toContain('data-testid="detail-svg"');
    expect(view).toContain('aria-label="Close"');
    expect(view).not.toMatch(/<input|<textarea|contenteditable/);
  });

  it('lists the elevations and the selected finishes, with no prices', () => {
    const html = render({ finishNames: { [FLOOR_TILE]: 'Porcelain 12x24, Ash' } });
    expect(text(html)).toContain('Elevations');
    expect(text(html)).toContain('Finishes');
    expect(text(html)).toContain('Floor Porcelain 12x24, Ash');
    expect(text(html)).not.toMatch(/\$\d/);
  });

  it('says when no finish is selected', () => {
    const bare = objects.map((o) =>
      o.id === ROOM
        ? { ...o, data: { ...(o.data as object), attributes: { ...(o.data as { attributes: object }).attributes, floorFinish: '', floorFinishItemId: null } } }
        : o,
    );
    expect(text(render({ objects: bare }))).toContain('No finishes selected');
  });

  it('All fits the whole floor; the plan of a pack with no objects says so', () => {
    expect(render({ room: null })).toContain('data-testid="field-plan-svg"');
    expect(render({ objects: [], room: null })).toContain('This field pack has no drawing.');
  });

  it('Spanish: the words are the Spanish ones', () => {
    const html = render({ initialDetail: DETAIL }, 'es');
    expect(text(html)).toContain('Elevaciones');
    expect(text(html)).toContain('Acabados');
    expect(text(html)).toContain('Detalle 3');
    expect(html).toContain('aria-label="Cerrar"');
  });
});
