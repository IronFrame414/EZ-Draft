'use client';
// EZD-801 (S10 States "Loading: as in 03 (canvas skeleton)", "Error: as in 03 (banner with Retry)"; docs/architecture.md
// "Entry points and lazy modules" `detail-editor/`): the detail page's first download. It loads the detail editor
// (lazy/detail-editor) and shows the canvas skeleton meanwhile; a failed download shows the load message with Retry,
// and Retry tries again. Once loaded the module stays cached.
import { useEffect, useState, type ReactElement } from 'react';
import { InlineError } from '../../components/states/InlineError';
import { Skeleton, SkeletonGroup } from '../../components/states/Skeleton';
import { lazyModule, type LazyModule } from '../../lib/lazy/lazy-module';
import type { DetailEditorProps } from '../../lazy/detail-editor';
import styles from './DetailEditor.module.css';

export type DetailEditorModule = typeof import('../../lazy/detail-editor');

export const detailEditorModule: LazyModule<DetailEditorModule> = lazyModule(
  () => import('../../lazy/detail-editor'),
);

export function DetailEditorLoader(props: DetailEditorProps): ReactElement {
  const [mod, setMod] = useState(() => detailEditorModule.peek());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (mod) return;
    let live = true;
    detailEditorModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [mod, attempt]);
  if (mod) return <mod.DetailEditor {...props} />;
  if (failed)
    return (
      <InlineError
        message="office.editor.load_failed"
        onRetry={() => {
          setFailed(false);
          setAttempt((a) => a + 1);
        }}
      />
    );
  return (
    <div className={styles.loading} data-testid="detail-loading">
      <SkeletonGroup count={4}>
        <Skeleton height="18px" />
      </SkeletonGroup>
    </div>
  );
}
