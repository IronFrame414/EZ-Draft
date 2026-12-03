// EZD-2036 (AC-EZD-2036-1, -2, -4; Q-0915; 11 rule 9 "any list that can pass 50 rows is paged"). No database: the
// client is an in-memory fake (project-history.db.test.ts reads the real function).
// - The page number from `?page=`: a whole number from 1, anything else page 1.
// - loadProjectHistory: 50 rows a page, a 51st row means another page follows; P0002 and 42501 are not found, any
//   other error is a failed read.
// - Every event name has a label in the English and the Spanish catalog (AC-EZD-2036-4).
// - The default sink adds the emitting project to the details of an event whose object is not the project, so the
//   history can tie the row to it.
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { EVENTS, type EventName } from '../../lib/events/registry';
import type { Database } from '../db/database.types';
import { catalogFor } from '../messages/catalog';
import { en } from '../messages/catalogs/en';
import { withoutEventNames } from '../messages/pages/history';
import { pageMessages } from '../messages/page-messages';
import { es } from '../messages/catalogs/es';
import type { EmittedEvent } from './emit';
import { HISTORY_PAGE_SIZE, historyPageNumber, loadProjectHistory } from './project-history';

vi.mock('next/headers', () => ({ headers: vi.fn() }));

const P = '44444444-4444-4444-8444-444444444444';

const fake = (answer: { data: unknown; error: { code: string } | null }) => {
  const rpc = vi.fn(async () => answer);
  return { client: { rpc } as unknown as SupabaseClient<Database>, rpc };
};

const rpcRow = (i: number) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  at: new Date(Date.UTC(2026, 10, 1) - i * 60_000).toISOString(),
  actor_name: i % 2 === 0 ? 'Dana Ortiz' : null,
  action: 'lock.acquired',
  object_type: 'project',
  object_id: P,
});

describe('EZD-2036 project history read', () => {
  it('a page holds 50 rows (11 rule 9)', () => {
    expect(HISTORY_PAGE_SIZE).toBe(50);
  });

  it('?page= is a whole number from 1; anything else is page 1', () => {
    expect(historyPageNumber(undefined)).toBe(1);
    expect(historyPageNumber('2')).toBe(2);
    expect(historyPageNumber(['3', '4'])).toBe(3);
    for (const bad of ['0', '-1', '1.5', 'x', '', '01', '99999999'])
      expect(historyPageNumber(bad), bad).toBe(1);
  });

  it('asks for the project and page, keeps 50 of 51 rows and says another page follows', async () => {
    const { client, rpc } = fake({
      data: Array.from({ length: 51 }, (_, i) => rpcRow(i)),
      error: null,
    });
    const r = await loadProjectHistory(client, P, 2);
    expect(rpc).toHaveBeenCalledWith('list_project_history', { p_project: P, p_page: 2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.page).toBe(2);
    expect(r.hasOlder).toBe(true);
    expect(r.rows).toHaveLength(50);
    expect(r.rows[0]).toEqual({
      id: rpcRow(0).id,
      at: rpcRow(0).at,
      actorName: 'Dana Ortiz',
      action: 'lock.acquired',
      objectType: 'project',
      objectId: P,
    });
    expect(r.rows[1]!.actorName).toBeNull();
  });

  it('50 rows or fewer: no further page', async () => {
    const { client } = fake({ data: Array.from({ length: 50 }, (_, i) => rpcRow(i)), error: null });
    const r = await loadProjectHistory(client, P, 1);
    expect(r.ok && r.hasOlder).toBe(false);
    const empty = await loadProjectHistory(fake({ data: [], error: null }).client, P, 1);
    expect(empty).toEqual({ ok: true, rows: [], page: 1, hasOlder: false });
  });

  it('a refusal is not found; any other error is a failed read (AC-EZD-2036-2)', async () => {
    for (const code of ['P0002', '42501']) {
      expect(await loadProjectHistory(fake({ data: null, error: { code } }).client, P, 1)).toEqual({
        ok: false,
        reason: 'not_found',
      });
    }
    expect(
      await loadProjectHistory(fake({ data: null, error: { code: '08006' } }).client, P, 1),
    ).toEqual({
      ok: false,
      reason: 'failed',
    });
  });
});

describe('EZD-2036 AC-EZD-2036-4 every event name has a label in English and Spanish', () => {
  it('field.event.<name> exists in both catalogs for every registered event', () => {
    const english = en as Record<string, unknown>;
    const spanish = es as Record<string, unknown>;
    for (const name of Object.keys(EVENTS)) {
      const key = `field.event.${name}`;
      expect(typeof english[key], key).toBe('string');
      expect(typeof spanish[key], key).toBe('string');
      expect((english[key] as string).trim(), key).not.toBe('');
      expect((spanish[key] as string).trim(), key).not.toBe('');
    }
  });

  it('no label for an event that is not registered', () => {
    const names = new Set(Object.keys(EVENTS));
    for (const key of [...Object.keys(en), ...Object.keys(es)]) {
      if (!key.startsWith('field.event.')) continue;
      expect(names.has(key.slice('field.event.'.length)), key).toBe(true);
    }
  });
});

describe('EZD-2036 the event names travel only with the Project history page (CLAUDE.md rule 11)', () => {
  it('the field pages send their catalog less field.event.*; the history page sends them', () => {
    for (const language of ['en', 'es'] as const) {
      const all = catalogFor('field', language);
      const sent = withoutEventNames(all);
      const keys = Object.keys(sent);
      expect(keys.some((k) => k.startsWith('field.event.'))).toBe(false);
      expect(keys.length).toBe(Object.keys(all).length - Object.keys(EVENTS).length);
    }
    expect(Object.keys(pageMessages('history'))).toContain('field.event.plan_set.issued');
  });
});

describe('EZD-2036 the default sink ties an event on a project object to the project', () => {
  const ev = <N extends EventName>(
    name: N,
    payload: EmittedEvent<N>['payload'],
    projectId: string | null,
  ) =>
    ({
      id: 'e1',
      name,
      at: '2026-11-11T12:00:00.000Z',
      tenantId: '11111111-1111-4111-8111-111111111111',
      projectId,
      actorId: null,
      payload,
    }) as EmittedEvent<EventName>;
  const W = '66666666-6666-4666-8666-666666666666';

  it('adds projectId for a model object event emitted on a project', async () => {
    const { logDetails } = await import('./event-log');
    const e = ev('wall.engineer_required', { wallId: W, noteId: W, fileId: null }, P);
    expect(logDetails(e, { type: 'model_object', id: W })).toEqual({
      wallId: W,
      noteId: W,
      fileId: null,
      projectId: P,
    });
  });

  it('leaves the payload as it is on the project, with no project, or when it names one already', async () => {
    const { logDetails } = await import('./event-log');
    const onProject = ev('project.updated', { projectId: P, keys: ['a'] }, P);
    expect(logDetails(onProject, { type: 'project', id: P })).toBe(onProject.payload);
    const noProject = ev('customer.created', { customerId: W }, null);
    expect(logDetails(noProject, { type: 'customer', id: W })).toBe(noProject.payload);
    const named = ev('share_link.viewed', { projectId: P }, W);
    expect(logDetails(named, { type: 'tenant', id: W })).toBe(named.payload);
  });
});
