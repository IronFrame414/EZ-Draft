// EZD-662 AC-EZD-662-3 ("Each kind draws the valve mark with its tag in the drawing list on the Plumbing layer, hides
// with the layer"; Settled "Layer and wording": all kinds on the Plumbing layer, the gas regulator too). Each kind is
// placed by the Valve tool in the Existing view (EZD-214: the View's status; Q-0667 Existing shown), and the plan's
// drawing list holds its 4 mark lines and its tag while Plumbing is shown, none of it with Plumbing off; the Plumbing
// lock keeps it from being picked. The floor plan sheet and the plumbing sheet print them too.
import { CURRENT_SCHEMA_VERSION, VALVE_KINDS, type ModelObject, type StoredObject } from '@ezdraft/geometry';
import { plumbingViewportDrawingList } from '../../lazy/plumbing-sheet';
import { valvePlanItems } from '../../lazy/room-fields';
import { viewportDrawingList } from '../../workers/sheet-job';
import { describe, expect, it } from 'vitest';
import type { ObjectStatus } from '@ezdraft/geometry';
import { eyeDefaults, type PhaseEyes } from '../../lib/plan/phase-view';
import { planAnnotation, planDrawingList } from '../plan/batches';
import { createPickIndex } from '../selection/pick-index';
import { placeFixture } from '../tools/fixture-tool';
import { applyChanges, baseObjects, F1, idSeq, uid } from '../tools/test-utils/fixtures';
import { valveChoice } from '../tools/valve-tool';
import { createLayerSetting, objectLayers, type LayerPhase } from './layer-setting';

const TAGS = { rpz: 'RPZ', double_check: 'DC', pvb: 'PVB', avb: 'AVB', mixing: 'TMV', gas_regulator: 'REG', backwater: 'BWV', aav: 'AAV' };

function phase(): LayerPhase {
  const eyes: PhaseEyes = eyeDefaults('existing');
  return { get: () => ({ eyes }), version: () => 0, setEye: (_s: ObjectStatus, _on: boolean) => {}, subscribe: () => () => {} };
}

// The plan passes the valves through its lazy details (controller.ts extraItems), at its annotation scale.
const PLAN_OPTIONS = { extraItems: (objs: readonly ModelObject[]) => valvePlanItems(objs, planAnnotation(1)) };

function withValves() {
  const newId = idSeq(1);
  const changes = VALVE_KINDS.map((k, n) =>
    placeFixture(valveChoice(k), { x: 30 + 20 * n, y: 40 }, { level: F1, objects: [], newId, status: 'existing' })!,
  );
  return applyChanges(baseObjects(), changes);
}

describe('EZD-662 AC-3 valves on the Plumbing layer', () => {
  it('every valve is in the Plumbing layer and its Phase layer', () => {
    for (const k of VALVE_KINDS) expect(objectLayers('valve', 'existing', k), k).toEqual(['existing', 'plumbing']);
  });

  it('each kind draws its mark and tag on the plan; Plumbing off hides them all, on shows them again', () => {
    const objects = withValves();
    const layers = createLayerSetting(phase());
    const of = (n: number) =>
      planDrawingList(objects, PLAN_OPTIONS, layers, null)!.items.filter((i) => i.objectId.toLowerCase() === uid(n + 1));
    VALVE_KINDS.forEach((k, n) => {
      const items = of(n);
      expect(items.filter((i) => i.kind === 'line'), k).toHaveLength(4);
      expect(items.flatMap((i) => (i.kind === 'text' ? [i.text] : [])), k).toEqual([TAGS[k]]);
      expect(items.every((i) => i.layer === 'existing'), k).toBe(true);
    });
    layers.setPlumbingEye(false);
    VALVE_KINDS.forEach((k, n) => expect(of(n), k).toEqual([]));
    layers.setPlumbingEye(true);
    VALVE_KINDS.forEach((k, n) => expect(of(n), k).toHaveLength(5));
  });

  it('a valve can be picked, and not while Plumbing is locked', () => {
    const objects = withValves();
    const layers = createLayerSetting(phase());
    const pick = createPickIndex();
    pick.sync(objects, F1, [], layers.selectable);
    expect(pick.has(uid(1))).toBe(true);
    layers.setLock('plumbing', true);
    const locked = createPickIndex();
    locked.sync(objects, F1, [], layers.selectable);
    expect(locked.has(uid(1))).toBe(false);
  });
});

describe('EZD-662 valves print on the floor plan and plumbing sheets', () => {
  it('each kind is in both sheet drawing lists with its tag', () => {
    const stored: StoredObject[] = [...withValves()].map(([id, v]) => ({
      id,
      type: v.type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data: v.data,
    }));
    for (const list of [viewportDrawingList(stored, F1), plumbingViewportDrawingList(stored, F1)])
      VALVE_KINDS.forEach((k, n) => {
        const items = list.items.filter((i) => i.objectId.toLowerCase() === uid(n + 1));
        expect(items.filter((i) => i.kind === 'line'), k).toHaveLength(4);
        expect(items.flatMap((i) => (i.kind === 'text' ? [i.text] : [])), k).toEqual([TAGS[k]]);
      });
  });
});
