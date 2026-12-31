// EZD-516 (AC-EZD-516-3 "a view-only user cannot drag a beam"; S05 Controls "Canvas click: Allowed in view only";
// S05 States "Locked / view-only ... Pan, zoom, select and measure allowed"; vault/build/assumptions/EZD-516.md
// Settled "View-only state: select and box select work, no drag"). The drawing controller reports `enabled` false for
// a user who may not edit now (drawing-shell.ts: enabled = viewer.canEdit); the selection controller then never hands
// a press on a beam set over as a drag. A real model store and pick index; the drawing controller is a fake that
// records the drags it is handed. The family room is 240" x 192"; its centred beam set covers the room's middle
// (120, 96). The real editor is proved in app/e2e/ceiling-beam-finish.spec.ts.
import { CURRENT_SCHEMA_VERSION, type BeamData, type Point } from '@ezdraft/geometry';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import type { DrawingUi } from '../tools/drawing-controller';
import { baseObjects, F1, roomValue, uid, withWalls } from '../tools/test-utils/fixtures';
import { createSelectionController, type SelectionDeps } from './selection-controller';
import { loadCeilingPick } from './pick-index';

// EZD-2227: a beam set's and an ACT grid's pick shapes load on first need (selection/ceiling-pick.ts); these tests pick
// them at once, so the module is loaded first, as it is in the editor by the time a user clicks.
beforeAll(() => loadCeilingPick());

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const BEAM_ID = uid(70);
const FAMILY = [P(0, 0), P(240, 0), P(240, 192), P(0, 192)];
// One model inch is one screen pixel, so a 40" move is well past the 10 px that starts a drag.
const ev = (kind: PlanPointerEvent['kind'], x: number, y: number): PlanPointerEvent => ({
  kind,
  model: P(x, y),
  screen: P(x, -y),
  pointerType: 'mouse',
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
});

const BEAM: BeamData = {
  geometry: { roomId: ROOM_ID, shift: P(0, 0) },
  status: 'new',
  level: F1,
  attributes: {
    placement: 'on_flat',
    heightAff: 96,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'spacing', spacing: 48 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
};

function family(): Map<string, ObjectValue> {
  const objects = withWalls(baseObjects(), 1, FAMILY, true);
  objects.set(ROOM_ID, roomValue(FAMILY, 'Family room', null));
  objects.set(BEAM_ID, {
    type: 'beam',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: BEAM as unknown as Record<string, unknown>,
  });
  return objects;
}

function setup(mayEdit: boolean) {
  const store = createModelStore({ objects: family() });
  const starts: Array<readonly string[]> = [];
  const ui: DrawingUi = {
    enabled: mayEdit,
    tool: null,
    pick: null,
    boxes: [],
    gapMessage: null,
    lastLength: null,
    doorTarget: null,
    openingWidth: null,
    entry: null,
    fixtureChoice: null,
    utilities: null,
  };
  const drawing: NonNullable<SelectionDeps['drawing']> = {
    getUi: () => ui,
    keyDown: () => false,
    selectTool: () => {},
    startDrag: (ids) => void starts.push([...ids]),
    dragPointer: () => {},
  };
  const receivers: Array<PlanPointerReceiver | null> = [];
  const controller = createSelectionController({
    handle: {
      getPixelsPerInch: () => 1,
      screenToModel: (s) => P(s.x, -s.y),
      setHoverMode: () => {},
      setHoverPicker: () => {},
      setBodyLookup: () => {},
      setSelectedIds: () => {},
    },
    store,
    drawing,
    setReceiver: (r) => void receivers.push(r),
  });
  const send = (e: PlanPointerEvent) => receivers.at(-1)!(e);
  return { store, controller, starts, send };
}

describe('EZD-516 AC-3: a view-only user cannot drag a beam', () => {
  it('view only: a click selects the beam set; a press and drag on it starts no drag and changes nothing', () => {
    const s = setup(false);
    const before = s.store.getState().objects.get(BEAM_ID);
    s.send(ev('down', 120, 96));
    s.send(ev('up', 120, 96));
    expect(s.controller.getUi().ids).toEqual([BEAM_ID]);

    s.send(ev('down', 120, 96));
    s.send(ev('move', 160, 96));
    s.send(ev('up', 160, 96));
    expect(s.starts).toHaveLength(0);
    expect(s.store.getState().objects.get(BEAM_ID)).toBe(before);
    expect(s.store.getState().past).toHaveLength(0);
  });

  it('an editor: the same press and drag hands the beam set to the drag', () => {
    const s = setup(true);
    s.send(ev('down', 120, 96));
    s.send(ev('up', 120, 96));
    expect(s.controller.getUi().ids).toEqual([BEAM_ID]);
    s.send(ev('down', 120, 96));
    s.send(ev('move', 160, 96));
    expect(s.starts).toEqual([[BEAM_ID]]);
  });
});
