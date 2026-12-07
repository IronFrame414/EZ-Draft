// EZD-1015 (vault/build/assumptions/EZD-1015.md Settled "Context loss on the shared renderer also stops Plan": "Plan
// keeps EZD-207a's inline error with Retry until restored"; Q-0214): rendered in the real office catalog, English, with
// the real memory guard. The text is EZD-207a's canvas-failed message (office.plan.canvas_failed).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { createContextGuard } from './memory';
import { PlanContextLost } from './PlanContextLost';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

describe('EZD-1015 Plan while the shared canvas has no context', () => {
  it('nothing while the context is there; the inline error with Retry while it is lost; nothing once restored', () => {
    const empty = render(<></>);
    const guard = createContextGuard();
    expect(render(<PlanContextLost guard={guard} onRetry={() => {}} />)).toBe(empty);
    guard.contextLost();
    const html = decode(render(<PlanContextLost guard={guard} onRetry={() => {}} />));
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-state="error"');
    expect(html).toContain(en['office.plan.canvas_failed']);
    expect(html).toContain(`>${en['common.retry']}</button>`);
    guard.contextRestored();
    expect(render(<PlanContextLost guard={guard} onRetry={() => {}} />)).toBe(empty);
  });
});
