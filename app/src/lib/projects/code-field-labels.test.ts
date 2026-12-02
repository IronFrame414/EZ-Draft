// EZD-620 (vault/build/assumptions/EZD-620.md Settled rows 3, 4 and 6): every code field the Code sections show has its
// label, and every choice its words, in the English catalog; a missing one would throw when the section renders. The
// unitless units (count, year, ratio) show no unit word, so they need none.
import { describe, expect, it } from 'vitest';
import {
  AUTOMATIC_RULE_READS,
  CODE_FIELDS,
  NOT_DRAWN,
  PROJECT_CODE_FIELDS,
  RULE_NEEDS,
  isObjectPlace,
} from '@ezdraft/geometry/code-check';
import { en } from '../../server/messages/catalogs/en';
import { UNITLESS_UNITS } from './code-fields';

const has = (key: string) => Object.hasOwn(en, key);

describe('EZD-620 code field labels', () => {
  it('every per-object field a rule asks about has its label, choices and unit', () => {
    const used = new Set([
      ...Object.values(RULE_NEEDS).flatMap((v) => (v === NOT_DRAWN ? [] : v)),
      // EZD-611b: and the fields Automatic rules read (openable area).
      ...Object.values(AUTOMATIC_RULE_READS).flat(),
    ]);
    const missing: string[] = [];
    for (const f of CODE_FIELDS) {
      if (!isObjectPlace(f.place) || !used.has(f.key)) continue;
      const keys = [`office.code_object.field.${f.key}`];
      if (f.input?.kind === 'select')
        keys.push(...f.input.options.map((o) => `office.code_object.option.${o}`));
      if (f.input?.kind === 'number' && !UNITLESS_UNITS.has(f.input.unit))
        keys.push(`office.code.unit.${f.input.unit}`);
      missing.push(...keys.filter((k) => !has(k)));
    }
    expect(missing).toEqual([]);
  });

  it('every project field has its label, choices and unit (the county is shown as its name)', () => {
    const missing: string[] = [];
    for (const f of PROJECT_CODE_FIELDS) {
      const keys = [`office.code_project.field.${f.key}`];
      if (f.input?.kind === 'select' && f.key !== 'county') {
        keys.push(...f.input.options.map((o) => `office.code_project.option.${o}`));
      }
      if (f.input?.kind === 'number' && !UNITLESS_UNITS.has(f.input.unit))
        keys.push(`office.code.unit.${f.input.unit}`);
      missing.push(...keys.filter((k) => !has(k)));
    }
    expect(missing).toEqual([]);
  });
});
