// EZD-909b (S11 Inspector "change summary; Changes list"; S11 Chip; AC-EZD-909b-1 "A moved wall in the new version is
// listed and tagged on the canvas"; vault/build/assumptions/EZD-909b.md Settled "Change summary", "Change rows and
// sort", "Canvas tags and chip"): the ready diff and the canvas tags, rendered with the reference screen's messages,
// on the EZD-901a fixture pair's changes (fixtures/synthetic/architect-plan-rev.dxf.expected.json): the wall moved 6"
// east touches a markup (comment 1) and a model wall (Wall 3); a LINE added on A-GLAZ; the LAV block removed from
// A-FURN; the dim changed from 15'-0" to 15'-6".
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { MessagesProvider, createT } from '../../lib/messages';
import { createModelStore } from '../../editor/model/model-store';
import { catalogFor } from '../../server/messages/catalog';
import { screenSlice } from '../../server/messages/screen-messages';
import { createDiffStore, type DiffChange, type DiffRead, type DiffT } from './diff';
import { createMarkupStore } from './markup-store';
import { createReferenceView } from './reference-view';
import {
  canDecideOn,
  decideVersion,
  DecideButtons,
  DiffTags,
  ReadyDiff,
  rowOffsets,
  visibleRows,
  DIFF_ROW_PX,
  DIFF_ROW_TAGGED_PX,
} from './ReferenceDiff';

// Only the reference screen's slice and the shell's, as the lazy module brings (Q-0814: a page sends its own messages).
const messages = { ...catalogFor('office', 'en'), ...screenSlice('reference') } as never;
const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      {ui}
    </MessagesProvider>,
  );
const t = createT('en', catalogFor('office', 'en') as never) as unknown as DiffT;

const change = (id: string, kind: DiffChange['kind'], extra: Partial<DiffChange>): DiffChange => ({
  id,
  kind,
  space: 0,
  layer: 'A-WALL',
  type: 'LINE',
  label: null,
  distance: null,
  direction: null,
  oldValue: null,
  newValue: null,
  markupIds: [],
  objectIds: [],
  oldBox: null,
  newBox: null,
  ...extra,
});

const FIXTURE: DiffChange[] = [
  change('a', 'added', { layer: 'A-GLAZ', newBox: [10, 20, 46, 20] }),
  change('d', 'changed', {
    layer: 'A-ANNO-DIMS',
    type: 'DIMENSION',
    label: `15'-6"`,
    oldValue: `15'-0"`,
    newValue: `15'-6"`,
    newBox: [0, 0, 186, 0],
  }),
  change('r', 'removed', {
    layer: 'A-FURN',
    type: 'INSERT',
    label: 'LAV',
    oldBox: [50, 50, 50, 50],
  }),
  change('m', 'moved', {
    type: 'LWPOLYLINE',
    distance: 6,
    direction: { x: 1, y: 0 },
    oldBox: [0, 0, 120, 4],
    newBox: [6, 0, 126, 4],
    markupIds: ['k1'],
    objectIds: ['w1'],
  }),
];
const READ: DiffRead = {
  id: 'x',
  status: 'ready',
  changes: FIXTURE,
  jobId: null,
  toleranceSet: true,
};

async function stores() {
  const model = createModelStore({
    objects: new Map([
      [
        'w1',
        {
          type: 'wall',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          data: { attributes: { number: 3 } },
        },
      ],
    ]),
  });
  const fetchImpl = vi.fn(async () =>
    Response.json(
      {
        markups: [
          {
            id: 'k1',
            kind: 'comment',
            geometry: { at: { x: 0, y: 0 } },
            text: 'Hold 42" aisle',
            number: 1,
            authorId: 'u1',
            authorName: 'Josh Bishop',
            createdAt: '2026-12-03T10:00:00Z',
          },
        ],
        canAdd: true,
        canEditModel: true,
        me: 'u1',
      },
      { status: 200 },
    ),
  ) as unknown as typeof fetch;
  const markup = createMarkupStore('proj', fetchImpl);
  await markup.load('r1');
  markup.setUnits(1);
  return { model, markup };
}

const texts = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('EZD-909b ready diff (inspector)', () => {
  it('summary, tags and rows of the fixture pair, the moved wall first with its markup and wall tags (AC-EZD-909b-1)', async () => {
    const { model, markup } = await stores();
    const html = render(
      <ReadyDiff
        read={READ}
        t={t}
        store={createDiffStore()}
        model={model}
        markup={markup}
        alignment={null}
        canManageDefaults={false}
      />,
    );
    expect(texts(html, 'reference-diff-summary-text')).toEqual([
      '4 changes · 1 touches your markups · 1 touches a wall',
    ]);
    expect(texts(html, 'reference-diff-added')).toEqual(['1 added']);
    expect(texts(html, 'reference-diff-removed')).toEqual(['1 removed']);
    expect(texts(html, 'reference-diff-changed')).toEqual(['2 changed']);
    expect(html).toContain('Changes');
    expect(html).toContain('Affects you first');
    // Affected first; the unaffected dim folds behind Show more.
    expect(texts(html, 'reference-diff-row-text')).toEqual([
      'LWPOLYLINE moved 6&quot; east',
      'LINE added on A-GLAZ',
      'LAV removed from A-FURN',
    ]);
    expect(texts(html, 'reference-diff-row-tag')).toEqual(['Markup 1', 'Wall 3']);
    expect(texts(html, 'reference-diff-more')).toEqual(['Show 1 more (text and dims)']);
    expect(html).not.toContain('reference-diff-tolerance');
  });

  it('Not set in Defaults: the line, and the Set in Defaults link for a holder of Defaults only', async () => {
    const { model, markup } = await stores();
    const props = {
      read: { ...READ, toleranceSet: false },
      t,
      store: createDiffStore(),
      model,
      markup,
      alignment: null,
    };
    const holder = render(<ReadyDiff {...props} canManageDefaults />);
    expect(texts(holder, 'reference-diff-set-in-defaults')).toEqual(['Set in Defaults']);
    const other = render(<ReadyDiff {...props} canManageDefaults={false} />);
    expect(other).toContain('reference-diff-tolerance');
    expect(other).not.toContain('reference-diff-set-in-defaults');
  });

  it('a pair with no changes says so', () => {
    const html = render(
      <ReadyDiff
        read={{ ...READ, changes: [] }}
        t={t}
        store={createDiffStore()}
        model={null}
        markup={null}
        alignment={null}
        canManageDefaults={false}
      />,
    );
    expect(texts(html, 'reference-diff-none')).toEqual(['No changes between these versions.']);
    expect(html).not.toContain('reference-diff-row');
  });

  it('the list is windowed by hand: only the rows in view (and a few past) are drawn', () => {
    const offsets = rowOffsets([true, false, false]);
    expect(offsets).toEqual([
      0,
      DIFF_ROW_TAGGED_PX,
      DIFF_ROW_TAGGED_PX + DIFF_ROW_PX,
      DIFF_ROW_TAGGED_PX + 2 * DIFF_ROW_PX,
    ]);
    const many = rowOffsets(Array.from({ length: 1000 }, () => false));
    const [from, to] = visibleRows(many, 500 * DIFF_ROW_PX, 360);
    expect(from).toBeGreaterThan(400);
    expect(to - from).toBeLessThan(40);
  });
});

describe('EZD-909b canvas chip and tags', () => {
  const plan = { handle: {} as never };

  it('the chip names the Current letter and each model-space change is tagged at its place (AC-EZD-909b-1)', () => {
    const store = createDiffStore();
    store.set({ changes: FIXTURE, rev: 'C' });
    const html = render(<DiffTags store={store} view={createReferenceView()} plan={plan} />);
    expect(texts(html, 'reference-diff-chip')).toEqual(['Show Arch rev C changes']);
    expect(html).toContain('aria-pressed="true"');
    const tags = texts(html, 'reference-diff-tag');
    expect(tags).toContain('MOVED 6&quot;');
    expect(tags).toContain('+ LINE ADDED');
    expect(tags).toContain('− LAV');
    // The moved wall's tag sits at the middle of its new geometry (file inches).
    expect(html).toMatch(
      /data-kind="moved" data-change-id="m" data-at="\{&quot;x&quot;:66,&quot;y&quot;:2\}"/,
    );
  });

  it('the chip off hides the tags; a layout change (space 1) is not tagged', () => {
    const store = createDiffStore();
    store.set({
      changes: [...FIXTURE, change('p', 'added', { space: 1, newBox: [0, 0, 1, 1] })],
      rev: 'C',
      tags: false,
    });
    const off = render(<DiffTags store={store} view={createReferenceView()} plan={plan} />);
    expect(off).toContain('aria-pressed="false"');
    expect(off).not.toContain('reference-diff-tag');
    store.set({ tags: true });
    const on = render(<DiffTags store={store} view={createReferenceView()} plan={plan} />);
    expect(on).not.toContain('data-change-id="p"');
  });
});

describe('EZD-909b when the diff view takes the inspector place', () => {
  it('only once the drawn reference has a second ready version; one version keeps the plan inspector', async () => {
    const { hasVersionsToCompare } = await import('../../editor/plan/ReferenceDrawing');
    const one = {
      references: [{ id: 'b', status: 'ready' as const, referenceId: 'b' }],
      converting: [],
    };
    expect(hasVersionsToCompare(one)).toBe(false);
    const two = {
      references: [
        { id: 'c', status: 'ready' as const, isCurrent: false, referenceId: 'b' },
        { id: 'b', status: 'ready' as const, referenceId: 'b' },
      ],
      converting: [],
    };
    expect(hasVersionsToCompare(two)).toBe(true);
    // A failed second version, or a version of another reference, is nothing to compare with.
    const failed = {
      references: [
        { id: 'c', status: 'failed' as const, isCurrent: false, referenceId: 'b' },
        { id: 'b', status: 'ready' as const, referenceId: 'b' },
        { id: 'x', status: 'ready' as const, referenceId: 'x' },
      ],
      converting: [],
    };
    expect(hasVersionsToCompare(failed)).toBe(false);
    expect(hasVersionsToCompare(null)).toBe(false);
  });
});

// EZD-910 (S11 Keep Arch rev B, Accept Arch rev C; S11 Decisions 1, 5; vault/build/assumptions/EZD-910.md Settled
// "What the buttons act on", "Permission and lock"): the Keep / Accept buttons.
describe('EZD-910 Keep or accept a revision', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('show only with Upload references, online, while the Current select is not the current version', () => {
    const on = { canDecide: true, online: true, acceptedId: 'b', currentId: 'c' };
    expect(canDecideOn(on)).toBe(true);
    expect(canDecideOn({ ...on, canDecide: false })).toBe(false);
    expect(canDecideOn({ ...on, online: false })).toBe(false);
    // After Accept the Current select names the current version: the buttons hide.
    expect(canDecideOn({ ...on, currentId: 'b' })).toBe(false);
    expect(canDecideOn({ ...on, acceptedId: null })).toBe(false);
  });

  it('read "Keep Arch rev B" and "Accept Arch rev C"; Keep is gone once that version is kept', () => {
    const onDecide = vi.fn();
    const both = render(
      <DecideButtons
        t={t}
        keepRev="B"
        acceptRev="C"
        busy={false}
        failed={false}
        onDecide={onDecide}
      />,
    );
    expect(both).toContain('data-testid="reference-keep"');
    expect(both).toContain('>Keep Arch rev B</button>');
    expect(both).toContain('>Accept Arch rev C</button>');
    expect(both).not.toContain('reference-decide-failed');
    const kept = render(
      <DecideButtons
        t={t}
        keepRev={null}
        acceptRev="C"
        busy={false}
        failed={false}
        onDecide={onDecide}
      />,
    );
    expect(kept).not.toContain('reference-keep');
    expect(kept).toContain('>Accept Arch rev C</button>');
  });

  it('a refused choice says so; while saving both buttons are disabled', () => {
    const html = render(
      <DecideButtons t={t} keepRev="B" acceptRev="C" busy failed onDecide={() => {}} />,
    );
    expect(html).toContain('Couldn&#x27;t save your choice. Try again.');
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });

  it('decideVersion posts the version and the decision to the reference decision route', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await decideVersion('p1', 'r1', 'v3', 'accepted')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/projects/p1/references/r1/decision');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ versionId: 'v3', decision: 'accepted' });
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 409 }));
    expect(await decideVersion('p1', 'r1', 'v3', 'kept')).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await decideVersion('p1', 'r1', 'v3', 'kept')).toBe(false);
  });
});
