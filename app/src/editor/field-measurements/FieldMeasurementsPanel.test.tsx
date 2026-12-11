// EZD-1413 (S21 Controls "Measurement row ... Within tolerance: green; outside: amber", "Filter: Pending / Approved /
// Rejected ... Default Pending", "Reject with note ... Note required"; Permissions "Controls the user lacks are hidden";
// States empty "No measurements to review", stale; Validation "stale measurements show a warning and still allow
// Approve or Reject"; board S21FieldMeasReview; vault/build/assumptions/EZD-1413.md Settled "Test numbers": tolerance
// 1/8"; 36 1/4" vs 36" gives +1/4" (amber); 3' 6 7/8" vs 3' 6 3/4" gives +1/8" (green, at the tolerance); 11' 9 1/8" vs
// 11' 9 1/2" gives −3/8" (amber)). Static markup inside the office messages.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FieldMeasurementView } from '../../lib/field-measurements/types';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { FieldMeasurementsInspector, type InspectorProps } from './FieldMeasurementsInspector';
import { FieldMeasurementsPanel } from './FieldMeasurementsPanel';
import { createReviewUi, deltaText, type ReviewUi, type ScreenView } from './review-ui';

const NOW = new Date('2026-12-10T19:30:00Z');
const base: Omit<FieldMeasurementView, 'id' | 'object' | 'measured' | 'model' | 'drawing'> = {
  status: 'pending',
  objectId: '00000000-0000-4000-8000-000000000001',
  roomName: 'Kitchen',
  pointA: { x: 0, y: 0 },
  pointB: { x: 36, y: 0 },
  submittedBy: 'Luis Ortega',
  submittedAt: '2026-12-10T19:14:00Z',
  note: 'Opening is 36 1/4 at the toe kick.',
  photoUrl: null,
  baseVersionNo: 1,
  stale: false,
  syncedAt: '2026-12-10T19:15:00Z',
  decision: null,
};

const sink: FieldMeasurementView = {
  ...base,
  id: 'm1',
  object: { kind: 'cabinet', code: 'SB36' },
  measured: 36.25,
  model: 36,
  drawing: 36,
};
const island: FieldMeasurementView = {
  ...base,
  id: 'm2',
  objectId: null,
  object: { kind: 'none' },
  measured: 42.875,
  model: 42.75,
  drawing: 42.75,
};
const backWall: FieldMeasurementView = {
  ...base,
  id: 'm3',
  object: { kind: 'wall', number: 1 },
  measured: 141.125,
  model: 141.5,
  drawing: 141.5,
  baseVersionNo: 3,
  stale: true,
};
const approved: FieldMeasurementView = { ...sink, id: 'm4', status: 'approved' };

const view = (over: Partial<ScreenView> = {}): ScreenView => ({
  tolerance: 0.125,
  measurements: [sink, island, backWall, approved],
  sentRooms: [
    { jobId: 'j1', href: '/projects/p1/import/j1', rooms: [{ name: 'Family room', walls: 6 }] },
  ],
  canDecide: true,
  ...over,
});

const uiWith = (v: ScreenView, selectedId: string | null = null): ReviewUi => {
  const ui = createReviewUi();
  ui.update({ load: { kind: 'ready', view: v }, selectedId });
  return ui;
};

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {node}
    </MessagesProvider>,
  );

const panel = (ui: ReviewUi) =>
  wrap(<FieldMeasurementsPanel ui={ui} onClose={() => {}} onRetry={() => {}} showObject={() => {}} now={NOW} />);

const inspector = (ui: ReviewUi, over: Partial<InspectorProps> = {}) =>
  wrap(
    <FieldMeasurementsInspector
      ui={ui}
      projectId="p1"
      canEditModel
      mayEdit
      lockEpoch={() => 1}
      openInPlan={() => {}}
      onApproved={() => {}}
      onRejected={() => {}}
      now={NOW}
      {...over}
    />,
  );

const tags = (html: string, testId: string) =>
  (html.match(/<[a-z][^>]*>/g) ?? []).filter((t) => t.includes(`data-testid="${testId}"`));
const texts = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('EZD-1413 field measurements panel', () => {
  it('the differences read as on the board, amber outside and green within the 1/8" tolerance', () => {
    expect(deltaText(0.25)).toBe('+1/4"');
    expect(deltaText(0.125)).toBe('+1/8"');
    expect(deltaText(-0.375)).toBe('−3/8"');
    const html = panel(uiWith(view()));
    expect(texts(html, 'field-measurement-delta')).toEqual(['+1/4&quot;', '+1/8&quot;', '−3/8&quot;']);
    expect(tags(html, 'field-measurement-row').map((t) => t.match(/data-tolerance="([^"]*)"/)?.[1])).toEqual([
      'outside',
      'within',
      'outside',
    ]);
    expect(texts(html, 'field-measurement-values')).toEqual([
      '36 1/4&quot; / 36&quot;',
      '3&#x27; 6 7/8&quot; / 3&#x27; 6 3/4&quot;',
      '11&#x27; 9 1/8&quot; / 11&#x27; 9 1/2&quot;',
    ]);
  });

  it('Pending is the default filter, with each count; the stale row says which version it was taken on', () => {
    const html = panel(uiWith(view()));
    expect(html).toContain('aria-pressed="true" data-testid="field-measurements-filter-pending">Pending 3<');
    expect(html).toContain('>Approved 1<');
    expect(html).toContain('>Rejected 0<');
    expect(tags(html, 'field-measurement-stale')).toHaveLength(1);
    expect(html).toMatch(/Taken on Version 3 · synced /);
  });

  it('the sent rooms card opens Import review; no measurements reads "No measurements to review"', () => {
    const html = panel(uiWith(view()));
    expect(html).toContain('href="/projects/p1/import/j1"');
    expect(html).toContain('>Open in Import review<');
    expect(html).toContain('Family room');
    const empty = panel(uiWith(view({ measurements: [], sentRooms: [] })));
    expect(texts(empty, 'field-measurements-empty')).toEqual(['No measurements to review']);
  });
});

describe('EZD-1413 field measurements inspector', () => {
  it('shows field, model and difference, the tolerance warning, the Foreman and note', () => {
    const html = inspector(uiWith(view(), 'm1'));
    expect(texts(html, 'field-measurement-object')).toEqual(['Cabinet SB36']);
    expect(texts(html, 'field-measurement-field')).toEqual(['36 1/4&quot;']);
    expect(texts(html, 'field-measurement-model')).toEqual(['36&quot;']);
    expect(texts(html, 'field-measurement-difference')).toEqual(['+1/4&quot;']);
    expect(html).toContain('Outside the 1/8&quot; tolerance set in Defaults.');
    expect(texts(html, 'field-measurement-sent-by')).toEqual(['Luis Ortega']);
    expect(html).toContain('“Opening is 36 1/4 at the toe kick.”');
    expect(html).toContain('Cabinet SB36 set to 36 1/4&quot;; conflicts it creates are listed next.');
    expect(html).toContain('>1 of 3 pending<');
  });

  it('Reject needs a note; Approve shows to Edit model and waits for the lock', () => {
    const html = inspector(uiWith(view(), 'm1'));
    expect(tags(html, 'field-measurement-reject')[0]).toContain('disabled');
    expect(tags(html, 'field-measurement-approve')[0]).not.toContain('disabled');

    const noted = uiWith(view(), 'm1');
    noted.update({ note: 'Keep the plan value.' });
    expect(tags(inspector(noted), 'field-measurement-reject')[0]).not.toContain('disabled');

    const noLock = inspector(uiWith(view(), 'm1'), { mayEdit: false });
    expect(tags(noLock, 'field-measurement-approve')[0]).toContain('disabled');
    expect(noLock).toContain('Take the edit lock to approve.');

    expect(tags(inspector(uiWith(view(), 'm1'), { canEditModel: false }), 'field-measurement-approve')).toEqual([]);
  });

  it('controls the user lacks are hidden: no Approve, Reject or note without Approve field measurements', () => {
    const html = inspector(uiWith(view({ canDecide: false }), 'm1'));
    expect(tags(html, 'field-measurement-approve')).toEqual([]);
    expect(tags(html, 'field-measurement-reject')).toEqual([]);
    expect(tags(html, 'field-measurement-reject-note')).toEqual([]);
  });

  it('a stale measurement shows the warning and still offers Approve and Reject', () => {
    const html = inspector(uiWith(view(), 'm3'));
    expect(tags(html, 'field-measurement-stale-warning')).toHaveLength(1);
    expect(tags(html, 'field-measurement-approve')).toHaveLength(1);
    expect(tags(html, 'field-measurement-reject')).toHaveLength(1);
  });

  it('after Approve the conflict list shows: the gap as an error, the moved door as a warning', () => {
    const ui = uiWith(view({ measurements: [{ ...backWall, status: 'approved' }] }), 'm3');
    ui.update({
      filter: 'approved',
      approved: {
        id: 'm3',
        conflicts: [
          { kind: 'gap', severity: 'error', id: 'r1', inches: 0.375, point: { x: 0, y: 0 }, corner: 'southwest' },
          {
            kind: 'opening_offset',
            severity: 'warning',
            id: 'd1',
            inches: 0.375,
            point: { x: 70, y: 120 },
            opening: { kind: 'door', number: 1 },
          },
        ],
      },
    });
    const html = inspector(ui);
    expect(html).toContain('Approved. This creates');
    expect(tags(html, 'field-measurement-conflict').map((t) => t.match(/data-severity="([^"]*)"/)?.[1])).toEqual([
      'error',
      'warning',
    ]);
    expect(html).toContain('Room no longer closes: 3/8&quot; gap at the southwest corner');
    expect(html).toContain('Door 1 offset from corner changes by 3/8&quot;');
    expect(tags(html, 'field-measurement-approve')).toEqual([]);
  });
});

describe('EZD-1414 the footnote links to the Field conflicts list', () => {
  it('board S21 "Flagged conflicts are listed separately under Conflicts (1)."', () => {
    const html = wrap(
      <FieldMeasurementsPanel
        ui={uiWith(view({ openConflicts: 1 }))}
        onClose={() => {}}
        onRetry={() => {}}
        showObject={() => {}}
        conflictsHref="/projects/p1?review=field-conflicts"
        now={NOW}
      />,
    );
    expect(html).toMatch(
      /Flagged conflicts are listed separately under <a [^>]*href="\/projects\/p1\?review=field-conflicts"[^>]*>Conflicts \(1\)<\/a>\./,
    );
  });
});
