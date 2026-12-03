// EZD-2036 (Q-0915 decisions 05; AC-EZD-2036-1, -2; S20 Permissions "View: View projects", Entry points "Versions tab
// in the Plan left panel"; 11 rule 9): the Project history page at /projects/[id]/history, opened from the Versions
// tab. A read-only list of the events recorded for the project, newest first, 50 a page: when, who, what and on which
// object, never the IP address or the details. public.list_project_history checks View projects and project scope;
// without them, for another company's project, or with a malformed id, the page is not found. The history read and
// the project name read start together (CLAUDE.md rule 11). Rendered on the server with no client code of its own.
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { Disclaimer } from '../../../../../components/disclaimer/Disclaimer';
import { MessagesProvider } from '../../../../../lib/messages';
import { createT } from '../../../../../lib/messages/t';
import type { Message } from '../../../../../lib/messages/types';
import { requireSession } from '../../../../../server/auth/session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportError } from '../../../../../server/errors/report';
import {
  historyPageNumber,
  loadProjectHistory,
} from '../../../../../server/events/project-history';
import { pageMessages } from '../../../../../server/messages/page-messages';
import { historyHref, historyLine } from './history-view';
import styles from './page.module.css';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ProjectHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}): Promise<ReactElement> {
  await connection();
  await requireSession();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const page = historyPageNumber((await searchParams).page);
  const db = createSessionClient();
  const [history, project] = await Promise.all([
    loadProjectHistory(db, id, page),
    db.from('project').select('name').eq('id', id).maybeSingle(),
  ]);
  if (!history.ok && history.reason === 'not_found') notFound();
  if (!history.ok) {
    await reportError(new Error('project_history_load_failed'), {
      source: 'function',
      location: 'history.page',
    });
  }
  const t = createT<string>('en', pageMessages('history') as Readonly<Record<string, Message>>);
  const name = project.error ? null : (project.data?.name ?? null);
  const lines = history.ok ? history.rows.map((r) => historyLine(r, t)) : [];

  return (
    <main className={styles.shell} data-testid="project-history">
      <div className={styles.page}>
        <a
          className={styles.back}
          href={`/projects/${encodeURIComponent(id)}`}
          data-testid="history-back"
        >
          {t('office.history.back')}
        </a>
        <h1 className={styles.title}>{t('office.history.title')}</h1>
        {name === null ? null : (
          <p className={styles.project} data-testid="history-project">
            {name}
          </p>
        )}
        {!history.ok ? (
          <p className={styles.note} role="alert" data-testid="history-failed">
            {t('office.history.load_failed')}
          </p>
        ) : lines.length === 0 ? (
          <p className={styles.note} data-testid="history-empty">
            {t('office.history.empty')}
          </p>
        ) : (
          <table className={styles.table} data-testid="history-table">
            <thead>
              <tr>
                <th scope="col">{t('office.history.col.when')}</th>
                <th scope="col">{t('office.history.col.who')}</th>
                <th scope="col">{t('office.history.col.what')}</th>
                <th scope="col">{t('office.history.col.object')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} data-testid="history-row">
                  <td className={styles.when}>
                    <time dateTime={l.at}>{l.when}</time>
                  </td>
                  <td>{l.who}</td>
                  <td>{l.what}</td>
                  <td>{l.object}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {history.ok && (history.page > 1 || history.hasOlder) ? (
          <nav className={styles.pager} data-testid="history-pager">
            {history.page > 1 ? (
              <a href={historyHref(id, history.page - 1)} data-testid="history-newer">
                {t('office.history.newer')}
              </a>
            ) : null}
            <span>{t('office.history.page', { n: history.page })}</span>
            {history.hasOlder ? (
              <a href={historyHref(id, history.page + 1)} data-testid="history-older">
                {t('office.history.older')}
              </a>
            ) : null}
          </nav>
        ) : null}
      </div>
      {/* EZD-136 (Q-0208): the disclaimer line, last on the page and always in view. */}
      <MessagesProvider language="en" messages={{ 'common.disclaimer': t('common.disclaimer') }}>
        <Disclaimer placement="page" />
      </MessagesProvider>
    </main>
  );
}
