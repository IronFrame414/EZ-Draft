// EZD-3104 (2.5D build spec "Cabinets: count by code, with where each sits", "Devices and connections"; AC-EZD-3104-1,
// -2; wording for Josh, vault/build/assumptions/EZD-3104.md): the Takeoff screen names a cabinet line's code and where
// it sits, and a connection line's kind, from the screen's own messages.
import { describe, expect, it } from 'vitest';
import type { TakeoffViewLine } from '../../lib/takeoff/takeoff-lines';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { cabinetKeyParts, lineLabel, type T } from './labels';

const PREFIXES: readonly string[] = SCREEN_MESSAGES['takeoff-screen'];
const sent = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
) as Record<string, unknown>;
// Only the words the screen is sent: a key it is not sent reads back as itself.
const t: T = (key) => (typeof sent[key] === 'string' ? (sent[key] as string) : key);

const WALL = '5a3d0000-0000-4000-8000-000000000001';
const RUN = '5a3d0000-0000-4000-8000-000000000099';
const line = (item: string, key: string | null): TakeoffViewLine => ({
  id: `-|x|${item}|${key ?? ''}`,
  roomId: null,
  roomName: null,
  trade: 'cabinets',
  item,
  key,
  unit: 'EA',
  qty: 1,
  waste: null,
  total: 1,
  order: null,
  sourceIds: [],
});

describe('EZD-3104 line labels', () => {
  it('a cabinet line names its code and its wall or run', () => {
    expect(lineLabel(line('cabinet', `B18|north:${WALL}`), t)).toBe('Cabinet · B18 · North wall');
    expect(lineLabel(line('cabinet', `REF36|east:${WALL}`), t)).toBe('Cabinet · REF36 · East wall');
    expect(lineLabel(line('cabinet', `T2484|south:${WALL}`), t)).toBe(
      'Cabinet · T2484 · South wall',
    );
    expect(lineLabel(line('cabinet', `B15|west:${WALL}`), t)).toBe('Cabinet · B15 · West wall');
    expect(lineLabel(line('cabinet', `B24|island:${RUN}`), t)).toBe('Cabinet · B24 · Island');
    expect(lineLabel(line('cabinet', `B24|peninsula:${RUN}`), t)).toBe('Cabinet · B24 · Peninsula');
    expect(lineLabel(line('cabinet', `B24|run:${RUN}`), t)).toBe(
      'Cabinet · B24 · Free-standing run',
    );
  });

  it('a cabinet line stored before EZD-3104 (the code alone) reads as before', () => {
    expect(lineLabel(line('cabinet', 'B36'), t)).toBe('Cabinet · B36');
    expect(cabinetKeyParts('B36')).toEqual({ code: 'B36', where: null });
  });

  it('a code holding a bar keeps it: only the last bar starts the host', () => {
    expect(cabinetKeyParts(`A|B|north:${WALL}`).code).toBe('A|B');
  });

  it('a connection line names its kind', () => {
    expect(lineLabel(line('connection', 'water'), t)).toBe('Connection · Water supply');
    expect(lineLabel(line('connection', 'drain'), t)).toBe('Connection · Drain');
    expect(lineLabel(line('connection', 'gas'), t)).toBe('Connection · Gas');
    expect(lineLabel(line('connection', 'electric'), t)).toBe('Connection · Electric');
  });

  it('the new device types read their names', () => {
    expect(lineLabel(line('device', 'receptacle_gfci'), t)).toBe('Device · GFCI receptacle');
    expect(lineLabel(line('device', 'receptacle_dedicated'), t)).not.toContain('office.');
    expect(lineLabel(line('device', 'receptacle_floor'), t)).not.toContain('office.');
    expect(lineLabel(line('device', 'wall_sconce'), t)).not.toContain('office.');
    expect(lineLabel(line('device', 'ice_maker_box'), t)).not.toContain('office.');
  });
});

// EZD-3111 (2.5D build spec "Electrical boxes: one per device by box type"; wording for Josh,
// vault/build/assumptions/EZD-3111.md): a box line is named by its box type alone, from the screen's own messages.
describe('EZD-3111 box line labels', () => {
  it('each box type reads its own name', () => {
    expect(lineLabel(line('box', 'wall'), t)).toBe('Wall box');
    expect(lineLabel(line('box', 'ceiling'), t)).toBe('Ceiling box');
    expect(lineLabel(line('box', 'fan_rated'), t)).toBe('Fan-rated box');
    expect(lineLabel(line('box', 'floor'), t)).toBe('Floor box');
  });

  it('a box line with a key it does not know reads the item name and the key', () => {
    expect(lineLabel(line('box', 'odd'), t)).toBe('Electrical box · odd');
  });
});
