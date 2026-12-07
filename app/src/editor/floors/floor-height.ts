// EZD-1022 (Q-0776): the change that types or clears a floor's floor-to-floor height. Its own file, so it loads with
// the lazy height field and not with the editor's first download (11 Budgets).
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { Change, Objects } from '../model/patches';
import { findFloor, floorData, floorHeightToNext } from './floors';

// EZD-1022: types (inches above 0) or clears (null) the floor's floor-to-floor height; null (no edit) for an id that
// is not a floor, a height that is not a finite number above 0, or the height it already has.
export function floorHeightChange(objects: Objects, id: string, inches: number | null): Change | null {
  const floor = findFloor(objects, id);
  if (floor === undefined) return null;
  if (inches !== null && !(Number.isFinite(inches) && inches > 0)) return null;
  if (floorHeightToNext(objects, floor.id) === inches) return null;
  return {
    id: floor.id,
    value: {
      type: 'floor',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: floorData(floor.name, floor.order, inches),
    },
  };
}
