'use client';
// EZD-1405 (CLAUDE.md rule 11; 11 Budgets download.field-pack): a part of the field pack that opens on a tap (the 3D
// and Tasks tabs, the Layers sheet, the detail and elevation views) loads with import() on that tap, so the page's first
// download holds only what the Plan tab shows on opening. The worker stores these parts with the page
// (lib/pwa/sw-rules.mjs warmFieldParts), so they open offline too. A failed load says so with Retry.
import type { ReactElement, ReactNode } from 'react';
import { InlineError } from '../components/states/InlineError';
import { lazyModule, type LazyModule } from '../lib/lazy/lazy-module';
import type { MessageKey } from '../server/messages/catalog';
import { useLazy } from './use-lazy';
import styles from './PlanPanel.module.css';

export const tasksPanelModule = lazyModule(() => import('./TasksTab'));
export const view3dModule = lazyModule(() => import('./View3dPanel'));
export const layersSheetModule = lazyModule(() => import('./LayersSheet'));
export const planViewsModule = lazyModule(() => import('./plan/PlanViews'));
// EZD-1406: the Measure tab.
export const measureModule = lazyModule(() => import('./MeasurePanel'));
// EZD-1410: the Photo tab, and the sheet a tap on a photo pin opens.
export const photoPanelModule = lazyModule(() => import('./PhotoPanel'));
export const photoPinSheetModule = lazyModule(() => import('./PhotoPinSheet'));

/** The part once its code has loaded; `busy` while it loads; the failed line with Retry when it could not. */
export function LazyPart<T>({
  module,
  failed: message,
  busy = null,
  children,
}: {
  module: LazyModule<T>;
  failed: MessageKey;
  busy?: ReactNode;
  children: (mod: T) => ReactNode;
}): ReactElement {
  const { mod, failed, retry } = useLazy(module);
  if (mod !== undefined) return <>{children(mod)}</>;
  if (!failed) return <>{busy}</>;
  return (
    <div className={styles.failed} data-testid="lazy-part-failed">
      <InlineError message={message} onRetry={retry} />
    </div>
  );
}
