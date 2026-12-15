// EZD-2158 (AC-EZD-2158-1; hand-test 2026-12-13): skeleton rows at once while the server reads for
// a project's editor page (the plan, history, renders, supplier, details and its file review),
// in place of the old page staying on screen. The settings/*/loading.tsx pattern: the same Skeleton parts, no
// wording. A div, not a main: while the page streams in, its own main is already in the document.
import { Skeleton, SkeletonGroup } from '../../../../components/states/Skeleton';

export default function Loading() {
  return (
    <div data-testid="editor-loading" style={{ padding: 'var(--ez-body-padding)' }}>
      <SkeletonGroup count={6}>
        <Skeleton height="36px" />
      </SkeletonGroup>
    </div>
  );
}
