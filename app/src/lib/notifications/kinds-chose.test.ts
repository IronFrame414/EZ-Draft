// EZD-1208 (vault/build/assumptions/EZD-1208.md Settled "Events and notification": each client choice sends one
// client_response notification with a new action `chose`; wording row "Client chose {item} on {version}" in
// vault/build/assumptions/EZD-1201.md). The title, the icon and the param schema of the new action.
import { describe, expect, it } from 'vitest';
import { createT, type Message } from '../messages';
import { catalogFor, type MessageKey } from '../../server/messages/catalog';
import { notificationIcon, notificationTitle } from './kinds';
import { NOTIFICATION_PARAM_SCHEMAS } from './param-schemas';

const t = createT('en', catalogFor('office', 'en') as Readonly<Record<MessageKey, Message>>);
const ok = (v: unknown) => NOTIFICATION_PARAM_SCHEMAS.client_response.safeParse(v).success;

describe('EZD-1208 client_response chose', () => {
  it('reads "Client chose Countertop edge on Version 3"', () => {
    const title = notificationTitle('client_response', {
      action: 'chose',
      version: 'Version 3',
      item: 'Countertop edge',
    });
    expect(t(title.key, title.params)).toBe('Client chose Countertop edge on Version 3');
  });

  it('shows the radio mark; approved and commented keep their icons', () => {
    expect(notificationIcon('client_response', { action: 'chose' })).toBe('radio_button_checked');
    expect(notificationIcon('client_response', { action: 'approved' })).toBe('check_circle');
    expect(notificationIcon('client_response', { action: 'commented' })).toBe('chat_bubble');
  });

  it('chose needs the item (1 to 100 characters); approved and commented take no item', () => {
    expect(ok({ action: 'chose', version: 'Version 3', item: 'Cabinet' })).toBe(true);
    expect(ok({ action: 'chose', version: 'Version 3', item: 'c'.repeat(100) })).toBe(true);
    expect(ok({ action: 'chose', version: 'Version 3' })).toBe(false);
    expect(ok({ action: 'chose', version: 'Version 3', item: '' })).toBe(false);
    expect(ok({ action: 'chose', version: 'Version 3', item: 'c'.repeat(101) })).toBe(false);
    expect(ok({ action: 'approved', version: 'Version 3', item: 'Cabinet' })).toBe(false);
    expect(ok({ action: 'approved', version: 'Version 3' })).toBe(true);
  });
});
