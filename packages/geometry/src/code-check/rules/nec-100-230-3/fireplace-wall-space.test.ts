// EZD-654 (vault/build/assumptions/EZD-654.md Settled "NE2-094 (a fireplace breaks wall space)"): NE2-094's wall line
// breaks at a fireplace's outline (EZD-653), as it breaks at a doorway. Expected values come from the catalog's check
// text (NE2-093 6 ft along the floor line; NE2-094 wall space unbroken by doorways and fireplaces), worked by hand.
//
// Room 240 x 120 at (100, 100), wall line from its corner (s 0) round the room, 720 in. long. Receptacles at s 6, 150,
// 294, 438 and 582, 144 apart round the room, so every point is 72 in. or less from one with nothing breaking the line.
// A masonry fireplace on the bottom wall: opening 36 in. wide, centered at x 120, firebox 20 in. deep, hearth extension
// 16 in. in front and 8 in. beyond each side. Its outline's back is the firebox depth and 8 in. of masonry behind the
// opening (28 in.), on the wall, and spans 18 + 8 = 26 in. each side of x 120: s 94 to 146. The one wall space left,
// s 146 round to s 94, has its end (s 94) 88 in. from the receptacle at s 6, more than 72.
import { describe, expect, it } from 'vitest';
import { F1, uid } from '../../../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { createRuleRegistry, runCodeCheck } from '../../engine';
import { necRuleSets100230Part3 } from './index';

const FBC9 = 'fbc9_nec2023';
const O = 100;
const at = (x: number, y: number): Point => ({ x: x + O, y: y + O });
const R1 = uid(300);
const FP = uid(650);

const room: ModelObject = {
  id: R1,
  type: 'room',
  data: {
    geometry: { boundary: [at(0, 0), at(240, 0), at(240, 120), at(0, 120)] },
    status: 'new',
    level: F1,
    attributes: { name: 'Room', floorLevel: 0, photos: [], roomType: 'bedroom', floorFinish: '', ceilingType: null, ceiling: null },
    closureOverride: null,
  },
} as ModelObject;

const rec = (n: number, point: Point): ModelObject =>
  ({
    id: uid(500 + n),
    type: 'device',
    data: { geometry: { point }, status: 'new', level: F1, attributes: { kind: 'receptacle_duplex' } },
  }) as ModelObject;
const RECS = [rec(0, at(6, 0)), rec(1, at(150, 0)), rec(2, at(240, 54)), rec(3, at(162, 120)), rec(4, at(18, 120))];

// The opening's middle 28 in. in front of the wall (firebox 20 + masonry 8), its front into the room (+y): axis (-1, 0).
const fireplace = (status = 'new'): ModelObject =>
  ({
    id: FP,
    type: 'fireplace',
    data: {
      geometry: { center: at(120, 28), axis: { x: -1, y: 0 } },
      status,
      level: F1,
      attributes: {
        construction: 'masonry',
        fuel: 'wood',
        openingWidth: 36,
        openingHeight: 24,
        hearthFront: 16,
        hearthSides: 8,
        chimney: 'masonry',
        surround: 'other',
        glassDoors: false,
        exteriorAir: false,
        fireboxDepth: 20,
        rumford: null,
        hearthThickness: null,
        extensionThickness: null,
        fireboxFloorAbove: null,
        mantelHeight: null,
        mantelProjection: null,
        nearestTrim: null,
        manufacturerModel: null,
      },
    },
  }) as ModelObject;

const registry = createRuleRegistry(necRuleSets100230Part3([FBC9]));
const results = (id: string, objects: ModelObject[]) =>
  runCodeCheck({ model: { objects }, edition: FBC9, registry, verifiedRuleIds: new Set(), project: {} }).filter(
    (r) => r.ruleId === id,
  );

describe('EZD-654 NE2-094: a fireplace breaks the wall line', () => {
  it('a receptacle across the fireplace does not serve the wall beyond it; with no fireplace the room passes', () => {
    const res = results('NE2-094', [room, fireplace(), ...RECS]);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ objectId: R1, status: 'fail' });
    expect(results('NE2-094', [room, ...RECS])).toEqual([]);
    // The break is NE2-094's, not NE2-093's.
    expect(results('NE2-093', [room, fireplace(), ...RECS])).toEqual([]);
  });

  it('a demolished fireplace breaks nothing', () => {
    expect(results('NE2-094', [room, fireplace('demo'), ...RECS])).toEqual([]);
  });
});
