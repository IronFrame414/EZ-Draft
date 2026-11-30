// EZD-1919: the Fixtures tool (EZD-234; S03 Fixtures; Q-0704; AC-EZD-234-1, -2, -5): places the panel's choice at
// each click. Placing runs in `fixturesModule`, loaded when the tool is turned on or a fixture first moves; a click
// before it is there places nothing. After a move, the moved appliances' linked utility points that stayed are
// listed in `ui.utilities` (move.ts) until the next edit or Close.
// EZD-2044 (Q-0923; AC-EZD-2044-5): a shower head or handle is placed as blocking is, on the raw point against the
// walls, and a click off every wall says so.
import { isWallFixtureKind } from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { snapMarker, type FixtureChoice } from '../index';
import { fixturesModule } from '../fixtures-module';
import { EMPTY_FRAME, NO_CONTEXT, captureIn, freeSnap, newStatus, type DrawingCore } from './core';
import type { ToolDriver } from './driver';

export type FixturesTool = { id: 'fixtures'; state: null };

// A mouse press, or a touch lift, places the panel's choice at the snapped point.
function onFixturePointer(c: DrawingCore, event: PlanPointerEvent): void {
  const level = c.level;
  if (level === null) return;
  const result = freeSnap(c, event.model);
  c.lastSnap = result;
  c.lastContext = NO_CONTEXT;
  const place = event.pointerType === 'touch' ? event.kind === 'up' : event.kind === 'down';
  const mod = fixturesModule.peek();
  const choice = c.ui.fixtureChoice;
  // EZD-233 (AC-EZD-233-2): a saved group places a copy centred on the snapped point, as one edit, and selects it.
  if (place && mod !== undefined && choice?.type === 'saved_group') {
    const { objects, numberHighs } = c.store.getState();
    const r = mod.placeSavedGroup(
      { objects, level, ids: [], newId: c.newId, highs: numberHighs },
      choice.payload,
      result.point,
    );
    if (!r.ok) c.deps.onMessage(r.messageKey);
    else if (r.changes.length > 0) {
      c.utilitiesSeq += 1;
      c.store.applyEdit(r.changes);
      c.setUi({ utilities: null });
    }
    c.emitFrame();
    return;
  }
  if (place && mod !== undefined && choice !== null) {
    // EZD-227: blocking takes the raw point, so the side of the wall it was clicked on is kept.
    const isBlocking = choice.type === 'blocking';
    const onWall = choice.type === 'fixture' && isWallFixtureKind(choice.kind);
    const change = mod.placeFixture(choice, isBlocking || onWall ? event.model : result.point, {
      level,
      objects: isBlocking || onWall ? c.walls : c.loose,
      newId: c.newId,
      captureIn: captureIn(c),
      status: newStatus(c),
    });
    if (change === null)
      c.deps.onMessage(
        isBlocking
          ? 'office.fixtures.blocking_invalid'
          : onWall
            ? 'office.fixtures.wall_fixture_invalid'
            : 'office.fixtures.invalid',
      );
    else {
      c.utilitiesSeq += 1;
      c.store.applyEdit([change]);
      c.setUi({ utilities: null });
    }
  }
  c.emitFrame();
}

export function setFixtureChoice(c: DrawingCore, choice: FixtureChoice): void {
  if (c.disposed) return;
  // EZD-743: a duct run choice turns on the Duct run tool with its kind and size.
  if (choice.type === 'duct') {
    c.ductSpec = { size: choice.size };
    c.selectTool('duct');
    return;
  }
  c.setUi({ fixtureChoice: choice });
}

export function dismissUtilities(c: DrawingCore): void {
  if (c.disposed) return;
  c.utilitiesSeq += 1;
  c.setUi({ utilities: null });
}

// The panel's starting choice comes with the module.
function loadFixtures(c: DrawingCore): void {
  fixturesModule.load().then(
    (m) => {
      if (!c.disposed && c.ui.fixtureChoice === null)
        c.setUi({ fixtureChoice: m.DEFAULT_FIXTURE_CHOICE });
    },
    () => {},
  );
}

export const fixturesDriver: ToolDriver<FixturesTool> = {
  init: () => null,
  activate: loadFixtures,
  pointer: (c, _t, event) => onFixturePointer(c, event),
  frame: (c) => ({
    ...EMPTY_FRAME,
    marker: c.lastSnap === null ? null : snapMarker(c.lastSnap, NO_CONTEXT),
    opening: null,
  }),
  escape: (c) => c.selectTool(null),
};
