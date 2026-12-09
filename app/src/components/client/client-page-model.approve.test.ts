// EZD-1211 (S18 Approve "Enabled when email verified, printed name and signature present, and at least one selection
// chosen. Choosing alone is never approval"; S18 Decision 1; States "Approved"; vault/build/assumptions/EZD-1211.md
// Settled "Approve conditions", "Approved state and confirmation"). Pure helpers of the client page.
import { describe, expect, it } from 'vitest';
import { approvalLists, canApprove, toClientApproval, type ClientOffer } from './client-page-model';

const CABINET: ClientOffer = {
  offerId: '22222222-2222-4222-8222-222222222222',
  kind: 'finish',
  label: 'Cabinet',
  choices: [
    { key: 'shaker_midnight', label: 'Shaker Midnight' },
    { key: 'shaker_white', label: 'Shaker White' },
  ],
};
const HARDWARE: ClientOffer = {
  offerId: '33333333-3333-4333-8333-333333333333',
  kind: 'finish',
  label: 'Hardware',
  choices: [
    { key: 'pull', label: '5" pull' },
    { key: 'knob', label: 'Knob' },
  ],
};
const SINK: ClientOffer = {
  offerId: '44444444-4444-4444-8444-444444444444',
  kind: 'finish',
  label: 'Sink',
  choices: [{ key: 'undermount', label: 'Undermount steel' }],
};

const READY = {
  verified: true,
  printedName: 'Jo Hendricks',
  strokes: 1,
  offers: [CABINET, HARDWARE],
  selections: { [CABINET.offerId]: 'shaker_white' },
};

describe('EZD-1211 Approve conditions', () => {
  it('enabled with a verified email, a printed name, one stroke and one chosen offer; others may stay open', () => {
    expect(canApprove(READY)).toBe(true);
  });

  it('each missing condition keeps Approve off', () => {
    expect(canApprove({ ...READY, verified: false })).toBe(false);
    expect(canApprove({ ...READY, printedName: '   ' })).toBe(false);
    expect(canApprove({ ...READY, strokes: 0 })).toBe(false);
    expect(canApprove({ ...READY, selections: {} })).toBe(false);
    // A choice that is not one of the offer's is no choice.
    expect(canApprove({ ...READY, selections: { [CABINET.offerId]: 'oak' } })).toBe(false);
  });

  it('choosing alone is never approval', () => {
    expect(canApprove({ ...READY, verified: false, printedName: '', strokes: 0 })).toBe(false);
  });

  it('the printed name is 1 to 200 characters after trimming', () => {
    expect(canApprove({ ...READY, printedName: ` ${'n'.repeat(200)} ` })).toBe(true);
    expect(canApprove({ ...READY, printedName: 'n'.repeat(201) })).toBe(false);
  });

  it('a send with no offers needs only verification, name and signature; a one-item offer counts as chosen', () => {
    expect(canApprove({ ...READY, offers: [], selections: {} })).toBe(true);
    expect(canApprove({ ...READY, offers: [], selections: {}, strokes: 0 })).toBe(false);
    expect(canApprove({ ...READY, offers: [SINK, HARDWARE], selections: {} })).toBe(true);
  });
});

describe('EZD-1211 the approval record', () => {
  const RAW = {
    printedName: 'Jo Hendricks',
    approvedAt: '2026-10-11T15:30:00+00:00',
    tz: 'America/Chicago',
    items: [
      { offerId: CABINET.offerId, kind: 'finish', label: 'Cabinet', choiceKey: 'shaker_white', choice: 'Shaker White' },
      { offerId: HARDWARE.offerId, kind: 'finish', label: 'Hardware', choiceKey: null, choice: null },
    ],
  };

  it('keeps the signer, the time, the time zone and each item with its choice or null', () => {
    expect(toClientApproval(RAW)).toEqual({
      printedName: 'Jo Hendricks',
      approvedAt: '2026-10-11T15:30:00+00:00',
      timeZone: 'America/Chicago',
      items: [
        { label: 'Cabinet', choice: 'Shaker White' },
        { label: 'Hardware', choice: null },
      ],
    });
  });

  it('reads its own output again and refuses what is not an approval', () => {
    const once = toClientApproval(RAW);
    expect(toClientApproval(once)).toEqual(once);
    expect(toClientApproval(null)).toBeNull();
    expect(toClientApproval({ ...RAW, printedName: '' })).toBeNull();
    expect(toClientApproval({ ...RAW, approvedAt: 'yesterday' })).toBeNull();
    expect(toClientApproval({ ...RAW, tz: undefined })?.timeZone).toBe('America/New_York');
  });

  it('lists the chosen items and the labels still open, in the send order', () => {
    expect(approvalLists(toClientApproval(RAW)!)).toEqual({
      chosen: [{ label: 'Cabinet', choice: 'Shaker White' }],
      open: ['Hardware'],
    });
  });
});
