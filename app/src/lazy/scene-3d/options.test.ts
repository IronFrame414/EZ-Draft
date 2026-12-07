// EZD-1010 (vault/build/assumptions/EZD-1010.md Settled "Cost delta arithmetic", "Duplicate option", "Card spec line",
// "More than one group"; EZD-1009 "Patch form and the deleted-base rule"). Expected values come from the settled worked
// example (B: 3 × $412.50 = $1,237.50 and 12.5 × $8.10 = $101.25, total $1,338.75; A has none; B shows "+$1,338.75")
// and the board's spec pattern "6x8 · level · 4'-6" o.c.", its length written as 03g writes lengths (feet, a space,
// inches: 66" is 5' 6", saved-views.test.ts): 54" is 4' 6".
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import {
  applyOption,
  costDelta,
  deltaWith,
  dollars,
  duplicateOption,
  freeLabel,
  lineCents,
  optionBeamId,
  optionCents,
  optionGroups,
  optionSpec,
  type CostLine,
  type SpecWords,
} from './options';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const ROOM = '40000000-0000-4000-8000-000000000001';
const BEAM = '50000000-0000-4000-8000-000000000001';
const GONE = '50000000-0000-4000-8000-0000000000ff';
const G1 = '70000000-0000-4000-8000-000000000001';
const G2 = '70000000-0000-4000-8000-000000000002';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
const C = '80000000-0000-4000-8000-00000000000c';
const OTHER = '80000000-0000-4000-8000-0000000000aa';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

const beamData = (o: { heightAff?: number; spacing?: number; count?: number; placement?: string } = {}) => ({
  geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
  status: 'new',
  level: FLOOR,
  attributes: {
    placement: o.placement ?? 'level_in_vault',
    heightAff: o.heightAff ?? 100,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: o.count === undefined ? { by: 'spacing', spacing: o.spacing ?? 54 } : { by: 'count', count: o.count },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

const opt = (label: 'A' | 'B' | 'C', modelDelta: unknown[], group = G1, groupName = 'Family room · faux beams') =>
  v('design_option', { groupId: group, groupName, label, name: `Name ${label}`, status: 'draft', modelDelta });

const words: SpecWords = {
  placement: { level_in_vault: 'level', follow_slope: 'slope', on_flat: 'flat' },
  oc: (s) => `${s} o.c.`,
  count: (n) => (n === 1 ? '1 beam' : `${n} beams`),
};

const line = (optionId: string, qty: number, unitCost: number, id = `${optionId}-${qty}`): CostLine => ({
  id,
  optionId,
  item: 'Item',
  qty,
  unitCost,
  sort: 0,
});

describe('EZD-1010 option cost arithmetic', () => {
  it('Settled worked example: B is 3 × $412.50 + 12.5 × $8.10 = $1,338.75; A has none; B shows "+$1,338.75"', () => {
    expect(lineCents(3, 412.5)).toBe(123750);
    expect(lineCents(12.5, 8.1)).toBe(10125);
    const lines = [line(B, 3, 412.5), line(B, 12.5, 8.1)];
    expect(optionCents(lines, B)).toBe(133875);
    expect(optionCents(lines, A)).toBe(0);
    const [group] = optionGroups(new Map([[A, opt('A', [])], [B, opt('B', [])]]));
    expect(costDelta(group!, group!.options[0]!, lines)).toBeNull(); // A shows "Base"
    expect(costDelta(group!, group!.options[1]!, lines)).toBe('+$1,338.75');
  });

  it('a line total rounds half up to the cent; an option cheaper than A shows a minus sign', () => {
    // 0.5 × $0.01 = 0.5 cents → 1 cent; 0.333 × $1.00 = 33.3 cents → 33 cents.
    expect(lineCents(0.5, 0.01)).toBe(1);
    expect(lineCents(0.333, 1)).toBe(33);
    const [group] = optionGroups(new Map([[A, opt('A', [])], [B, opt('B', [])]]));
    const lines = [line(A, 2, 100), line(B, 1, 50.25)];
    // B − A = $50.25 − $200.00 = −$149.75.
    expect(costDelta(group!, group!.options[1]!, lines)).toBe('−$149.75');
    expect(dollars(123456789)).toBe('$1,234,567.89');
  });
});

describe('EZD-1010 option groups, patches and Duplicate option', () => {
  it('groups by groupId, options in label order, groups by name', () => {
    const objects = new Map<string, ObjectValue>([
      [C, opt('C', [])],
      [A, opt('A', [])],
      [OTHER, opt('A', [], G2, 'Den · faux beams')],
      [B, opt('B', [])],
      [BEAM, v('beam', beamData())],
    ]);
    const groups = optionGroups(objects);
    expect(groups.map((g) => g.name)).toEqual(['Den · faux beams', 'Family room · faux beams']);
    expect(groups[1]!.options.map((o) => o.data.label)).toEqual(['A', 'B', 'C']);
  });

  it('applies replace, add and remove; a patch for an object no longer in the model is skipped and reported', () => {
    const NEW = '50000000-0000-4000-8000-000000000002';
    const working = new Map<string, ObjectValue>([[BEAM, v('beam', beamData())], [FLOOR, v('floor', { name: 'F', order: 1 })]]);
    const r = applyOption(working, [
      { op: 'replace', object: { id: BEAM, type: 'beam', data: beamData({ heightAff: 90 }) } },
      { op: 'add', object: { id: NEW, type: 'beam', data: beamData({ heightAff: 80 }) } },
      { op: 'remove', id: GONE },
    ]);
    expect((r.objects.get(BEAM)!.data.attributes as { heightAff: number }).heightAff).toBe(90);
    expect((r.objects.get(NEW)!.data.attributes as { heightAff: number }).heightAff).toBe(80);
    expect(r.skipped).toEqual([{ index: 2, op: 'remove', id: GONE }]);
    // Untouched objects keep their identity; the working model is not changed.
    expect(r.objects.get(FLOOR)).toBe(working.get(FLOOR));
    expect((working.get(BEAM)!.data.attributes as { heightAff: number }).heightAff).toBe(100);
    // An empty delta (option A) is the working model itself.
    expect(applyOption(working, []).objects).toBe(working);
  });

  it('an edit becomes a replace; setting the object back as the working copy has it drops the patch; a delete is a remove', () => {
    const base = v('beam', beamData());
    const working = new Map<string, ObjectValue>([[BEAM, base]]);
    const edited = v('beam', beamData({ heightAff: 84 }));
    const d1 = deltaWith(working, [], [{ id: BEAM, value: edited }]);
    expect(d1).toEqual([{ op: 'replace', object: { id: BEAM, type: 'beam', data: edited.data } }]);
    expect(deltaWith(working, d1, [{ id: BEAM, value: base }])).toEqual([]);
    expect(deltaWith(working, d1, [{ id: BEAM, value: null }])).toEqual([{ op: 'remove', id: BEAM }]);
  });

  it('Duplicate option copies the selected option into the lowest unused letter; none at three', () => {
    const delta = [{ op: 'replace', object: { id: BEAM, type: 'beam', data: beamData({ heightAff: 90 }) } }];
    const [two] = optionGroups(new Map([[A, opt('A', [])], [C, opt('C', delta)]]));
    expect(freeLabel(two!)).toBe('B');
    const made = duplicateOption(two!, two!.options[1]!, B, CURRENT_SCHEMA_VERSION);
    expect(made).toEqual({
      id: B,
      value: {
        type: 'design_option',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: {
          groupId: G1,
          groupName: 'Family room · faux beams',
          label: 'B',
          name: 'Name C',
          status: 'draft',
          modelDelta: delta,
        },
      },
    });
    const [three] = optionGroups(new Map([[A, opt('A', [])], [B, opt('B', [])], [C, opt('C', [])]]));
    expect(freeLabel(three!)).toBeNull();
    expect(duplicateOption(three!, three!.options[0]!, OTHER, CURRENT_SCHEMA_VERSION)).toBeNull();
  });

  it('the card spec reads the option\'s beam set: "6x8 · level · 4\' 6" o.c."; by count "{n} beams"; none without a beam set', () => {
    const working = new Map<string, ObjectValue>([[BEAM, v('beam', beamData({ count: 1 }))]]);
    const bDelta = [{ op: 'replace' as const, object: { id: BEAM, type: 'beam', data: beamData({ spacing: 54 }) } }];
    const [group] = optionGroups(new Map([[A, opt('A', [])], [B, opt('B', bDelta)]]));
    const [a, b] = group!.options;
    // A has no patches: its card describes the beam set B changes, as the working copy has it.
    expect(optionBeamId(group!, a!)).toBe(BEAM);
    expect(optionSpec(working, BEAM, words)).toBe('6x8 · level · 1 beam');
    const shownB = applyOption(working, b!.data.modelDelta).objects;
    expect(optionSpec(shownB, optionBeamId(group!, b!), words)).toBe('6x8 · level · 4\' 6" o.c.');
    const [plain] = optionGroups(new Map([[A, opt('A', [])]]));
    expect(optionBeamId(plain!, plain!.options[0]!)).toBeNull();
    expect(optionSpec(working, null, words)).toBeNull();
  });
});
