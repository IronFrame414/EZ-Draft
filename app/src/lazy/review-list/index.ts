// EZD-1401 (11 Budgets "editor before its lazy parts 500 KB"; 11 rule 7; EZD-215 precedent): the review list
// (EZD-127) shows only after the review pill is pressed, so it loads then and leaves room in the editor's first
// download for the offline cache and icon.
export { ReviewList } from '../../components/shell/ReviewList';
// EZD-2227 (CLAUDE.md rule 11): the list's read and its groups, with the list (editor/review/EditorReview.tsx).
export { reviewHttpApi } from '../../editor/review/review-api';
