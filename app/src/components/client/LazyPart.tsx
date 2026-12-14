'use client';
// EZD-2100 (AC-EZD-2100-3 "a part moved out of the first load shows a loading state and Retry when it cannot load"):
// draws a part of the client page whose code is downloaded on first use (client-parts.ts). While the code downloads:
// "Loading…". When it cannot be downloaded: "Couldn't load this page." with Try again, which asks for it again (the
// client page's own words for a failed load, Q-0214; vault/build/assumptions/EZD-2100.md). Once downloaded the
// module is kept, so opening the part again draws it at once.
// `page`: the part takes the whole page (the choice step), so the states sit in the page frame as the page's own
// failed-load notice does; otherwise they sit where the part goes (the Plans tab's panel).
import { useEffect, useState, type ReactNode } from 'react';
import type { LazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import styles from './ClientPage.module.css';

type State<M> = { mod: M | undefined; failed: boolean; attempt: number };

export function LazyPart<M>({
  module: lazy,
  page = false,
  children,
}: {
  module: LazyModule<M>;
  page?: boolean;
  children: (mod: M) => ReactNode;
}) {
  const t = useT();
  const [state, setState] = useState<State<M>>(() => ({ mod: lazy.peek(), failed: false, attempt: 0 }));
  const { mod, attempt } = state;
  useEffect(() => {
    if (mod !== undefined) return;
    let live = true;
    lazy.load().then(
      (m) => {
        if (live) setState((s) => ({ ...s, mod: m, failed: false }));
      },
      () => {
        if (live) setState((s) => ({ ...s, failed: true }));
      },
    );
    return () => {
      live = false;
    };
  }, [lazy, mod, attempt]);

  if (mod !== undefined) return <>{children(mod)}</>;
  const notice = state.failed ? (
    <div role="alert" className={styles.failed} data-testid="client-part-failed">
      <p className={styles.message}>{t('client.load_failed')}</p>
      <button
        type="button"
        className={styles.button}
        onClick={() => setState((s) => ({ ...s, failed: false, attempt: s.attempt + 1 }))}
      >
        {t('client.try_again')}
      </button>
    </div>
  ) : (
    <p role="status" className={styles.message} data-testid="client-part-loading">
      {t('client.loading')}
    </p>
  );
  if (!page) return notice;
  return (
    <div className={styles.frame}>
      <main className={styles.main}>
        <div className={styles.notice}>{notice}</div>
      </main>
    </div>
  );
}
