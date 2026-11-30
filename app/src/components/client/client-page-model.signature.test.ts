// EZD-1210 (S18 Signature pad caption "[Client name] · Oct 11, 2026 · approving Version 3 …", Open items note "Still
// open: Hardware"; board S18Client; vault/build/assumptions/EZD-1210.md Settled "Signature pad and caption", "Open
// items note"). Expected values from the spec and board text.
import { describe, expect, it } from 'vitest';
import { createT } from '../../lib/messages';
import { catalogFor, type MessageKey } from '../../server/messages/catalog';
import type { Message } from '../../lib/messages';
import { longDate, openItems, signatureCaption, type ClientOffer } from './client-page-model';

const t = createT('en', catalogFor('client', 'en') as Readonly<Record<MessageKey, Message>>);

const offer = (label: string, keys: string[]): ClientOffer => ({
  offerId: `${label}-id`,
  kind: 'finish',
  label,
  choices: keys.map((k) => ({ key: k, label: k })),
});

describe('EZD-1210 signature caption and open items', () => {
  it('the caption reads "{name} · Oct 11, 2026 · approving Version 3"', () => {
    const c = signatureCaption('Jo Hendricks', '', { kind: 'version', no: 3, sentAt: '' }, '2026-10-11T15:00:00Z', 'America/New_York');
    expect(c && t(c.key, c.params)).toBe('Jo Hendricks · Oct 11, 2026 · approving Version 3');
  });

  it("uses the customer's name until a printed name is typed, and Rev N after the permit", () => {
    const v = { kind: 'rev' as const, no: 2, sentAt: '' };
    const c = signatureCaption('  ', 'Jo Hendricks', v, '2026-10-11T15:00:00Z', 'America/New_York');
    expect(c && t(c.key, c.params)).toBe('Jo Hendricks · Oct 11, 2026 · approving Rev 2');
    const typed = signatureCaption(' Joanne Hendricks ', 'Jo Hendricks', v, '2026-10-11T15:00:00Z', 'America/New_York');
    expect(typed && t(typed.key, typed.params)).toBe('Joanne Hendricks · Oct 11, 2026 · approving Rev 2');
    expect(signatureCaption('', '', v, '2026-10-11T15:00:00Z')).toBeNull();
  });

  it("the date is the viewer's local day", () => {
    expect(longDate('2026-10-12T02:00:00Z', 'America/New_York')).toBe('Oct 11, 2026');
    expect(longDate('2026-10-12T02:00:00Z', 'UTC')).toBe('Oct 12, 2026');
  });

  it('open items are the offers with no choice, in the send order; a one-item offer counts as chosen', () => {
    const offers = [offer('Countertop edge', ['eased', 'ogee']), offer('Cabinet', ['a', 'b']), offer('Hardware', ['pull', 'knob']), offer('Sink', ['only'])];
    expect(openItems(offers, { 'Cabinet-id': 'a' })).toEqual(['Countertop edge', 'Hardware']);
    expect(openItems(offers, { 'Countertop edge-id': 'eased', 'Cabinet-id': 'a', 'Hardware-id': 'knob' })).toEqual([]);
  });
});
