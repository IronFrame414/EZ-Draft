// EZD-2061 AC-EZD-2061-2 (fields and reads per slot): each remaining code rule ticket declares its fields and its
// Automatic rule reads in its own ./<slot>.ts, which ./index.ts already collects and ../needs-fields.ts takes in.
// EZD-2063 AC-EZD-2063-1: no test here checks what a slot holds, so a rule ticket fills its slot without editing this file.
// Expected values: the ticket list of AC-EZD-2061-1; the current answers are the EZD-611b and EZD-611c rows.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, fieldsForRule } from '../needs-fields';
import { YES_NO, t } from './helpers';
import { FIELD_SLOTS, withSlotFields, withSlotReads } from './index';
import type { FieldSlot } from './slot';

const TICKETS = [
  'EZD-616', 'EZD-617', 'EZD-618', 'EZD-621', 'EZD-622', 'EZD-623', 'EZD-624', 'EZD-625', 'EZD-626', 'EZD-628',
  'EZD-629', 'EZD-630', 'EZD-631', 'EZD-632', 'EZD-633', 'EZD-634', 'EZD-635', 'EZD-636', 'EZD-637', 'EZD-638',
  'EZD-639',
];
const NOT_SLOTS = new Set(['helpers.ts', 'index.ts', 'slot.ts']);
const slotFiles = readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !NOT_SLOTS.has(f));

describe('EZD-2061 AC-EZD-2061-2 field slots', () => {
  it('one field slot per remaining code rule ticket, each listed once', () => {
    expect(FIELD_SLOTS.map((s) => s.ticket)).toEqual(TICKETS);
    expect(slotFiles).toHaveLength(TICKETS.length);
    const index = readFileSync(path.join(__dirname, 'index.ts'), 'utf8');
    for (const file of slotFiles) {
      const imports = index.match(new RegExp(`from '\\./${file.replace(/\.ts$/, '')}';`, 'g')) ?? [];
      expect(imports, file).toHaveLength(1);
      // The header names the ticket the slot is for, and so does the slot.
      const header = readFileSync(path.join(__dirname, file), 'utf8').split('\n')[0];
      expect(header).toMatch(/^\/\/ EZD-\d+ slot · Code rules: /);
      expect(readFileSync(path.join(__dirname, file), 'utf8')).toContain(`ticket: '${header.slice(3, 10)}'`);
    }
  });

  it('AC-EZD-2063-1: the slot fields and reads are whatever the slots declare, so filling one changes no test here', () => {
    // EZD-2063: what a slot holds is tested in its own ./<slot>.test.ts.
    expect(withSlotFields([])).toEqual(FIELD_SLOTS.flatMap((s) => s.fields));
    expect(withSlotReads({})).toEqual(Object.assign({}, ...FIELD_SLOTS.map((s) => s.reads)));
  });

  it('AC-EZD-2063-1: each field slot has its own test file next to it', () => {
    for (const file of slotFiles) expect(existsSync(path.join(__dirname, file.replace(/\.ts$/, '.test.ts'))), file).toBe(true);
  });

  it('the current answers stand: EZD-611b and EZD-611c reads, and every field key once', () => {
    expect(AUTOMATIC_RULE_READS['R3-022']).toEqual(['attic_present', 'ceiling_board']);
    expect(AUTOMATIC_RULE_READS['R3-060']).toEqual(['water_supply']);
    expect(AUTOMATIC_RULE_READS['R3-070']).toEqual(['glazing_type']);
    expect(fieldsForRule('R3-060').map((f) => f.key)).toEqual(['water_supply']);
    expect(fieldsForRule('R3-066').map((f) => f.key)).toEqual(['glazed_area', 'glazing_type']);
    const keys = CODE_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a filled slot adds its fields after the others and its reads beside them', () => {
    const own = [{ key: 'a', place: 'project' as const, input: YES_NO }];
    const slot: FieldSlot = {
      ticket: 'EZD-623',
      fields: [{ key: 'stub_field', place: [t('room')], input: YES_NO }],
      reads: { 'EN-999': ['stub_field'] },
    };
    expect(withSlotFields(own, [slot]).map((f) => f.key)).toEqual(['a', 'stub_field']);
    expect(withSlotReads({ 'R3-022': ['a'] }, [slot])).toEqual({ 'R3-022': ['a'], 'EN-999': ['stub_field'] });
  });

  it('a slot never replaces a field or a read: a key or rule id given twice throws', () => {
    const own = [{ key: 'glazed_area', place: 'project' as const }];
    const dupField: FieldSlot = { ticket: 'EZD-616', fields: [{ key: 'glazed_area', place: 'project' }], reads: {} };
    expect(() => withSlotFields(own, [dupField])).toThrow('code field glazed_area is declared twice');
    const dupRead: FieldSlot = { ticket: 'EZD-616', fields: [], reads: { 'R3-022': ['glazed_area'] } };
    expect(() => withSlotReads({ 'R3-022': ['attic_present'] }, [dupRead])).toThrow(
      'rule R3-022 reads are given twice (EZD-616)',
    );
  });
});
