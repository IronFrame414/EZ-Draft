// EZD-2146 (CLAUDE.md rule 11 "a page sends only its own messages"; perf row inline-messages:projects-settings): the
// key map names of the sheet rail's Viewport, Title block and Symbol key. Their words are office.sheet_keys.*, sent
// only by Settings (the Keyboard shortcuts table) and with Help (help-panel), the two places a key map row is shown;
// shortcuts.ts, which the project pages also load, gives these commands a stand-in label that is never shown.
import type { MessageKey } from '../../server/messages/catalog';

const SHEET_KEY_LABELS: Readonly<Record<string, MessageKey>> = {
  viewport: 'office.sheet_keys.viewport',
  'title-block': 'office.sheet_keys.title_block',
  'symbol-key': 'office.sheet_keys.symbol_key',
};

/** The name a key map row shows for a command. */
export function commandLabel(c: { id: string; label: MessageKey }): MessageKey {
  return SHEET_KEY_LABELS[c.id] ?? c.label;
}
