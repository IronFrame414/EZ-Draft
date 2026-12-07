// EZD-1612 (board S19 inspector "Waste by material"; S19 Decision 2 "per-project overrides need Edit model and the
// edit lock"; S15d Decision 6 and EZD-116 "Set in Defaults"; vault/build/assumptions/EZD-1612.md): static markup of
// the section, as the Project settings dialog's tests, and the save through the project settings PATCH with a stub
// fetch. Words from the board: "Waste by material", "Company", "Project", "none", "Set in Defaults", "Reset to
// company defaults" and the note under it.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ProjectSettings } from '../../lib/projects/project-settings';
import { catalogFor } from '../../server/messages/catalog';
import type { MessageKey } from '../../server/messages/catalog';
import { WasteByMaterialContent, saveWaste, type WasteByMaterialContentProps } from './WasteByMaterial';

const settings: ProjectSettings = {
  project: { id: 'p1', name: 'Lee kitchen', address: '1 Oak St', type: 'kitchen', scopeOfWork: '' },
  client: null,
  defaults: {
    waste_tile: 12,
    waste_lvp: null,
    waste_drywall: 12,
    waste_paint: 5,
    waste_trim: 10,
    waste_countertop: 15,
  },
  company: {
    waste_tile: 10,
    waste_lvp: null,
    waste_drywall: 12,
    waste_paint: 5,
    waste_trim: 10,
    waste_countertop: 15,
    pattern_straight: 0,
    pattern_diagonal: null,
    pattern_herringbone: 5,
  },
  codeEdition: { own: null, effective: 'fbc9_nec2023' },
  can: { details: true, client: false, typeAndDefaults: true },
};

function render(o: Partial<WasteByMaterialContentProps> = {}): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <WasteByMaterialContent
        load={{ status: 'ready', settings }}
        editable
        canManageDefaults
        drafts={{}}
        fields={{}}
        error={null}
        busy={false}
        onDraft={() => {}}
        onCommit={() => {}}
        onReset={() => {}}
        onRetry={() => {}}
        {...o}
      />
    </MessagesProvider>,
  );
}

const row = (html: string, key: string) => elements(html, `waste-row-${key}`)[0]!.inner;

describe('EZD-1612 Waste by material', () => {
  it('shows the company and project value of each material, the board words, and Reset for the lock holder', () => {
    const html = render();
    expect(textOf(html)).toContain('Waste by material');
    expect(textOf(html)).toContain('Company');
    expect(textOf(html)).toContain('Project');
    expect(textOf(html)).toContain(
      'Company defaults are set by the owner under Settings › Defaults. Project changes need Edit model and the edit lock.',
    );
    const tile = row(html, 'waste_tile');
    expect(textOf(tile)).toContain('Tile');
    expect(textOf(elements(tile, 'waste-company')[0]!.inner)).toBe('10%');
    const input = elements(tile, 'waste-project')[0]!;
    expect(attr(input.attrs, 'value')).toBe('12');
    expect(attr(input.attrs, 'disabled')).toBeNull();
    expect(textOf(elements(html, 'waste-reset')[0]!.inner)).toBe('Reset to company defaults');
  });

  it('a material with no value shows "none" and Set in Defaults; others are told to ask', () => {
    const lvp = row(render(), 'waste_lvp');
    expect(textOf(elements(lvp, 'waste-company')[0]!.inner)).toBe('none');
    expect(elements(lvp, 'waste-project')).toHaveLength(0);
    const link = elements(lvp, 'set-in-defaults')[0]!;
    expect(attr(link.attrs, 'href')).toBe('/settings/defaults');
    expect(textOf(link.inner)).toBe('Set in Defaults');
    const ask = row(render({ canManageDefaults: false }), 'waste_lvp');
    expect(elements(ask, 'set-in-defaults')).toHaveLength(0);
    expect(textOf(ask)).toContain('Not set in Defaults. Ask your supervisor.');
  });

  it('the pattern rows show the company value only, with no project input', () => {
    const html = render();
    const herring = row(html, 'pattern_herringbone');
    expect(textOf(herring)).toContain('Pattern: herringbone');
    expect(textOf(elements(herring, 'waste-company')[0]!.inner)).toBe('5%');
    expect(elements(herring, 'waste-project')).toHaveLength(0);
    // An unset pattern asks for Defaults like an unset material.
    expect(elements(row(html, 'pattern_diagonal'), 'set-in-defaults')).toHaveLength(1);
  });

  it('without Edit model or the lock the project values are read only and there is no Reset', () => {
    const html = render({ editable: false });
    const input = elements(row(html, 'waste_tile'), 'waste-project')[0]!;
    expect(attr(input.attrs, 'disabled')).not.toBeNull();
    expect(elements(html, 'waste-reset')).toHaveLength(0);
  });

  it('a refused value shows its message on the row', () => {
    const html = render({
      drafts: { waste_tile: '' },
      fields: { waste_tile: 'office.project_settings.default_required' as MessageKey },
    });
    const tile = row(html, 'waste_tile');
    expect(attr(elements(tile, 'waste-project')[0]!.attrs, 'aria-invalid')).toBe('true');
    expect(textOf(tile)).toContain('Enter a value');
  });

  it('a stale lock shows under the section, outside every row', () => {
    const html = render({ error: 'error.stale_lock_epoch' as MessageKey });
    // The message's opening words (the markup escapes its punctuation).
    const message = (catalogFor('office', 'en')['error.stale_lock_epoch'] as string).slice(0, 30);
    expect(textOf(html)).toContain(message);
    for (const key of ['waste_tile', 'waste_lvp', 'waste_drywall', 'waste_paint', 'waste_trim', 'waste_countertop']) {
      expect(textOf(row(html, key))).not.toContain(message);
    }
  });

  it('saves through PATCH /api/projects/<id>/settings and maps a stale lock to its message', async () => {
    const after = { ...settings, defaults: { ...settings.defaults, waste_tile: 15 } };
    const ok = vi.fn(async () => Response.json(after, { status: 200 }));
    const body = { defaults: { waste_tile: 15 }, lockEpoch: 4 };
    expect(await saveWaste(ok as unknown as typeof fetch, 'p1', body)).toEqual({ ok: true, settings: after });
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/projects/p1/settings');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual(body);

    const stale = vi.fn(async () =>
      Response.json({ error: { code: 'stale_lock_epoch' } }, { status: 409 }),
    );
    expect(await saveWaste(stale as unknown as typeof fetch, 'p1', body)).toEqual({
      ok: false,
      message: 'error.stale_lock_epoch',
    });
    const offline = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await saveWaste(offline as unknown as typeof fetch, 'p1', body)).toEqual({
      ok: false,
      message: 'office.project_settings.save_failed',
    });
  });
});
