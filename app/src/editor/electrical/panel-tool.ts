// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position": "The panel is placed on a wall from the
// Electrical device toolbar, as a "Panel" item in the EZD-602 style, and drawn with the standard panel mark (Q-0705)";
// Open rows "Panel toolbar item" override): the Panel tool. While it is armed, a plan click on or near a wall puts a
// panel on that wall, half an inch behind the face on the clicked side, so the code rules read it as facing that side
// (packages/geometry/src/code-check/rules/nec-100-230-1/panel.ts: a point offset toward a face faces it). The panel
// placed is the first one not yet on a wall; when every panel is on a wall, the first panel in the list (the main
// panel) moves. One change, so one undo step. Pure: no React, no DOM.
import { parseStoredObject, type ModelObject, type Point } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Change, Objects } from '../model/patches';
import { openFloorId } from '../plan/batches';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { sameId } from '../shared/ids';
import { panelPointAt, panelSpot } from './panel-place';

type Panel = Extract<ModelObject, { type: 'panel' }>;

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'panel' && v.type !== 'wall') continue;
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

/** The change a Panel tool click makes, or null when the click is on no wall or the model has no panel. */
export function placePanelChange(objects: Objects, level: string, at: Point): Change | null {
  const list = parsed(objects);
  const panels = list.filter((o): o is Panel => o.type === 'panel');
  // Main panels (no parent) first, as the left panel lists them.
  const ordered = [
    ...panels.filter((p) => p.data.attributes.parentPanel === null),
    ...panels.filter((p) => p.data.attributes.parentPanel !== null),
  ];
  const panel = ordered.find((p) => panelSpot(list, p) === null) ?? ordered[0];
  if (panel === undefined) return null;
  const point = panelPointAt(list, level, at);
  if (point === null) return null;
  const stored = [...objects].find(([k]) => sameId(k, panel.id));
  if (stored === undefined) return null;
  const [key, value] = stored;
  const data = value.data as { geometry: { point: Point }; level: string };
  const next = { ...value.data, level, geometry: { ...data.geometry, point } };
  const ok = parseStoredObject({ id: key, type: 'panel', schema_version: value.schemaVersion, data: next });
  if (!ok.ok) return null;
  return { id: key, value: { ...value, data: next } };
}

export type PanelToolDeps = {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  chosenFloor: () => string | null;
  select: (ids: readonly string[]) => void;
  onMessage: (key: MessageKey) => void;
};

/** The Panel tool's receiver: each click on a wall places a panel there and selects it. */
export function panelToolReceiver(deps: PanelToolDeps): PlanPointerReceiver {
  return (e: PlanPointerEvent) => {
    if (e.kind !== 'click') return;
    const objects = deps.store.getState().objects;
    const level = openFloorId(objects, deps.chosenFloor());
    if (level === null) return;
    if (![...objects.values()].some((v) => v.type === 'panel')) {
      deps.onMessage('office.electrical.panel_tool.no_panel');
      return;
    }
    const change = placePanelChange(objects, level, e.model);
    if (change === null) {
      deps.onMessage('office.electrical.panel_tool.on_wall');
      return;
    }
    deps.store.applyEdit([change]);
    deps.select([change.id]);
  };
}

