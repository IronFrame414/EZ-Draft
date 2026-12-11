// EZD-1412 (S17 States "Revision conflict on reconnect ... the office sees them as conflicts"; vault/build/assumptions/
// EZD-1412.md Settled "Resend and Discard": each flagged action opens a field_conflict review item, resolved by Resend,
// Discard or the office's Mark resolved). The Field conflicts list (EZD-1414) with a phone's task check made on Rev 1
// after Rev 2 issued: listed below the pins, with what it was, the two versions, who and when, and Mark resolved
// (Edit model) but no Show on plan. Static markup inside the office messages, as FieldConflictsPanel.test.tsx.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { FieldConflictsView, StaleActionView } from '../../lib/field-conflicts/types';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createConflictsUi, resolveConflict, type ConflictsUi } from './conflicts-ui';
import { FieldConflictsPanel } from './FieldConflictsPanel';

const NOW = new Date('2026-12-10T19:30:00Z');
const P = '11111111-1111-4111-8111-111111111111';

const check: StaleActionView = {
  id: 's1',
  kind: 'task_check',
  made: { kind: 'rev', no: 1 },
  current: { kind: 'rev', no: 2 },
  roomName: null,
  note: null,
  madeBy: 'Luis Ortega',
  madeAt: '2026-12-10T19:14:00Z',
};

const uiWith = (view: FieldConflictsView): ConflictsUi => {
  const ui = createConflictsUi();
  ui.update({ load: { kind: 'ready', view } });
  return ui;
};

const panel = (ui: ConflictsUi) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <FieldConflictsPanel ui={ui} onClose={() => {}} onRetry={() => {}} onShow={() => {}} onResolve={() => {}} now={NOW} />
    </MessagesProvider>,
  );

const texts = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('EZD-1412 flagged actions in the Field conflicts list', () => {
  it('lists the flagged action with its versions, sender and Mark resolved, and no Show on plan', () => {
    const html = panel(uiWith({ conflicts: [], stale: [check], canResolve: true }));
    expect(html).not.toContain('No field conflicts');
    expect(html).toContain('data-testid="field-conflict-stale"');
    expect(html).toContain('>Task checked<');
    expect(texts(html, 'field-conflict-stale-line')).toEqual(['Made on Rev 1 · Rev 2 issued since']);
    expect(html).toMatch(/Sent by Luis Ortega · \S/);
    expect(html).toContain('Mark resolved<');
    expect(html).not.toContain('field-conflict-show');
    const viewer = panel(uiWith({ conflicts: [], stale: [check], canResolve: false }));
    expect(viewer).not.toContain('field-conflict-resolve');
  });

  it('Mark resolved takes it off the list', async () => {
    const ui = uiWith({ conflicts: [], stale: [check], canResolve: true });
    const fetchImpl = vi.fn(async (url: unknown) =>
      String(url).endsWith('/s1')
        ? Response.json({ status: 'resolved' })
        : Response.json({ conflicts: [], stale: [], canResolve: true }),
    );
    expect(await resolveConflict(ui, P, 's1', fetchImpl as unknown as typeof fetch)).toBe(true);
    expect(fetchImpl.mock.calls[0]![0]).toBe(`/api/projects/${P}/field-conflicts/s1`);
    const s = ui.get();
    expect(s.load.kind === 'ready' ? s.load.view.stale : null).toEqual([]);
  });
});
