// EZD-653 (Q-0789; phase-57 EZD-653 "A Fireplaces section in the Fixtures panel: Masonry fireplace, Factory-built
// fireplace, Masonry heater, placed against a wall like a fixture with the View's status"; AC-EZD-653-1;
// vault/build/assumptions/EZD-653.md): the Fixtures tool's fireplace click and the object it places. Pure: no React, no
// DOM.
//
// A click near a wall (within the snap reach) places the chosen construction with its back on that wall's face, on
// the side clicked, its opening facing into the room (placeFireplaceOnWall). A click off every wall places nothing.
// The fireplace takes the View's status and the open floor's level, and starts with FIREPLACE_DEFAULTS
// (vault/build/assumptions/EZD-653.md Open "Starting values"), its Code values not set.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type FireplaceConstruction,
  type FireplaceData,
  type ModelObject,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import { placeFireplaceOnWall } from '@ezdraft/geometry/fireplaces';
import type { Change } from '../model/patches';

type Attributes = FireplaceData['attributes'];

const CODE_NOT_SET = {
  fireboxDepth: null,
  rumford: null,
  hearthThickness: null,
  extensionThickness: null,
  fireboxFloorAbove: null,
  mantelHeight: null,
  mantelProjection: null,
  nearestTrim: null,
  manufacturerModel: null,
} as const;

/**
 * A new fireplace's values by construction: a 36 in. by 24 in. wood-burning opening (6 sq ft) with the hearth
 * extension RC-089 asks of it (20 in. in front, 12 in. each side) and exterior air (RC-107). A masonry fireplace or
 * heater has a masonry chimney and a masonry veneer surround; a factory-built one a factory-built chimney and a tile
 * surround.
 */
export const FIREPLACE_DEFAULTS: Readonly<Record<FireplaceConstruction, Attributes>> = {
  masonry: {
    construction: 'masonry',
    fuel: 'wood',
    openingWidth: 36,
    openingHeight: 24,
    hearthFront: 20,
    hearthSides: 12,
    chimney: 'masonry',
    surround: 'masonry_veneer',
    glassDoors: false,
    exteriorAir: true,
    ...CODE_NOT_SET,
  },
  factory_built: {
    construction: 'factory_built',
    fuel: 'wood',
    openingWidth: 36,
    openingHeight: 24,
    hearthFront: 20,
    hearthSides: 12,
    chimney: 'factory_built',
    surround: 'tile',
    glassDoors: false,
    exteriorAir: true,
    ...CODE_NOT_SET,
  },
  masonry_heater: {
    construction: 'masonry_heater',
    fuel: 'wood',
    openingWidth: 36,
    openingHeight: 24,
    hearthFront: 20,
    hearthSides: 12,
    chimney: 'masonry',
    surround: 'masonry_veneer',
    glassDoors: false,
    exteriorAir: true,
    ...CODE_NOT_SET,
  },
};

/** The change that places a `construction` fireplace against the wall nearest `at`, or null when no wall is near. */
export function placeFireplace(
  construction: FireplaceConstruction,
  at: Point,
  ctx: {
    level: string;
    objects: readonly ModelObject[];
    newId: () => string;
    captureIn: number;
    status: ObjectStatus;
  },
): Change | null {
  const base: FireplaceData = {
    geometry: { center: { x: at.x, y: at.y }, axis: { x: 1, y: 0 } },
    status: ctx.status,
    level: ctx.level,
    attributes: { ...FIREPLACE_DEFAULTS[construction] },
  };
  const data = placeFireplaceOnWall({ data: base, at, objects: ctx.objects, captureIn: ctx.captureIn });
  if (data === null) return null;
  const id = ctx.newId();
  const parsed = parseStoredObject({
    id,
    type: 'fireplace',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'fireplace',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
