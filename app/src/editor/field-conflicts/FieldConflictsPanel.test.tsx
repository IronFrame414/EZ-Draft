// EZD-1414 (AC-EZD-1414-1; vault/build/assumptions/EZD-1414.md Settled "The list": rows show room, object, measured /
// drawing / delta, photo, note, Foreman, time; "Show on plan"; "How a conflict leaves the list": "Mark resolved" needs
// Edit model; Settled wording "Field conflicts", "No field conflicts", "Show on plan", "Mark resolved", "Flagged by
// {name} · {time}"). Numbers as EZD-1413's Settled "Test numbers": the sink base measured 36 1/4" against 36" drawn is
// +1/4"; the back wall measured 11' 9 1/8" against 11' 9 1/2" drawn is −3/8". Static markup inside the office messages.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FieldConflictView, FieldConflictsView } from '../../lib/field-conflicts/types';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createConflictsUi, type ConflictsUi } from './conflicts-ui';
import { FieldConflictsPanel } from './FieldConflictsPanel';

const NOW = new Date('2026-12-10T19:30:00Z');

const sink: FieldConflictView = {
  id: 'c1',
  objectId: '00000000-0000-4000-8000-000000000001',
  object: { kind: 'cabinet', code: 'SB36' },
  roomName: 'Kitchen',
  measured: 36.25,
  drawing: 36,
  delta: 0.25,
  xy: { x: 18, y: 12 },
  note: 'Sink base is wider than drawn.',
  photoUrl: 'https://storage.test/photo.jpg',
  flaggedBy: 'Luis Ortega',
  flaggedAt: '2026-12-10T19:14:00Z',
};
const wall: FieldConflictView = {
  ...sink,
  id: 'c2',
  object: { kind: 'wall', number: 1 },
  roomName: null,
  measured: 141.125,
  drawing: 141.5,
  delta: -0.375,
  note: null,
  photoUrl: null,
  flaggedBy: null,
};

const uiWith = (view: FieldConflictsView, shownId: string | null = null): ConflictsUi => {
  const ui = createConflictsUi();
  ui.update({ load: { kind: 'ready', view }, shownId });
  return ui;
};

const panel = (ui: ConflictsUi) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <FieldConflictsPanel ui={ui} onClose={() => {}} onRetry={() => {}} onShow={() => {}} onResolve={() => {}} now={NOW} />
    </MessagesProvider>,
  );

const tags = (html: string, testId: string) =>
  (html.match(/<[a-z][^>]*>/g) ?? []).filter((t) => t.includes(`data-testid="${testId}"`));
const texts = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('EZD-1414 Field conflicts list', () => {
  it('each row shows object, room, measured / drawing / delta, note, photo, Foreman and time', () => {
    const html = panel(uiWith({ conflicts: [sink, wall], canResolve: true }));
    expect(html).toContain('>Field conflicts<');
    expect(tags(html, 'field-conflict-row').map((t) => t.match(/data-id="([^"]*)"/)?.[1])).toEqual(['c1', 'c2']);
    expect(html).toContain('>Cabinet SB36<');
    expect(html).toContain('>Wall 1<');
    expect(texts(html, 'field-conflict-delta')).toEqual(['+1/4&quot;', '−3/8&quot;']);
    expect(texts(html, 'field-conflict-values')).toEqual([
      'Measured 36 1/4&quot; · Drawing 36&quot;',
      'Measured 11&#x27; 9 1/8&quot; · Drawing 11&#x27; 9 1/2&quot;',
    ]);
    expect(html).toContain('Kitchen · ');
    expect(texts(html, 'field-conflict-note')).toEqual(['“Sink base is wider than drawn.”']);
    expect(tags(html, 'field-conflict-photo')).toHaveLength(1);
    expect(html).toContain('src="https://storage.test/photo.jpg"');
    const by = texts(html, 'field-conflict-by');
    expect(by[0]).toMatch(/^Flagged by Luis Ortega · \S/);
    expect(by[1]).toMatch(/^Flagged \S/);
  });

  it('Show on plan on every row; Mark resolved only with Edit model', () => {
    const html = panel(uiWith({ conflicts: [sink, wall], canResolve: true }));
    expect(texts(html, 'field-conflict-show').length).toBe(2);
    expect(html).toContain('Show on plan<');
    expect(tags(html, 'field-conflict-resolve')).toHaveLength(2);
    expect(html).toContain('Mark resolved<');
    const viewer = panel(uiWith({ conflicts: [sink, wall], canResolve: false }));
    expect(tags(viewer, 'field-conflict-show')).toHaveLength(2);
    expect(tags(viewer, 'field-conflict-resolve')).toEqual([]);
  });

  it('the shown conflict is marked current; no conflicts reads "No field conflicts"', () => {
    const html = panel(uiWith({ conflicts: [sink, wall], canResolve: true }, 'c2'));
    expect(tags(html, 'field-conflict-row').map((t) => t.includes('aria-current="true"'))).toEqual([false, true]);
    const empty = panel(uiWith({ conflicts: [], canResolve: true }));
    expect(texts(empty, 'field-conflicts-empty')).toEqual(['No field conflicts']);
  });

  it('loading and a failed read with Try again', () => {
    expect(panel(createConflictsUi())).toContain('Loading field conflicts…');
    const failed = createConflictsUi();
    failed.update({ load: { kind: 'failed' } });
    const html = panel(failed);
    expect(html).toContain('role="alert"');
    expect(html).toContain('>Try again<');
  });
});
