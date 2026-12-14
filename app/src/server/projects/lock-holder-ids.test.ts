// EZD-2148 (AC-EZD-2148-2): the `ids` of GET /api/projects/lock-holders: comma separated uuids, 1 to 500
// (LOCK_HOLDER_IDS_MAX), duplicates dropped; anything else is null (400 invalid_input). toLockHolder: the name
// trimmed (blank is null) and the initials by the initials rule (EZD-103a), never the email.
import { describe, expect, it } from 'vitest';
import { parseLockHolderIds, toLockHolder } from './projects';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const parse = (q: string) => parseLockHolderIds(new URLSearchParams(q));

describe('EZD-2148 parseLockHolderIds', () => {
  it('reads one or more uuids and drops duplicates', () => {
    expect(parse(`ids=${U1}`)).toEqual([U1]);
    expect(parse(`ids=${U1},${U2},${U1}`)).toEqual([U1, U2]);
  });

  it('refuses a missing, empty or malformed list, and more than 500 ids', () => {
    expect(parse('')).toBeNull();
    expect(parse('ids=')).toBeNull();
    expect(parse(`ids=${U1},nope`)).toBeNull();
    expect(parse(`ids=${U1},`)).toBeNull();
    expect(parse(`ids=${Array.from({ length: 500 }, () => U1).join(',')}`)).toEqual([U1]);
    expect(parse(`ids=${Array.from({ length: 501 }, () => U1).join(',')}`)).toBeNull();
  });
});

describe('EZD-2148 toLockHolder', () => {
  it('gives the trimmed name and the initials, and no email', () => {
    expect(toLockHolder({ name: ' Dana Reyes ', email: 'dana@example.test' })).toEqual({
      name: 'Dana Reyes',
      initials: 'DR',
    });
    expect(toLockHolder({ name: '   ', email: 'dana@example.test' })).toEqual({
      name: null,
      initials: 'D',
    });
    expect(toLockHolder({ name: null, email: 'zed@example.test' })).toEqual({
      name: null,
      initials: 'Z',
    });
  });
});
