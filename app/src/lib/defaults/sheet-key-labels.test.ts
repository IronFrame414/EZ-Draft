// EZD-2146 (CLAUDE.md rule 11 "a page sends only its own messages"; perf row inline-messages:projects-settings;
// AC-EZD-2146-4 "The gate passes": the gate's page-size check failed when these names were office.tool.*): the key
// map names of the sheet rail's Viewport, Title block and Symbol key are sent by Settings and with Help only.
// Names from board S13Sheets rail ("Viewport", "Title block", "Symbol key").
import { describe, expect, it } from 'vitest';
import { pageMessages } from '../../server/messages/page-messages';
import { screenSlice } from '../../server/messages/screen-messages';
import { catalogFor } from '../../server/messages/catalog';
import { SHORTCUT_COMMANDS } from './shortcuts';
import { commandLabel } from './sheet-key-labels';

const NAMES: Record<string, string> = {
  viewport: 'Viewport',
  'title-block': 'Title block',
  'symbol-key': 'Symbol key',
};

describe('EZD-2146 the sheet rail key map names', () => {
  it('each of the three rows is named as the rail names it; other rows keep their own label', () => {
    const en = catalogFor('office', 'en') as Readonly<Record<string, string>>;
    for (const [id, name] of Object.entries(NAMES)) {
      const c = SHORTCUT_COMMANDS.find((x) => x.id === id)!;
      expect(en[commandLabel(c)], id).toBe(name);
    }
    const wall = SHORTCUT_COMMANDS.find((x) => x.id === 'wall')!;
    expect(commandLabel(wall)).toBe(wall.label);
  });

  it('Settings and Help hold the names; the project pages do not send them', () => {
    const settings = pageMessages('settings') as Readonly<Record<string, unknown>>;
    const help = screenSlice('help-panel') as Readonly<Record<string, unknown>>;
    const entry = pageMessages('office_entry') as Readonly<Record<string, unknown>>;
    const projects = pageMessages('projects') as Readonly<Record<string, unknown>>;
    for (const [id, name] of Object.entries(NAMES)) {
      const key = commandLabel(SHORTCUT_COMMANDS.find((x) => x.id === id)!);
      expect(settings[key], id).toBe(name);
      expect(help[key], id).toBe(name);
      expect(entry[key], id).toBeUndefined();
      expect(projects[key], id).toBeUndefined();
    }
  });
});
