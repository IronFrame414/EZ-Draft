// EZD-1104a (CLAUDE.md rule 11 "a page sends only its own messages"; perf row inline-messages:projects-settings): the
// Render worker timeout row of Settings > Defaults keeps its words under office.render_models.defaults.*, which only
// Settings sends, so the project pages (which send office.defaults.*) gain nothing. Wording from
// vault/build/assumptions/EZD-1104a.md.
import { describe, expect, it } from 'vitest';
import { RENDER_WORKER_TIMEOUT_KEY } from '../../../lib/defaults/registry';
import type { MessageKey } from '../../../server/messages/catalog';
import { pageMessages } from '../../../server/messages/page-messages';

const KEYS = {
  row: 'office.render_models.defaults.timeout_row',
  hint: 'office.render_models.defaults.timeout_hint',
  error: 'office.render_models.defaults.timeout_error',
} as const;

describe('EZD-1104a the Render worker timeout row sends its words to Settings only', () => {
  it('Settings holds the row, its hint and its refusal', () => {
    const m = pageMessages('settings') as Readonly<Record<string, unknown>>;
    expect(m[KEYS.row as MessageKey]).toBe('Render worker timeout');
    expect(m[KEYS.hint as MessageKey]).toBe(
      'How long a render waits for the local worker before the cloud runs it',
    );
    expect(m[KEYS.error as MessageKey]).toBe('Enter whole minutes from 1 to 60');
  });

  it('the Projects and editor pages hold none of them, and no office.defaults message for the row', () => {
    for (const page of ['projects', 'office_entry', 'editor'] as const) {
      const m = pageMessages(page) as Readonly<Record<string, unknown>>;
      for (const k of Object.values(KEYS)) expect(m[k], `${page} ${k}`).toBeUndefined();
      const own = Object.keys(m).filter((k) => k.endsWith(`.${RENDER_WORKER_TIMEOUT_KEY}`));
      expect(own, page).toEqual([]);
    }
  });
});
