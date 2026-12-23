// EZD-3120 (2.5D build spec "Code checks > Behavior": "A Needs data rule asks for the missing value in the
// inspector"; AC-EZD-3120-1): the inspector's Code fields on the new model shapes. A wall-hosted device stores no plan
// point and its height on its host, and a hosted cabinet box stores its host and offset; both are matched by type and
// kind (a box by its box type), so the fields a rule needs show on them as on the old shapes. Expected fields come
// from the needs map (RULE_NEEDS: NE2-078 receptacle_config and receptacle_amps on a receptacle).
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../schema';
import { fieldsForRule, objectCodeFields, targetMatches } from './index';

const WALL = 'f0000000-0000-4000-8000-000000000001';
const LEVEL = 'f0000000-0000-4000-8000-000000000002';

const hostedDevice = (kind: string): ModelObject =>
  ({
    id: 'f0000000-0000-4000-8000-000000000010',
    type: 'device',
    data: {
      geometry: { host: { kind: 'wall', wallId: WALL, side: 'left', offset: 60, height: 42 } },
      status: 'new',
      level: LEVEL,
      attributes: { kind },
    },
  }) as ModelObject;

const pointDevice = (kind: string): ModelObject =>
  ({
    id: 'f0000000-0000-4000-8000-000000000011',
    type: 'device',
    data: { geometry: { point: { x: 60, y: 0 } }, status: 'new', level: LEVEL, attributes: { kind, height: 42 } },
  }) as ModelObject;

const hostedBox = (boxType: string): ModelObject =>
  ({
    id: 'f0000000-0000-4000-8000-000000000020',
    type: 'cabinet_box',
    data: {
      geometry: { host: { kind: 'wall', wallId: WALL, side: 'left' }, offset: 48 },
      status: 'new',
      level: LEVEL,
      attributes: {
        code: 'SB36',
        boxType,
        width: 36,
        depth: 24,
        height: 34.5,
        faceLayout: 'doors_2',
        hingeSide: 'pair',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
        group: 'base',
        counter: true,
      },
    },
  }) as ModelObject;

const keys = (o: ModelObject) => objectCodeFields(o).map((f) => f.key);

describe('EZD-3120 Code fields on hosted objects', () => {
  it('a wall-hosted duplex gets the same Code fields as one at a plan point, NE2-078 among them', () => {
    const hosted = keys(hostedDevice('receptacle_duplex'));
    expect(hosted).toEqual(keys(pointDevice('receptacle_duplex')));
    for (const f of fieldsForRule('NE2-078')) expect(hosted).toContain(f.key);
    expect(fieldsForRule('NE2-078').map((f) => f.key)).toEqual(['receptacle_config', 'receptacle_amps']);
  });

  it('a wall-hosted GFCI type receptacle is a receptacle: it gets the duplex Code fields', () => {
    expect(keys(hostedDevice('receptacle_gfci'))).toEqual(keys(hostedDevice('receptacle_duplex')));
  });

  it('a hosted cabinet box is matched by its type, and by its box type where a target names kinds', () => {
    const box = hostedBox('sink_base');
    expect(targetMatches({ type: 'cabinet_box' }, box)).toBe(true);
    expect(targetMatches({ type: 'cabinet_box', kinds: ['sink_base'] }, box)).toBe(true);
    expect(targetMatches({ type: 'cabinet_box', kinds: ['tall'] }, box)).toBe(false);
    expect(targetMatches({ type: 'device' }, box)).toBe(false);
    // No rule asks a value of a cabinet box, so it shows no Code section (objectCodeFields: only asked fields).
    expect(objectCodeFields(box)).toEqual([]);
  });

  it('a hosted device is matched by type and kind, whatever its host', () => {
    const d = hostedDevice('receptacle_duplex');
    expect(targetMatches({ type: 'device', kinds: ['receptacle_duplex'] }, d)).toBe(true);
    expect(targetMatches({ type: 'device', kinds: ['switch_single'] }, d)).toBe(false);
  });
});
