// EZD-801 (vault/build/assumptions/EZD-801.md Settled "Where details live": a detail is a model object that sits on no
// floor, as schema/index.ts hasLevel says): a floor's symbol key skips a project's details instead of reading a level
// they do not have, so a plan sheet of a project holding a saved detail still draws its key.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject } from '../schema';
import v7 from '../schema/samples/v7.json';
import { usedSymbols } from './symbol-key';

const L1 = '11111111-1111-4111-8111-111111111111';

function sampleDetail(): ModelObject {
  const stored = v7.objects.find((o) => o.type === 'detail');
  if (stored === undefined) throw new Error('v7.json holds no detail');
  const parsed = parseStoredObject(stored);
  if (!parsed.ok) throw new Error('the sample detail does not parse');
  return parsed.object;
}

describe('EZD-801 symbol key with a detail', () => {
  it('a floor key ignores a detail and still lists the floor symbols', () => {
    const outlet: ModelObject = {
      id: 'o1',
      type: 'device',
      data: { geometry: { point: { x: 0, y: 0 } }, status: 'new', level: L1, attributes: { kind: 'receptacle_duplex' } },
    };
    const detail = sampleDetail();
    expect(() => usedSymbols([detail, outlet], L1)).not.toThrow();
    expect(usedSymbols([detail, outlet], L1).map((s) => s.id)).toEqual(['device.receptacle_duplex']);
    expect(usedSymbols([detail], L1)).toEqual([]);
  });

  // CLAUDE.md rule 11: the Libraries settings page draws SYSTEM_SYMBOLS from this file, so a value import from the
  // schema index would put every object type's schema (detail included) in that page's first load.
  it('takes only types from the schema index', () => {
    const src = readFileSync(new URL('./symbol-key.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/^import \{[^}]*\} from '\.\.\/schema';/m);
  });
});
