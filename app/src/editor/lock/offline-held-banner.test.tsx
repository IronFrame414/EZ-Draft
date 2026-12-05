// EZD-1403 (S06 States "Offline (lock holder)"; vault/build/assumptions/EZD-1403.md Settled "Reconnect after an
// auto release, another person holds the lock" and its wording row, approved by Josh, Q-0803): an offline sync
// stopped because someone else now holds the lock says who, and that the changes wait on this device. Expected text
// is that settled wording with the holder's name.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { MessagesProvider } from '../../lib/messages';
import type { OutboxSync, SyncState } from '../../lib/outbox/outbox-sync';
import { catalogFor } from '../../server/messages/catalog';
import { LockAwareSaveBanner } from '../lock-ui/LockUi';

const syncOf = (s: Partial<SyncState>) =>
  Object.assign(
    createStore<SyncState>(() => ({
      status: 'idle',
      failures: 0,
      lastSavedAt: null,
      conflictRev: 0,
      problem: null,
      ...s,
    })),
    { retry: vi.fn() },
  ) as unknown as OutboxSync;

const render = (s: Partial<SyncState>) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <LockAwareSaveBanner
        sync={syncOf(s)}
        lockLost="auto"
        staleKey={() => 'error.stale_lock_epoch'}
        onCloseLockLost={() => {}}
      />
    </MessagesProvider>,
  );
const text = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'");

describe('EZD-1403 the offline sync waits for the lock', () => {
  it('names the holder; the changes wait on this device; no Retry, no Close', () => {
    const html = render({ status: 'error', problem: 'stale_lock_epoch', heldBy: 'Bea Second' });
    expect(text(html)).toBe(
      'Bea Second is editing now. Your offline changes will sync when you edit again.',
    );
    expect(html).toContain('data-reason="held"');
    expect(html).not.toContain('Retry');
    expect(html).not.toContain('aria-label="Close"');
  });

  it('without a holder the EZD-126 lock-lost answer stays', () => {
    expect(text(render({ status: 'error', problem: 'stale_lock_epoch', heldBy: null }))).toBe(
      'Your edit lock was released because a request went unanswered. Changes not yet saved stay on this device.',
    );
  });
});
