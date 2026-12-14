'use client';

// Wordmark link (vault/plans/EZD-011b.md Step 2; S03 wordmark).
// EZD-2158 (CLAUDE.md rule 11): not prefetched. With a loading screen on the route it opens, Next's view prefetch
// would download that page's code into every screen that shows the wordmark (the editor went over its budget).
import Link from 'next/link';
import { useT } from '../../lib/messages';
import styles from './Wordmark.module.css';

export function Wordmark({ href }: { href: string }) {
  const t = useT();
  return (
    <Link href={href} prefetch={false} className={styles.wordmark}>
      <span>{t('office.header.wordmark_ez')}</span>
      <span className={styles.accent}>{t('office.header.wordmark_draft')}</span>
    </Link>
  );
}
