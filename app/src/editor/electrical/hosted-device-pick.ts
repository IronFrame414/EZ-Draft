// EZD-3013 (audit reversal 3; vault/build/assumptions/EZD-3013.md): where a wall or run-side device picks, its plan
// point worked out from its host (devicePlanPoint). Loaded by the pick index on first need, so the editor's first
// download keeps within its budget (CLAUDE.md rule 11; e2e EZD-2080). Pure.
// EZD-3085 (ticket "Selecting or dragging a moved symbol on the working plan acts on the device at its true
// location"): given the shown devices of its wall, a wall device the plan stacks off its spot picks where the plan
// draws it (drawing/stacked-drawing.ts stackWallSymbols, the plan's own rule).
import type { ModelObject, Point } from '@ezdraft/geometry';
import { stackWallSymbols } from '@ezdraft/geometry/drawing';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';

type Device = Extract<ModelObject, { type: 'device' }>;

/**
 * The plan point of a hosted device: against its wall for a wall host, against every object on its floor (the run
 * and its cabinets) for a run side. Null when its host is not there and it stores no point.
 */
export function hostedDevicePickPoint(
  device: Device,
  walls: ReadonlyMap<string, ModelObject>,
  onFloor: () => ModelObject[],
  wallDevices: readonly Device[] = [],
): Point | null {
  const h = device.data.geometry.host;
  if (h?.kind === 'wall') {
    const w = walls.get(h.wallId.toLowerCase());
    if (w !== undefined && wallDevices.length > 1) {
      const id = device.id.toLowerCase();
      const moved = stackWallSymbols<ModelObject>([...walls.values(), ...wallDevices], () => true).moved.find(
        (m) => m.id.toLowerCase() === id,
      );
      if (moved !== undefined) return moved.at;
    }
    return devicePlanPoint(device, w === undefined ? [] : [w]);
  }
  return devicePlanPoint(device, h?.kind === 'run_side' ? onFloor() : []);
}
