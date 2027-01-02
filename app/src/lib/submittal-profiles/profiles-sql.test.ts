// EZD-712: the table checks in the migration list the same values as profiles.ts, so the two cannot drift.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROFILE_SHEET_SIZES, SIGNERS, STAMP_POSITIONS, SUBMITTAL_TYPES } from './profiles';

const here = path.dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(
  path.join(here, '../../../../supabase/migrations/20261119140000_create_submittal_profile.sql'),
  'utf8',
);

const listed = (column: string) => {
  const m = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`).exec(sql);
  expect(m, column).not.toBeNull();
  return [...m![1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]).sort();
};

describe('EZD-712 submittal profile values in the migration', () => {
  it('submittal_type, stamp_box_position and signer match profiles.ts', () => {
    expect(listed('submittal_type')).toEqual([...SUBMITTAL_TYPES].sort());
    expect(listed('stamp_box_position')).toEqual([...STAMP_POSITIONS].sort());
    // 03c also allows engineer; the screen offers the S15c three.
    expect(listed('signer')).toEqual([...SIGNERS, 'engineer'].sort());
  });

  it('the permit sheet size is fixed at 24x36 and the default pattern is "{address} {description}"', () => {
    expect(sql).toContain("check (sheet_size = '24x36')");
    expect(sql).toContain("naming_template text not null default '{address} {description}'");
  });
});

// EZD-2245 (AC-EZD-2245-2): the new migration lists the same sizes as profiles.ts, makes 11x17 the default and
// keeps every stored profile and the row security as they are (no update, policy, grant or function).
describe('EZD-2245 submittal profile sheet sizes migration', () => {
  const next = readFileSync(
    path.join(here, '../../../../supabase/migrations/20270102130000_submittal_profile_sheet_sizes.sql'),
    'utf8',
  );
  const code = next
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .toLowerCase();

  it('letter, 11x17 and 24x36 are allowed and 11x17 is the default', () => {
    const m = /check \(sheet_size in \(([^)]*)\)\)/.exec(code);
    expect(m).not.toBeNull();
    expect([...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort()).toEqual(
      [...PROFILE_SHEET_SIZES].sort(),
    );
    expect(code).toContain("alter column sheet_size set default '11x17'");
  });

  it('stored profiles and row security are left as they are', () => {
    expect(code).not.toMatch(/\bupdate\s+public\./);
    expect(code).not.toMatch(/\b(policy|grant|revoke|function|row level security)\b/);
  });
});
