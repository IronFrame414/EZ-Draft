'use client';

// EZD-919 (S12 Keep plan, flag to supplier "with a Copy link button"; board S12 "Copy link gives the same note as a
// link"; vault/build/assumptions/EZD-919.md Settled "Copy link"): the read-only supplier note page at /c/<token>, in
// the client page's shell: the company, the project address and the note's lines. Nothing else of the project shows.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import styles from './ClientPage.module.css';

export function SupplierNote({
  note,
}: {
  note: { note: string; company: string; projectAddress: string };
}): ReactElement {
  const t = useT();
  return (
    <div className={styles.frame} data-client-state="supplier-note">
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <div className={styles.titleBlock}>
            <h1 className={styles.project}>{t('client.supplier_note_title', { company: note.company })}</h1>
            <p className={styles.company}>{t('client.supplier_note_project', { address: note.projectAddress })}</p>
          </div>
        </div>
      </header>
      <main className={styles.main} data-testid="supplier-note">
        {note.note.split('\n').map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </main>
    </div>
  );
}
