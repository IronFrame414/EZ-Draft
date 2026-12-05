// EZD-801 (S10 Layout; S10 Controls; S10 Data shown; S10 Decisions 7 and 10; board S10Detail; vault/build/assumptions/
// EZD-801.md Settled rows; AC-EZD-801-1): the detail editor's parts as markup, in the real office catalog, English,
// and its pure model helpers. Expected values: the board's text ("Detail D-3", "Custom", "Parts list", "Qty", "ex.",
// "Cut 0.50 mm", "Wood", "Keynotes", "+ Add", "Steps", "Prints with detail", "Place on sheet", "Extrude to 3D", status
// "Detail D-3 · section", "NTS", "Cut 0.50", "8 · 3 hatches"), S10 Decision 7 (tool order), Decision 10 (start tiles),
// and the Settled rows (number never reused, badge, rail, wording).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DETAIL_LAYERS_MAX,
  DETAIL_TITLE_MAX,
  newDetailData,
  type DetailData,
} from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { elements, textOf } from '../../../test-harness/projects-markup';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { DetailCanvas } from './DetailCanvas';
import { DetailInspector } from './DetailInspector';
import { DetailLeftPanel } from './DetailLeftPanel';
import { DetailStatusBar } from './DetailStatusBar';
import { NewDetailDialog } from './NewDetailDialog';
import {
  badgeKey,
  createDetail,
  detailEdit,
  detailOf,
  detailsOf,
  nextDetailNumber,
  scaleChoices,
  withKeynoteText,
  withNewKeynote,
  withNewLayer,
  withStepText,
} from './detail-model';
import { DETAIL_TOOLS } from './detail-tools';
import {
  DETAIL_RAIL_TOOL,
  detailHref,
  detailRailBottom,
  detailRailTools,
  railTarget,
} from './detail-rail';
import { DetailEditor } from './DetailEditor';
import { legibilityOf, snapLeader } from './detail-legibility';
import { planRequest } from './use-detail-tool';
import { checkRailTool, helpRailTool } from '../tools/DrawingRail';

const P = '11111111-1111-4111-8111-111111111111';
const L = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );
const text = (html: string) =>
  textOf(html)
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const board = (over: Partial<DetailData> = {}): DetailData => ({
  ...newDetailData({
    number: 3,
    title: 'D-3 Floating shelf at range wall',
    scale: 'nts',
    start: 'blank',
    layerId: L,
    layerName: 'Layer 1',
  }),
  parts: [
    {
      id: id(1),
      name: 'White oak shelf',
      size: '1 3/4 × 10 × 48',
      qty: 1,
      existing: false,
      libraryPartId: null,
      shapeIds: [],
    },
    {
      id: id(2),
      name: 'Gypsum board',
      size: '1/2" · patch at notch',
      qty: 1,
      existing: true,
      libraryPartId: null,
      shapeIds: [],
    },
  ],
  keynotes: [
    {
      id: id(3),
      number: 1,
      text: 'White oak shelf, 1 3/4", finish to match cabinets',
      bubble: null,
    },
  ],
  steps: [{ id: id(4), text: 'Open wall, add 2x8 blocking, notch 3/16" for plate', layer: null }],
  ...over,
});

const value = (d: DetailData): ObjectValue => ({
  type: 'detail',
  schemaVersion: 7,
  data: d as unknown as Record<string, unknown>,
});

describe('EZD-801 detail model', () => {
  it('reads details from the store, newest first, and skips other types', () => {
    const objects = new Map<string, ObjectValue>([
      [id(10), value(board({ number: 1, title: 'One' }))],
      [id(11), value(board({ number: 4, title: 'Four' }))],
      [id(12), { type: 'floor', schemaVersion: 7, data: { name: 'Floor 1', order: 1 } }],
    ]);
    expect(detailsOf(objects).map((d) => d.data.title)).toEqual(['Four', 'One']);
    expect(detailOf(objects, id(11))?.number).toBe(4);
    expect(detailOf(objects, id(12))).toBeNull();
    expect(detailOf(objects, null)).toBeNull();
  });

  it('a new number is past the server high (deleted details) and every detail in the store', () => {
    const objects = new Map<string, ObjectValue>([[id(10), value(board({ number: 4 }))]]);
    expect(nextDetailNumber(7, objects)).toBe(7);
    expect(nextDetailNumber(2, objects)).toBe(5);
    expect(nextDetailNumber(1, new Map())).toBe(1);
  });

  it('a created detail is one detail value with the title, scale and start', () => {
    const c = createDetail({
      id: id(5),
      number: 2,
      title: 'Hood framing',
      scale: '3',
      start: 'cut',
      layerId: L,
      layerName: 'Layer 1',
    });
    expect(c?.id).toBe(id(5));
    expect(c?.value?.type).toBe('detail');
    expect(c?.value?.data).toMatchObject({
      number: 2,
      title: 'Hood framing',
      scale: '3',
      start: 'cut',
      sheet: 'A5.0',
    });
  });

  it('keynotes number on from the highest; the badge follows the start', () => {
    const d = withNewKeynote(board(), id(6));
    expect(d.keynotes.map((k) => [k.number, k.text])).toEqual([
      [1, 'White oak shelf, 1 3/4", finish to match cabinets'],
      [2, ''],
    ]);
    expect(badgeKey(board())).toBe('office.detail.badge.custom');
    expect(badgeKey(board({ start: 'parts' }))).toBe('office.detail.badge.custom');
    expect(badgeKey(board({ start: 'underlay' }))).toBe('office.detail.badge.custom');
    expect(badgeKey(board({ start: 'cut' }))).toBe('office.detail.badge.model');
    expect(badgeKey(board({ start: 'copy' }))).toBe('office.detail.badge.library');
    expect(scaleChoices('nts', ['1-1/2', '3', 'nts'])).toEqual(['1-1/2', '3', 'nts']);
    expect(scaleChoices('6', ['1-1/2', '3', 'nts'])).toEqual(['1-1/2', '3', 'nts', '6']);
  });

  it('the rail is the standard rail with Detail last and pressed; other tools return to the plan', () => {
    const ids = detailRailTools().map((t) => t.id);
    expect(ids[0]).toBe('select');
    expect(ids.at(-1)).toBe('detail-callout');
    expect(ids).not.toContain('catalog');
    expect(DETAIL_RAIL_TOOL.icon).toBe('frame_inspect');
    expect(DETAIL_RAIL_TOOL.shortcut).toBe('X');
    expect(railTarget(P, 'detail-callout')).toBeNull();
    expect(railTarget(P, 'wall')).toBe(`/projects/${P}?tool=wall`);
    expect(detailHref(P, null)).toBe(`/projects/${P}/details/new`);
    expect(detailHref(P, id(1))).toBe(`/projects/${P}/details/${id(1)}`);
  });
});

describe('EZD-801 detail editor markup', () => {
  it('the inspector shows the header, badge, title, scale, sheet, keynotes, steps and footer', () => {
    const html = render(<DetailInspector detail={board()} edit={() => {}} />);
    const all = text(html);
    expect(all).toContain('Detail D-3');
    expect(text(elements(html, 'detail-badge')[0].inner)).toBe('Custom');
    expect(html).toContain('value="D-3 Floating shelf at range wall"');
    for (const w of [
      'Title',
      'Scale',
      'Sheet',
      '1 1/2"',
      '3"',
      'NTS',
      'Keynotes',
      '+ Add',
      'Steps',
      'Prints with detail',
      'Add step',
      'Place on sheet',
      'Extrude to 3D',
    ])
      expect(all).toContain(w);
    expect(html).toContain('<option value="A5.0" selected="">A5.0</option>');
    expect(html).toContain('value="White oak shelf, 1 3/4&quot;, finish to match cabinets"');
    expect(html).toContain('value="Open wall, add 2x8 blocking, notch 3/16&quot; for plate"');
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>NTS</);
  });

  it('view only: no + Add, no Add step, fields read-only', () => {
    const html = render(<DetailInspector detail={board()} />);
    expect(text(html)).not.toContain('+ Add');
    expect(text(html)).not.toContain('Add step');
    expect(html).toMatch(
      /data-testid="detail-title"[^>]*readOnly|readOnly=""[^>]*data-testid="detail-title"/,
    );
  });

  it('the Parts tab lists parts with qty ("ex." for existing), line roles with pen widths and four hatches', () => {
    const html = render(
      <DetailLeftPanel
        tab="parts"
        onTab={() => {}}
        detail={board()}
        details={[]}
        library={[]}
        currentId={null}
        onOpen={() => {}}
        role="cut"
        onRole={() => {}}
        hatch={{ pattern: 'wood', libraryHatchId: null }}
        onHatch={() => {}}
      />,
    );
    const all = text(html);
    for (const w of [
      'Parts',
      'Layers',
      'Library',
      'Parts list',
      'Qty',
      'White oak shelf',
      'ex.',
      'Line role',
      'Cut',
      '0.50 mm',
      'Beyond',
      '0.18 mm',
      'Hidden',
      '0.25 mm',
      'Center',
      'Hatch',
      'Wood',
      'Steel',
      'Gypsum',
      'CMU',
    ])
      expect(all).toContain(w);
    expect(html).toMatch(/aria-selected="true"[^>]*>Parts</);
  });

  it('the Library tab lists the project details newest first with + New detail, then the company library', () => {
    const html = render(
      <DetailLeftPanel
        tab="library"
        onTab={() => {}}
        detail={null}
        details={[
          { id: id(2), data: board({ number: 2, title: 'Hood framing' }) },
          { id: id(1), data: board({ number: 1, title: 'Shower niche' }) },
        ]}
        library={[{ id: id(9), title: 'Shelf bracket', scale: '3' }]}
        currentId={id(2)}
        onOpen={() => {}}
        onNew={() => {}}
        role="cut"
        onRole={() => {}}
        hatch={{ pattern: 'wood', libraryHatchId: null }}
        onHatch={() => {}}
      />,
    );
    expect(text(html)).toContain('+ New detail');
    expect(text(elements(html, 'detail-project-list')[0].inner)).toBe(
      'D-2Hood framingD-1Shower niche',
    );
    expect(text(elements(html, 'detail-company-library')[0].inner)).toBe('Shelf bracket');
    expect(text(html)).toContain('In this project');
    expect(text(html)).toContain('Company library');
  });

  it('the canvas has the tool bar in S10 Decision 7 order, the NTS card and the title bubble', () => {
    expect(DETAIL_TOOLS.map((t) => t.id)).toEqual([
      'line',
      'polyline',
      'rectangle',
      'circle',
      'arc',
      'pen',
      'hatch',
      'text',
      'keynote',
      'leader',
      'dimension',
      'break',
    ]);
    const html = render(<DetailCanvas detail={board()} tool="keynote" onTool={() => {}} />);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Keynote</);
    expect(html).toMatch(/role="switch" aria-checked="true"/);
    const bubble = text(elements(html, 'detail-title-bubble')[0].inner);
    expect(bubble).toContain('3');
    expect(bubble).toContain('A5.0');
    expect(bubble).toContain('D-3 Floating shelf at range wall');
    expect(bubble).toContain('SCALE: NTS');
  });

  it('the Empty state offers + New detail', () => {
    const html = render(<DetailCanvas detail={null} tool={null} onNew={() => {}} />);
    const empty = text(elements(html, 'detail-empty')[0].inner);
    expect(empty).toContain('No details yet. Start one with New detail.');
    expect(empty).toContain('+ New detail');
  });

  it('the status bar shows View, Scale, Line role, Parts and Warnings', () => {
    const parts = Array.from({ length: 8 }, (_, i) => ({ ...board().parts[0], id: id(20 + i) }));
    const hatches = Array.from({ length: 3 }, (_, i) => ({
      id: id(30 + i),
      pattern: 'wood' as const,
      libraryHatchId: null,
      shapeId: id(40),
      layer: L,
    }));
    const all = text(
      render(<DetailStatusBar detail={board({ start: 'cut', parts, hatches })} role="cut" />),
    );
    for (const w of [
      'View',
      'Detail D-3 · section',
      'Scale',
      'NTS',
      'Line role',
      'Cut 0.50',
      'Parts',
      '8 · 3 hatches',
      'Warnings',
      '100%',
    ])
      expect(all).toContain(w);
    expect(text(render(<DetailStatusBar detail={board()} role="hidden" />))).toContain(
      'Detail D-3',
    );
  });

  // EZD-812 adds the Underlay start tile.
  it('New detail has the Blank, Parts, Underlay and Copy saved detail start tiles, Title, Scale and Create', () => {
    const all = text(
      render(
        <NewDetailDialog scales={['1-1/2', '3', 'nts']} onCreate={() => {}} onCancel={() => {}} />,
      ),
    );
    // EZD-814 adds Copy saved detail.
    expect(all).not.toContain('Cut from model');
    for (const w of [
      'New detail',
      'Copy saved detail',
      'Blank',
      'Parts',
      'Underlay',
      'Title',
      'Scale',
      'Create',
      'Cancel',
    ])
      expect(all).toContain(w);
  });
});

// Board S10Detail rail (Check above Help at the bottom); Settled "Rail" (the standard rail minus Catalog); 04 Tool rail
// "Check | Every editor tab", "Help | Every editor tab".
describe('EZD-801 detail rail bottom group', () => {
  it('is Check above Help, the same buttons as the plan rail, with the given keys', () => {
    const bottom = detailRailBottom({ check: 'K1', help: 'K2' });
    expect(bottom.map((t) => t.id)).toEqual(['check', 'help']);
    expect(bottom).toEqual([checkRailTool('K1'), helpRailTool('K2')]);
    expect(bottom.map((t) => t.icon)).toEqual(['rule', 'help']);
  });

  it('Check and Help return to the Plan tab, which runs the check or opens Help', () => {
    expect(railTarget(P, 'check')).toBe(`/projects/${P}?tool=check`);
    expect(railTarget(P, 'help')).toBe(`/projects/${P}?tool=help`);
    expect(planRequest('check')).toBe('check');
    expect(planRequest('help')).toBe('help');
    expect(planRequest('wall')).toBe('tool');
  });

  it('the editor rail shows Check then Help after the Detail tool, and no Catalog', () => {
    const html = render(<DetailEditor projectId={P} detailId={null} navigate={() => {}} />);
    const labels = [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]);
    const detail = labels.indexOf('Detail callout');
    const check = labels.indexOf('Check');
    const help = labels.indexOf('Help');
    expect(detail).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(detail);
    expect(help).toBeGreaterThan(check);
    expect(labels).not.toContain('Catalog');
  });
});

// 03c detail (vault/build/assumptions/EZD-801.md Settled "Where details live": data validated by the geometry schema;
// a title of 1 to 120 characters, text without control characters, at most 50 layers); AC-EZD-801-1 (the detail saves
// and reopens with its content, so an edit the server would refuse is never applied).
describe('EZD-801 detail edits the schema refuses', () => {
  const D = id(20);
  const apply = (objects: Map<string, ObjectValue>, next: DetailData) => {
    const change = detailEdit(D, next);
    if (change !== null && change.value !== null && change.value !== undefined)
      objects.set(change.id, change.value);
    return change;
  };

  it('a 121-character title is not applied; the stored detail stays valid and shown', () => {
    const objects = new Map<string, ObjectValue>([[D, value(board())]]);
    const long = 'A'.repeat(121);
    expect(apply(objects, { ...board(), title: long })).toBeNull();
    expect(detailOf(objects, D)?.title).toBe('D-3 Floating shelf at range wall');
    expect(detailsOf(objects).map((d) => d.id)).toEqual([D]);
    // 120 characters is the cap and is applied.
    expect(apply(objects, { ...board(), title: 'B'.repeat(120) })).not.toBeNull();
    expect(detailOf(objects, D)?.title).toBe('B'.repeat(120));
  });

  it('a keynote or step with a tab or line break is saved as one line and stays shown', () => {
    const objects = new Map<string, ObjectValue>([[D, value(board())]]);
    const k = withKeynoteText(board(), id(3), 'White oak\tshelf');
    expect(apply(objects, k)).not.toBeNull();
    expect(detailOf(objects, D)?.keynotes[0]?.text).toBe('White oak shelf');
    const s = withStepText(k, id(4), 'Open wall\r\nadd blocking');
    expect(apply(objects, s)).not.toBeNull();
    expect(detailOf(objects, D)?.steps[0]?.text).toBe('Open wall add blocking');
  });

  it('a 51st layer is not applied, and the Layers tab offers no Add layer at 50', () => {
    let d = board();
    for (let n = d.layers.length; n < DETAIL_LAYERS_MAX; n += 1)
      d = withNewLayer(d, id(100 + n), `Layer ${n + 1}`);
    expect(d.layers).toHaveLength(50);
    expect(detailEdit(D, d)).not.toBeNull();
    expect(detailEdit(D, withNewLayer(d, id(999), 'Layer 51'))).toBeNull();
    const tabs = (layers: DetailData) =>
      render(
        <DetailLeftPanel
          tab="layers"
          onTab={() => {}}
          detail={layers}
          details={[]}
          library={[]}
          currentId={null}
          onOpen={() => {}}
          role="cut"
          onRole={() => {}}
          hatch={{ pattern: 'wood', libraryHatchId: null }}
          onHatch={() => {}}
          edit={() => {}}
        />,
      );
    expect(text(tabs(d))).not.toContain('Add layer');
    expect(text(tabs(board()))).toContain('Add layer');
  });

  it('the inspector Title stops at 120 characters; New detail refuses a title the schema refuses', () => {
    expect(DETAIL_TITLE_MAX).toBe(120);
    const html = render(<DetailInspector detail={board()} edit={() => {}} />);
    expect(html).toMatch(
      /data-testid="detail-title"[^>]*maxLength="120"|maxLength="120"[^>]*data-testid="detail-title"/i,
    );
    const make = (title: string) =>
      createDetail({
        id: D,
        number: 1,
        title,
        scale: 'nts',
        start: 'blank',
        layerId: L,
        layerName: 'Layer 1',
      });
    expect(make('X'.repeat(121))).toBeNull();
    expect(make('Shelf\tat range')?.value?.data).toMatchObject({ title: 'Shelf at range' });
  });
});

// EZD-809 (AC-EZD-809-1; S10 Layout "Inspector: ... Sheet, warning, Keynotes"; S10 Controls Warning row with fix link,
// Warning marker, Status bar fields "Warnings count opens the warning"; board S10Detail warning card "Leader 4 points
// to empty space" / "Snap to blocking", status "Warnings 1"; vault/build/assumptions/EZD-809.md Settled "Fix link and
// warning text", "leader_snap_tolerance defaults to Not set"). The click on a real canvas is in
// app/e2e/detail-legibility.spec.ts.
describe('EZD-809 legibility warnings markup', () => {
  const SHAPE = id(60);
  const LEADER = id(61);
  const KEYNOTE = id(62);
  // The board's case: keynote 4's leader ends 3" off the "2x8 blocking" line, at 3" = 1'-0".
  const offBlocking = (): DetailData =>
    board({
      scale: '3',
      shapes: [
        { id: SHAPE, role: 'cut', layer: L, kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
      ],
      parts: [
        {
          id: id(63),
          name: '2x8 blocking',
          size: 'between studs, 16" o.c.',
          qty: 3,
          existing: false,
          libraryPartId: null,
          shapeIds: [SHAPE],
        },
      ],
      keynotes: [
        { id: KEYNOTE, number: 4, text: '2x8 blocking at 54" AFF, each bay', bubble: { x: 8, y: 6 } },
      ],
      leaders: [
        {
          id: LEADER,
          points: [
            { x: 4, y: 3 },
            { x: 8, y: 6 },
          ],
          attachedTo: null,
          text: '',
          partId: null,
          keynoteId: KEYNOTE,
          layer: L,
        },
      ],
    });

  it('AC-EZD-809-1: the inspector shows the warning with its distance and "Snap to blocking", before Keynotes', () => {
    const d = offBlocking();
    const html = render(
      <DetailInspector detail={d} edit={() => {}} legibility={legibilityOf(d, 1 / 16)} />,
    );
    const rows = elements(html, 'detail-warning');
    expect(rows).toHaveLength(1);
    // The row's three lines, in order (the markup helper joins them without spaces).
    expect(text(rows[0].inner)).toBe(
      'Leader 4 points to empty space' + 'Ends 3" from the nearest line.' + 'Snap to blocking',
    );
    expect(text(elements(html, 'detail-warning-fix')[0].inner)).toBe('Snap to blocking');
    expect(html.indexOf('data-testid="detail-warnings"')).toBeGreaterThan(
      html.indexOf('data-testid="detail-sheet"'),
    );
    expect(html.indexOf('data-testid="detail-warnings"')).toBeLessThan(
      html.indexOf('data-testid="detail-keynotes"'),
    );
  });

  it('AC-EZD-809-1: after the fix the detail has no warning and no Warnings section', () => {
    const d = offBlocking();
    const fixed = snapLeader(d, legibilityOf(d, 1 / 16).warnings[0]!)!;
    const html = render(
      <DetailInspector detail={fixed} edit={() => {}} legibility={legibilityOf(fixed, 1 / 16)} />,
    );
    expect(elements(html, 'detail-warnings')).toHaveLength(0);
  });

  it('view only: the warning shows without its fix link', () => {
    const d = offBlocking();
    const html = render(<DetailInspector detail={d} legibility={legibilityOf(d, 1 / 16)} />);
    expect(text(elements(html, 'detail-warning')[0].inner)).toContain(
      'Leader 4 points to empty space',
    );
    expect(elements(html, 'detail-warning-fix')).toHaveLength(0);
  });

  it('the opened warning is marked', () => {
    const d = offBlocking();
    const legibility = legibilityOf(d, 1 / 16);
    const html = render(
      <DetailInspector
        detail={d}
        edit={() => {}}
        legibility={legibility}
        openWarning={{ id: legibility.warnings[0]!.id }}
      />,
    );
    expect(html).toMatch(/data-testid="detail-warning"[^>]*data-open=""/);
  });

  it('Not set: "Leader check is off until set" with the Set in Defaults link, or a line to ask', () => {
    const d = offBlocking();
    const off = legibilityOf(d, null);
    const manager = render(
      <DetailInspector detail={d} edit={() => {}} legibility={off} canManageDefaults />,
    );
    expect(elements(manager, 'detail-warning')).toHaveLength(0);
    expect(text(elements(manager, 'detail-leader-check-off')[0].inner)).toBe(
      'Leader check is off until set Set in Defaults',
    );
    expect(manager).toMatch(/<a[^>]*href="\/settings\/defaults"/);
    const other = render(<DetailInspector detail={d} edit={() => {}} legibility={off} />);
    expect(text(elements(other, 'detail-leader-check-off')[0].inner)).toBe(
      'Leader check is off until set Not set in Defaults. Ask your supervisor.',
    );
    expect(other).not.toContain('href="/settings/defaults"');
  });

  it('crossing leaders and a label on linework read as worded, with no fix link', () => {
    const d = board({
      scale: '3',
      shapes: [
        { id: SHAPE, role: 'cut', layer: L, kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
      ],
      texts: [
        { id: id(64), position: { x: 5, y: 0 }, text: 'STEEL ROD', paperSize: '1/8', layer: L },
      ],
      leaders: [
        [
          { x: 0, y: 2 },
          { x: 4, y: 6 },
        ],
        [
          { x: 0, y: 6 },
          { x: 4, y: 2 },
        ],
      ].map((points, i) => ({
        id: id(65 + i),
        points,
        attachedTo: null,
        text: '',
        partId: null,
        keynoteId: null,
        layer: L,
      })),
    });
    const html = render(
      <DetailInspector detail={d} edit={() => {}} legibility={legibilityOf(d, null)} />,
    );
    expect(elements(html, 'detail-warning').map((r) => text(r.inner))).toEqual([
      'Leaders 1 and 2 cross',
      'Label sits on linework',
    ]);
    expect(elements(html, 'detail-warning-fix')).toHaveLength(0);
  });

  it('the status bar counts the warnings; with any, the count is a button', () => {
    const none = render(<DetailStatusBar detail={board()} role="cut" />);
    expect(text(elements(none, 'detail-warning-count')[0].inner)).toBe('0');
    expect(none).not.toMatch(/<button[^>]*data-testid="detail-warning-count"/);
    const one = render(
      <DetailStatusBar detail={board()} role="cut" warnings={1} onOpenWarning={() => {}} />,
    );
    expect(one).toMatch(
      /<button[^>]*aria-label="Warnings: 1"[^>]*data-testid="detail-warning-count"[^>]*>1<\/button>/,
    );
  });
});
