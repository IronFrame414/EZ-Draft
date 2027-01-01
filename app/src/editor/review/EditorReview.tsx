'use client';

// EZD-127 (04 Header card "N to review" pill; phase-01 EZD-127 "hidden at 0 ... never counted across tables on page
// load"): the editor's review pill and list. On open the editor reads the project's stored count (the same
// project.open_items_count the Projects card shows); the pill opens the list, which reads the open items then and
// takes the fresh count with them. Shown to every viewer of the project (View projects), not only editors.
// EZD-1401: the list's code is a lazy module loaded on the first press (lazy/review-list).
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { ReviewListState } from '../../components/shell/ReviewList';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { ReviewPill } from '../../components/shell/ReviewPill';
import type { ReviewApi } from './review-api';
import { readReviewCount } from './review-count';

export type EditorReviewProps = { projectId: string; api?: ReviewApi };

// EZD-1401 (11 Budgets; EZD-120c B11): the list's code loads with the first press of the pill, alongside its read;
// a failed download is tried again on the next press.
const reviewListModule = lazyModule(() => import('../../lazy/review-list'));

// EZD-2227 (CLAUDE.md rule 11): the open read takes the count alone (review-count.ts); the list's read comes with the
// list's module (review-api.ts, lazy/review-list), and a failed download reads as a failed read.
const defaultApi: ReviewApi = {
  summary: (projectId, withList, signal) =>
    withList
      ? reviewListModule.load().then(
          (m) => m.reviewHttpApi().summary(projectId, true, signal),
          () => null,
        )
      : readReviewCount(projectId, signal),
};

export function EditorReview({
  projectId,
  api = defaultApi,
}: EditorReviewProps): ReactElement | null {
  const [count, setCount] = useState(0);
  const [list, setList] = useState<ReviewListState | null>(null);
  const [listCode, setListCode] = useState(() => reviewListModule.peek());
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const listId = useId();
  const loadRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api.summary(projectId, false, controller.signal).then((s) => {
      if (s !== null && !controller.signal.aborted) setCount(s.count);
    });
    return () => controller.abort();
  }, [api, projectId]);

  useEffect(() => () => loadRef.current?.abort(), []);

  const loadList = useCallback(() => {
    loadRef.current?.abort();
    const controller = new AbortController();
    loadRef.current = controller;
    setList({ kind: 'loading' });
    void api.summary(projectId, true, controller.signal).then((s) => {
      if (controller.signal.aborted) return;
      if (s === null || s.groups === undefined) {
        setList({ kind: 'failed' });
        return;
      }
      setCount(s.count);
      setList(s.count > 0 ? { kind: 'ready', groups: s.groups } : null);
    });
  }, [api, projectId]);

  const close = useCallback(() => {
    loadRef.current?.abort();
    setList(null);
  }, []);

  const toggle = useCallback(() => {
    if (list === null) {
      if (listCode === undefined) void reviewListModule.load().then(setListCode, () => undefined);
      loadList();
    } else close();
  }, [list, listCode, loadList, close]);

  if (count <= 0) return null;
  return (
    <>
      <ReviewPill
        ref={anchorRef}
        count={count}
        open={list !== null}
        onToggle={toggle}
        listId={listId}
      />
      {list !== null && listCode !== undefined ? (
        <listCode.ReviewList
          state={list}
          anchorRef={anchorRef}
          id={listId}
          onClose={close}
          onRetry={loadList}
        />
      ) : null}
    </>
  );
}
