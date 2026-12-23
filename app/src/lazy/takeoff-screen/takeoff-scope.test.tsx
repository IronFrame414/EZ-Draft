// EZD-3097 (AC-EZD-3097-4; audit decision 7 "Takeoff counts every non-demo wall": "new work only" stays as a view
// option; vault/build/assumptions/EZD-3097.md): the Takeoff screen starts on all work, "Show  All work | New work only"
// switches the working copy's takeoff to new work only and back, and the choice never changes the model. The model is
// AC-EZD-3097-1's room: 120" x 96" inside four Existing walls 96" high, nothing New; all work gives paint walls
// 2 x (120 + 96) x 96 / 144 = 288.0 SF, new work only gives no line.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { FeatureReady } from '../../editor/features/types';
import type { Objects } from '../../editor/model/patches';
import { MessagesProvider } from '../../lib/messages';
import { viewLinesOf } from '../../lib/takeoff/takeoff-lines';
import {
  TAKEOFF_UI_START,
  createTakeoffUi,
  type TakeoffUiState,
} from '../../lib/takeoff/takeoff-ui';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import * as job from '../../workers/takeoff-job';
import { TakeoffTable, chooseScope } from './TakeoffTable';
import { liveTakeoffInput, type TakeoffPartProps } from './use-takeoff-screen';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(0x01);
const ROOM = uid(0x31);

const wall = (a: [number, number], b: [number, number]) => ({
  type: 'wall',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } },
    status: 'existing',
    level: LEVEL,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'center',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  },
});

const model = (): Objects =>
  new Map<string, unknown>([
    [
      LEVEL,
      {
        type: 'floor',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: { name: 'First floor', order: 1, heightToNext: null },
      },
    ],
    [uid(0x11), wall([-2.25, -2.25], [122.25, -2.25])],
    [uid(0x12), wall([122.25, -2.25], [122.25, 98.25])],
    [uid(0x13), wall([122.25, 98.25], [-2.25, 98.25])],
    [uid(0x14), wall([-2.25, 98.25], [-2.25, -2.25])],
    [
      ROOM,
      {
        type: 'room',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          geometry: {
            boundary: [
              { x: 0, y: 0 },
              { x: 120, y: 0 },
              { x: 120, y: 96 },
              { x: 0, y: 96 },
            ],
          },
          status: 'existing',
          level: LEVEL,
          attributes: {
            name: 'Den',
            floorLevel: 0,
            photos: [],
            roomType: 'living',
            floorFinish: '',
            ceilingType: null,
            ceiling: null,
          },
          closureOverride: null,
        },
      },
    ],
  ]) as unknown as Objects;

function props(state: Partial<TakeoffUiState> = {}) {
  const objects = model();
  const applyEdit = vi.fn();
  const ready = {
    session: {
      store: { getState: () => ({ objects }), subscribe: () => () => {}, applyEdit },
      defaults: { get: () => ({}), subscribe: () => () => {}, refresh: vi.fn(async () => {}) },
      model: { lockEpoch: 1, project: { name: 'Den remodel' } },
    },
    controllers: {
      selection: { select: vi.fn() },
      plan: { handle: { showObject: vi.fn(() => true) } },
    },
  } as unknown as FeatureReady;
  const ui = createTakeoffUi();
  ui.update({ status: 'ready', lines: [], computedAt: '2026-12-22T15:00:00Z', ...state });
  const p: TakeoffPartProps = {
    ui,
    ready,
    projectId: uid(0x99),
    mayEdit: true,
    canSeeCosts: false,
  };
  return { p, objects, applyEdit };
}

const draw = (p: TakeoffPartProps) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <TakeoffTable {...p} />
    </MessagesProvider>,
  );
const tab = (html: string, id: string) =>
  html.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? '';

// The working copy's lines in the screen's current scope, as the live takeoff computes them.
const liveLines = (p: TakeoffPartProps) =>
  viewLinesOf(job.runTakeoff(liveTakeoffInput(job, p.ready, p.ui.get().scope)) as unknown[]);
const paintWalls = (p: TakeoffPartProps) =>
  liveLines(p).filter((l) => l.roomId === ROOM && l.item === 'paint_walls');

describe('EZD-3097 Takeoff screen scope', () => {
  it('the control’s words are in the Takeoff screen’s messages', () => {
    expect(messages['office.takeoff.scope']).toBe('Show');
    expect(messages['office.takeoff.scope_all']).toBe('All work');
    expect(messages['office.takeoff.scope_new']).toBe('New work only');
  });

  it('AC-EZD-3097-4: the screen starts on all work; the all-work takeoff has the 288.0 SF paint walls line', () => {
    expect(TAKEOFF_UI_START.scope).toBe('all');
    const { p } = props();
    expect(p.ui.get().scope).toBe('all');
    const html = draw(p);
    expect(html).toContain('Show');
    expect(tab(html, 'takeoff-scope-all')).toContain('aria-checked="true"');
    expect(tab(html, 'takeoff-scope-new')).toContain('aria-checked="false"');
    expect(html).toContain('All work');
    expect(html).toContain('New work only');
    expect(paintWalls(p)).toHaveLength(1);
    expect(paintWalls(p)[0]).toMatchObject({ qty: 288, unit: 'SF' });
  });

  it('AC-EZD-3097-4: the control switches to new work only and back, and never changes the model', () => {
    const { p, objects, applyEdit } = props();
    const before = structuredClone([...objects]);

    chooseScope(p, 'new');
    expect(p.ui.get().scope).toBe('new');
    let html = draw(p);
    expect(tab(html, 'takeoff-scope-new')).toContain('aria-checked="true"');
    expect(tab(html, 'takeoff-scope-all')).toContain('aria-checked="false"');
    expect(liveLines(p)).toEqual([]);

    chooseScope(p, 'all');
    expect(p.ui.get().scope).toBe('all');
    html = draw(p);
    expect(tab(html, 'takeoff-scope-all')).toContain('aria-checked="true"');
    expect(paintWalls(p)[0]).toMatchObject({ qty: 288 });

    expect(applyEdit).not.toHaveBeenCalled();
    expect([...objects]).toEqual(before);
  });

  it('the job input names the scope; anything but new reads as all', () => {
    const { p } = props();
    expect(liveTakeoffInput(job, p.ready, 'new')).toMatchObject({ scope: 'new' });
    const input = liveTakeoffInput(job, p.ready, 'all') as Record<string, unknown>;
    expect(input.scope).toBe('all');
    expect(job.runTakeoff({ ...input, scope: 'other' })).toEqual(job.runTakeoff(input));
  });

  it('a sent version’s stored takeoff is all work: the control rests on All work and is off', () => {
    const { p } = props({
      source: { kind: 'version', id: uid(0x77), label: 'Version 1' },
      scope: 'new',
    });
    const html = draw(p);
    expect(tab(html, 'takeoff-scope-all')).toContain('aria-checked="true"');
    expect(tab(html, 'takeoff-scope-all')).toContain('disabled');
    expect(tab(html, 'takeoff-scope-new')).toContain('disabled');
  });
});
