// EZD-3090b (AC-EZD-3090b-2 "the Ceiling editor still places a light that prints on E-1"; spec additions
// 2026-12-19-model-2-5d-build-spec.md "Lighting placement": lights and fans appear on the electrical and lighting
// sheet, EZD-3078; audit decision 2: only the RCP sheet and its scope box go, the Ceiling editor stays). A recessed
// light and a ceiling fan placed with the Ceiling editor's device tools (as ceiling-devices.test.ts) draw, dark, on
// the E-1 drawing list (as electrical-sheet-gray-base.test.ts). Fixture: the 144 x 120 ROOM walls with the room
// drawn; no browser.
import { CURRENT_SCHEMA_VERSION, sheetInk, type Point, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { electricalViewportDrawingList } from '../../lazy/electrical-sheet';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent } from '../plan/input';
import { createDeviceChoice, type CeilingDeviceToolId } from './ceiling-device-tool';
import { deviceToolReceiver } from './ceiling-device-receiver';
import { placeCeilingDevice, type CeilingDeviceKind } from './fixture-tool';
import { F1, ROOM, idSeq, roomValue, uid } from './test-utils/fixtures';

const P = (x: number, y: number): Point => ({ x, y });
const click = (model: Point): PlanPointerEvent => ({ kind: 'click', model }) as unknown as PlanPointerEvent;
const lower = (s: string | undefined) => (s ?? '').toLowerCase();

function placed(tool: CeilingDeviceToolId, kind: CeilingDeviceKind, at: Point) {
  const objects = new Map(ROOM);
  objects.set(uid(60), roomValue([P(0, 0), P(144, 0), P(144, 120), P(0, 120)], 'Family room', null));
  const store = createModelStore({ objects });
  const choice = createDeviceChoice();
  choice.set(tool, kind);
  const receiver = deviceToolReceiver({
    store,
    tool,
    choice,
    chosenFloor: () => F1,
    newStatus: () => 'new',
    newId: idSeq(900),
    select: () => {},
    onMessage: () => {},
    place: placeCeilingDevice,
  });
  const before = new Set(store.getState().objects.keys());
  receiver(click(at));
  const all = [...store.getState().objects.entries()];
  const added = all.map(([id]) => id).filter((id) => !before.has(id));
  const stored: StoredObject[] = all.map(([id, v]) => ({
    id,
    type: v.type,
    schema_version: v.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    data: v.data,
  }));
  return { added, stored };
}

describe('EZD-3090b AC-EZD-3090b-2 a light placed in the Ceiling editor prints on E-1', () => {
  for (const [tool, kind] of [
    ['recessed-light', 'recessed_light'],
    ['ceiling-fan', 'ceiling_fan'],
  ] as const) {
    it(`a ${kind} placed with the ${tool} tool draws, dark, on the E-1 list`, () => {
      const { added, stored } = placed(tool, kind, P(72, 60));
      expect(added).toHaveLength(1);
      const list = electricalViewportDrawingList(stored, F1, 'proposed');
      const items = list.items.filter((i) => lower(i.objectId) === lower(added[0]));
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) expect(sheetInk(i)).toBe('#000000');
    });
  }
});
