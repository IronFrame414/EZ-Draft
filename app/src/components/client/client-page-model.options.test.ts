// EZD-1206 (vault/build/assumptions/EZD-1206.md Settled "No cost data": "The client route for options returns only
// label, name, spec line, snapshot URLs and the chosen state"): client_option_groups' answer as the page keeps it. Only
// the listed fields pass; anything else (a cost or price key included) is dropped, and a malformed option or group too.
import { describe, expect, it } from 'vitest';
import { toClientOptionGroups } from './client-page-model';

const G = '70000000-0000-4000-8000-000000000001';
const A = '80000000-0000-4000-8000-00000000000a';
const B = '80000000-0000-4000-8000-00000000000b';
// EZD-1207: each group carries its option_group offer id.
const O = '90000000-0000-4000-8000-000000000001';

describe('EZD-1206 toClientOptionGroups', () => {
  it('keeps the listed fields only, in the answer order, with the chosen option', () => {
    const out = toClientOptionGroups({
      groups: [
        {
          groupId: G,
          offerId: O,
          groupName: 'Ceiling beams',
          chosen: B,
          unitCost: 412.5,
          options: [
            { optionId: A, label: 'A', name: 'Box beams', spec: '6 beams', full: 't/p/sent/s/option-A-1600.jpg', thumb: 't/p/sent/s/option-A-400.jpg', cost: 9 },
            { optionId: B, label: 'B', name: 'Solid beams', spec: null, full: 'f', thumb: 'th', priceDelta: 100 },
          ],
        },
      ],
    });
    expect(out).toEqual([
      {
        groupId: G,
        offerId: O,
        name: 'Ceiling beams',
        chosen: B,
        options: [
          { optionId: A, label: 'A', name: 'Box beams', spec: '6 beams', fullPath: 't/p/sent/s/option-A-1600.jpg', thumbPath: 't/p/sent/s/option-A-400.jpg' },
          { optionId: B, label: 'B', name: 'Solid beams', spec: null, fullPath: 'f', thumbPath: 'th' },
        ],
      },
    ]);
  });

  it('drops a bad option (letter D, no name, bad id), a chosen id not among the options, and an empty group', () => {
    const out = toClientOptionGroups({
      groups: [
        {
          groupId: G,
          offerId: O,
          groupName: 'Ceiling beams',
          chosen: 'nope',
          options: [
            { optionId: A, label: 'D', name: 'Four' },
            { optionId: A, label: 'A', name: '' },
            { optionId: 'x', label: 'B', name: 'Bad id' },
            { optionId: B, label: 'B', name: 'Solid beams' },
          ],
        },
        { groupId: G, offerId: O, groupName: 'Empty', options: [] },
        { groupId: 'bad', offerId: O, groupName: 'Bad', options: [{ optionId: A, label: 'A', name: 'x' }] },
      ],
    });
    expect(out).toEqual([
      {
        groupId: G,
        offerId: O,
        name: 'Ceiling beams',
        chosen: null,
        options: [{ optionId: B, label: 'B', name: 'Solid beams', spec: null, fullPath: null, thumbPath: null }],
      },
    ]);
    expect(toClientOptionGroups(null)).toEqual([]);
    expect(toClientOptionGroups({ groups: 'x' })).toEqual([]);
  });
});
