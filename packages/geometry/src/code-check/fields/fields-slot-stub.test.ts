// EZD-2061 AC-EZD-2061-2: filling one field slot (a stub standing in for EZD-623's ./fbc-energy.ts) reaches
// fieldsForRule, AUTOMATIC_RULE_READS and the inspector's object fields, with no other file changed.
import { describe, expect, it, vi } from 'vitest';
import type { ModelObject } from '../../schema';
import { YES_NO, t } from './helpers';

vi.mock('./fbc-energy', () => ({
  FIELDS: {
    ticket: 'EZD-623',
    fields: [{ key: 'stub_field', place: [t('room')], input: YES_NO }],
    reads: { 'EN-999': ['stub_field'] },
  },
}));

describe('EZD-2061 AC-EZD-2061-2 a filled field slot', () => {
  it('its field and read are taken in by needs-fields.ts', async () => {
    const nf = await import('../needs-fields');
    expect(nf.CODE_FIELDS.at(-1)).toEqual({ key: 'stub_field', place: [{ type: 'room' }], input: YES_NO });
    expect(nf.AUTOMATIC_RULE_READS['EN-999']).toEqual(['stub_field']);
    expect(nf.fieldsForRule('EN-999').map((f) => f.key)).toEqual(['stub_field']);
    const room = { id: 'r', type: 'room', data: { attributes: {} } } as unknown as ModelObject;
    expect(nf.objectCodeFields(room).map((f) => f.key)).toContain('stub_field');
    // The answers already there stand.
    expect(nf.fieldsForRule('R3-060').map((f) => f.key)).toEqual(['water_supply']);
  });
});
