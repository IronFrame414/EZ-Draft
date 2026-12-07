// EZD-1022 (Settled "Picking, Measure and saved views work on every shown floor"): every floor shows in 3D, and the
// editor's selection holds the open floor's objects only, so a pick on another floor's wall opens that floor and the
// wall is selected (and stays picked). Real model store, floor view and selection controller (the EZD-6001 U9 setup).
import { CURRENT_SCHEMA_VERSION, type Point } from '@ezdraft/geometry';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createFloorView } from '../../editor/floors/floors';
import { createModelStore } from '../../editor/model/model-store';
import {
  createSelectionController,
  type SelectionDeps,
} from '../../editor/selection/selection-controller';
import { baseObjects, F1, F2, uid, withWalls } from '../../editor/tools/test-utils/fixtures';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createSelectionPick3d } from './pick-3d';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });

describe('EZD-1022 a 3D pick on another floor', () => {
  it('opens the picked wall\'s floor, selects the wall and keeps the pick', () => {
    let objects: Map<string, ObjectValue> = baseObjects();
    objects.set(F2, { type: 'floor', schemaVersion: CURRENT_SCHEMA_VERSION, data: { name: 'Floor 2', order: 2 } });
    objects = withWalls(objects, 1, [pt(0, 0), pt(144, 0)], false, 'center', F1);
    objects = withWalls(objects, 2, [pt(0, 200), pt(144, 200)], false, 'center', F2);
    const store = createModelStore({ objects });
    const floors = createFloorView();
    const handle: SelectionDeps['handle'] = {
      getPixelsPerInch: () => PPI,
      screenToModel: (s) => ({ x: s.x / PPI, y: -s.y / PPI }),
      setHoverMode: () => {},
      setHoverPicker: () => {},
      setBodyLookup: () => {},
      setSelectedIds: () => {},
    };
    const selection = createSelectionController({ handle, store, drawing: null, setReceiver: () => {}, floors });
    const up = uid(2);
    const { pick, stop } = createSelectionPick3d({
      scene: { pickObjects: () => [{ id: up, type: 'wall', surface: 'right', point: new Vector3() }] },
      selection,
      openFloorOf: (id) => {
        const level = store.getState().objects.get(id)?.data.level;
        if (typeof level === 'string') floors.setOpenFloor(level);
      },
    });
    expect(floors.getState().chosenId).toBeNull();
    pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
    expect(floors.getState().chosenId).toBe(F2);
    expect(selection.getUi().ids).toEqual([up]);
    expect(pick.get().picked?.id).toBe(up);
    stop();
    selection.dispose();
  });
});
