// EZD-2036 (AC-EZD-2036-1, -2, -3; Q-0915 "newest first, showing when, who, what and on which object, never the IP
// address or the event details"; 11 rule 9 "paged"; CLAUDE.md rule 11 "a server page starts independent reads
// together"). The page rendered with its real messages; the reads are stubs.
// - Each row: the time (Florida time, assumptions EZD-2036), the actor's name or "System", the event in words and
//   the object kind in words, in the order the read gives (newest first). No IP address or details.
// - Paging: Older on a page with more after it, Newer after page 1, "Page N".
// - A refusal is not found; a malformed id is not found without a read; a failed read says so.
// - The history and the project name reads start together.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('../../../../../server/auth/session', () => ({
  requireSession: vi.fn(async () => ({
    authUserId: 'a1',
    appUserId: 'u1',
    email: 'm@example.com',
  })),
}));
vi.mock('../../../../../server/errors/report', () => ({ reportError: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/events/project-history', async (orig) => ({
  ...(await orig<typeof import('../../../../../server/events/project-history')>()),
  loadProjectHistory: vi.fn(),
}));
const projectRead = vi.hoisted(() => ({ maybeSingle: vi.fn() }));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: vi.fn(() => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: projectRead.maybeSingle }) }) }),
  })),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

import { notFound } from 'next/navigation';
import { reportError } from '../../../../../server/errors/report';
import { loadProjectHistory, type HistoryRow } from '../../../../../server/events/project-history';
import { elements, textOf } from '../../../../../../test-harness/projects-markup';
import HistoryPage from './page';

const ID = '11111111-1111-4111-8111-111111111111';
const OBJ = '22222222-2222-4222-8222-222222222222';

const row = (o: Partial<HistoryRow>): HistoryRow => ({
  id: `00000000-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`,
  at: '2026-11-02T15:04:00Z',
  actorName: 'Dana Ortiz',
  action: 'plan_set.issued',
  objectType: 'project',
  objectId: ID,
  ...o,
});

const render = async (page?: string) =>
  renderToStaticMarkup(
    (await HistoryPage({
      params: Promise.resolve({ id: ID }),
      searchParams: Promise.resolve(page === undefined ? {} : { page }),
    })) as ReactElement,
  );

const cells = (h: string) =>
  elements(h, 'history-row').map((r) =>
    [...r.inner.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => textOf(m[1]!)),
  );

afterEach(() => {
  vi.mocked(loadProjectHistory).mockReset();
  projectRead.maybeSingle.mockReset();
  vi.mocked(reportError).mockClear();
  vi.mocked(notFound).mockClear();
});

describe('EZD-2036 Project history page', () => {
  it('AC-EZD-2036-1 lists when, who, what and object, newest first, with System for no actor', async () => {
    projectRead.maybeSingle.mockResolvedValue({ data: { name: 'Golfview kitchen' }, error: null });
    vi.mocked(loadProjectHistory).mockResolvedValue({
      ok: true,
      page: 1,
      hasOlder: false,
      rows: [
        row({
          at: '2026-11-03T14:30:00Z',
          actorName: null,
          action: 'share_link.viewed',
          objectType: 'sent_package',
        }),
        row({ at: '2026-11-02T15:04:00Z', actorName: 'Dana Ortiz', action: 'plan_set.issued' }),
        row({
          at: '2026-07-01T12:00:00Z',
          actorName: 'Josh Bishop',
          action: 'wall.engineer_required',
          objectType: 'model_object',
          objectId: OBJ,
        }),
        row({
          at: '2026-07-01T11:00:00Z',
          actorName: null,
          action: 'future.thing',
          objectType: 'gadget',
        }),
      ],
    });
    const h = await render();
    expect(textOf(elements(h, 'project-history')[0]!.inner)).toContain('Project history');
    expect(textOf(elements(h, 'history-project')[0]!.inner)).toBe('Golfview kitchen');
    expect(h).toContain(`href="/projects/${ID}"`);
    expect(cells(h)).toEqual([
      ['Nov 3, 2026 · 9:30 AM', 'System', 'Share link viewed', 'Sent package'],
      ['Nov 2, 2026 · 10:04 AM', 'Dana Ortiz', 'Permit set issued', 'Project'],
      ['Jul 1, 2026 · 8:00 AM', 'Josh Bishop', 'Engineer required on a wall', 'Plan object'],
      // A name or kind with no label shows as it is stored.
      ['Jul 1, 2026 · 7:00 AM', 'System', 'future.thing', 'gadget'],
    ]);
    const heads = [...h.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => textOf(m[1]!));
    expect(heads).toEqual(['When', 'Who', 'What', 'Object']);
    expect(elements(h, 'history-pager')).toHaveLength(0);
    // EZD-136 (Q-0208): the disclaimer line, once, last on the page.
    const disclaimer = elements(h, 'disclaimer');
    expect(disclaimer).toHaveLength(1);
    expect(textOf(disclaimer[0]!.inner)).toContain(
      'For design and planning only. All calculations and codes must be verified by the user and a licensed professional',
    );
    expect(h.indexOf('data-testid="disclaimer"')).toBeGreaterThan(h.indexOf('data-testid="history-table"'));
  });

  it('AC-EZD-2036-1 pages: Older when another page follows, Newer after page 1', async () => {
    projectRead.maybeSingle.mockResolvedValue({ data: { name: 'P' }, error: null });
    vi.mocked(loadProjectHistory).mockResolvedValue({
      ok: true,
      page: 1,
      hasOlder: true,
      rows: [row({})],
    });
    let h = await render();
    expect(loadProjectHistory).toHaveBeenLastCalledWith(expect.anything(), ID, 1);
    expect(h).toContain(`href="/projects/${ID}/history?page=2"`);
    expect(elements(h, 'history-newer')).toHaveLength(0);
    expect(textOf(elements(h, 'history-pager')[0]!.inner)).toBe('Page 1Older');

    vi.mocked(loadProjectHistory).mockResolvedValue({
      ok: true,
      page: 2,
      hasOlder: false,
      rows: [row({})],
    });
    h = await render('2');
    expect(loadProjectHistory).toHaveBeenLastCalledWith(expect.anything(), ID, 2);
    expect(h).toContain(`href="/projects/${ID}/history"`);
    expect(elements(h, 'history-older')).toHaveLength(0);
    expect(textOf(elements(h, 'history-pager')[0]!.inner)).toBe('NewerPage 2');
  });

  it('an empty history says so', async () => {
    projectRead.maybeSingle.mockResolvedValue({ data: { name: 'P' }, error: null });
    vi.mocked(loadProjectHistory).mockResolvedValue({
      ok: true,
      page: 1,
      hasOlder: false,
      rows: [],
    });
    const h = await render();
    expect(textOf(elements(h, 'history-empty')[0]!.inner)).toBe('No events recorded yet.');
  });

  it('AC-EZD-2036-2 a refusal is not found; a malformed id is not found without a read', async () => {
    projectRead.maybeSingle.mockResolvedValue({ data: null, error: null });
    vi.mocked(loadProjectHistory).mockResolvedValue({ ok: false, reason: 'not_found' });
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    vi.mocked(loadProjectHistory).mockClear();
    await expect(
      HistoryPage({ params: Promise.resolve({ id: 'nope' }), searchParams: Promise.resolve({}) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(loadProjectHistory).not.toHaveBeenCalled();
  });

  it('a failed read is reported and the page says so', async () => {
    projectRead.maybeSingle.mockResolvedValue({ data: { name: 'P' }, error: null });
    vi.mocked(loadProjectHistory).mockResolvedValue({ ok: false, reason: 'failed' });
    const h = await render();
    expect(elements(h, 'history-failed')).toHaveLength(1);
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('the history and the project name reads start together (rule 11)', async () => {
    let releaseHistory!: () => void;
    vi.mocked(loadProjectHistory).mockReturnValue(
      new Promise((res) => {
        releaseHistory = () => res({ ok: true, page: 1, hasOlder: false, rows: [] });
      }),
    );
    projectRead.maybeSingle.mockResolvedValue({ data: { name: 'P' }, error: null });
    const done = render();
    await new Promise((r) => setTimeout(r, 0));
    expect(loadProjectHistory).toHaveBeenCalledTimes(1);
    expect(projectRead.maybeSingle).toHaveBeenCalledTimes(1);
    releaseHistory();
    await done;
  });
});
