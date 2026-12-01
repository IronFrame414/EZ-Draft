// EZD-721 (assumptions EZD-721 Settled: "Permit set (PDF)" and "Cabinet schedule (CSV)"; wording rows "Generating
// PDF…", "Changes not saved yet. Export again once they are.", "Couldn't export. Try again."): the Export menu lists
// the two entries in the 08 Exports order with the settled labels; the permit set says it is generating, then says
// why it stopped when edits are not saved or the export fails.
import { describe, expect, it, vi } from 'vitest';
import { en } from '../../server/messages/catalogs/en';
import type { MessageKey } from '../../server/messages/catalog';
import exportMenuSlice from '../../lib/messages/screens/export-menu.messages';
import { exportEntries, type ExportEntriesInput } from './index';

const t = (key: MessageKey) => en[key] as string;

const inputWith = (over: Partial<ExportEntriesInput> = {}) => {
  const toasts: string[] = [];
  const input: ExportEntriesInput = {
    projectId: '11111111-1111-4111-8111-111111111111',
    t,
    sync: () => null,
    objects: () => null,
    toast: (key) => toasts.push(t(key)),
    ...over,
  };
  return { input, toasts };
};

describe('EZD-721 Export menu entries', () => {
  it('lists Permit set (PDF), then Cabinet schedule (CSV)', () => {
    expect(exportEntries(inputWith().input).map((e) => e.label)).toEqual([
      'Permit set (PDF)',
      'Cabinet schedule (CSV)',
    ]);
  });

  it('its messages come with its own slice', () => {
    expect(exportMenuSlice['office.export_menu.permit_pdf']).toBe('Permit set (PDF)');
    expect(exportMenuSlice['office.export_menu.cabinet_csv']).toBe('Cabinet schedule (CSV)');
  });

  it('the permit set says Generating PDF…, then why it stopped', async () => {
    const unsaved = inputWith({
      sync: () => ({ flush: async () => {}, getState: () => ({ status: 'error' }) }),
    });
    await exportEntries(unsaved.input)[0]!.run();
    expect(unsaved.toasts).toEqual(['Generating PDF…', 'Changes not saved yet. Export again once they are.']);

    const refused = inputWith({
      deps: {
        fetch: vi.fn(async () => Response.json({ error: {} }, { status: 403 })) as unknown as typeof fetch,
        wait: async () => {},
        download: () => {},
      },
    });
    await exportEntries(refused.input)[0]!.run();
    expect(refused.toasts).toEqual(['Generating PDF…', "Couldn't export. Try again."]);
  });
});
