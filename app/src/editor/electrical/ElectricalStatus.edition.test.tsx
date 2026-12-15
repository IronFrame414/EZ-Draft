// EZD-2118 (AC-EZD-2118-1, -3; Q-0765; S06 Data shown "Status bar: ... code edition"): the electrical status bar's
// Code cell shows the project's own edition. Expected values: Q-0765 (an automatic project with a permit
// application date before 12/31/2026 runs FBC 8th ed. with NEC 2020, on or after it FBC 9th ed. with NEC 2023; a
// hand-picked edition is kept); the board S06Electrical footer text "NEC 2023 · FBC 9th ed." and, in the same order,
// "NEC 2020 · FBC 8th ed." for the 8th Edition (assumptions EZD-2118). A change of the project's edition, re-read
// with the defaults (the route answers `edition`), shows at the next render with no reload and notifies the bar.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createApplianceDefaults } from '../../lib/appliance-ratings/defaults-source';
import { projectEdition, type CodeEdition } from '../../lib/code-edition/edition-rules';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createProjectDefaults, type ProjectDefaults, type ResyncSource } from '../project-defaults';
import { ElectricalStatus } from './ElectricalStatus';

const NINTH = 'NEC 2023 · FBC 9th ed.';
const EIGHTH = 'NEC 2020 · FBC 8th ed.';

function codeCell(projectDefaults?: ProjectDefaults): string {
  const html = renderToStaticMarkup(
    createElement(
      MessagesProvider,
      { language: 'en', messages: catalogFor('office', 'en') },
      createElement(ElectricalStatus, {
        store: { getState: () => ({ objects: new Map() }), subscribe: () => () => {} } as never,
        defaultsSource: createApplianceDefaults(vi.fn()),
        projectDefaults,
      }),
    ),
  );
  const m = /data-testid="status-electrical-code">([^<]*)</.exec(html);
  return m?.[1] ?? '';
}

const opened = (edition: CodeEdition | undefined, resync?: ResyncSource, fetchImpl?: typeof fetch) =>
  createProjectDefaults({ projectId: 'p1', initial: {}, initialEdition: edition, resync, fetchImpl });

// The edition the server picks for a project (model load and defaults route), as the code check picks it.
const automatic = (permitDate: string) =>
  projectEdition(null, 'by_permit_date', { permitDate, createdAt: '2026-06-01T12:00:00Z' });

describe('EZD-2118 the electrical status bar shows the project code edition', () => {
  it('AC-1: a permit date before 12/31/2026 shows the 8th Edition, on or after it the 9th', () => {
    expect(codeCell(opened(automatic('2026-12-30')))).toBe(EIGHTH);
    expect(codeCell(opened(automatic('2026-12-31')))).toBe(NINTH);
    expect(codeCell(opened(automatic('2027-03-15')))).toBe(NINTH);
  });

  it('AC-1: a hand-picked edition is shown whatever the date', () => {
    const picked = projectEdition('fbc8_nec2020', 'by_permit_date', { permitDate: '2027-01-05' });
    expect(codeCell(opened(picked))).toBe(EIGHTH);
    const picked9 = projectEdition('fbc9_nec2023', 'by_permit_date', { permitDate: '2026-01-05' });
    expect(codeCell(opened(picked9))).toBe(NINTH);
  });

  it('before the project gives an edition (no defaults, an old device copy) the v1 default shows', () => {
    expect(codeCell()).toBe(NINTH);
    expect(codeCell(opened(undefined))).toBe(NINTH);
  });

  it('AC-EZD-2118-3: a re-read whose edition changes (a date moved across 12/31/2026) notifies and the bar shows it', async () => {
    let fire = () => {};
    let answer: CodeEdition = 'fbc9_nec2023';
    const fetchImpl = vi.fn(async () => Response.json({ defaults: {}, edition: answer }));
    const d = opened('fbc8_nec2020', (_id, cb) => {
      fire = cb;
      return () => {};
    }, fetchImpl as unknown as typeof fetch);
    const seen = vi.fn();
    d.subscribe(seen);
    expect(codeCell(d)).toBe(EIGHTH);

    // Only the edition changed: still a notice.
    fire();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
    expect(d.edition()).toBe('fbc9_nec2023');
    expect(codeCell(d)).toBe(NINTH);

    // The same answer again: no notice.
    fire();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toHaveBeenCalledTimes(1);

    // Back before the cutover (a Project settings save re-reads through refresh()).
    answer = 'fbc8_nec2020';
    await d.refresh();
    expect(seen).toHaveBeenCalledTimes(2);
    expect(codeCell(d)).toBe(EIGHTH);
  });

  it('a re-read with no edition keeps the one shown', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ defaults: { waste_tile: 12 } }));
    const d = opened('fbc8_nec2020', undefined, fetchImpl as unknown as typeof fetch);
    await d.refresh();
    expect(d.get()).toEqual({ waste_tile: 12 });
    expect(codeCell(d)).toBe(EIGHTH);
  });
});
