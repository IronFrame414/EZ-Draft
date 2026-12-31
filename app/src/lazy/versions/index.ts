// EZD-1910 (editor plan L4; EZD-120c B11): the Versions tab, the version inspector, the status text and the diff layer
// load through this lazy folder, so the entry contents check sees them as lazy code (EZD-122: loaded when the tab
// first opens).
export { DiffLayer, VersionInspector, VersionsPanel, VersionsStatus } from '../../editor/versions/VersionsPanel';
export type {
  VersionInspectorProps,
  VersionsPanelProps,
  VersionsStatusProps,
} from '../../editor/versions/VersionsPanel';
// EZD-123: the version cleanup sheet loads with the same module, when a project with due rows opens.
export { CleanupSheet, type CleanupSheetProps } from '../../editor/versions/CleanupSheet';
// EZD-665: its read and save load with it, so the editor's first load does not carry them.
export { fetchCleanup, postCleanup } from '../../editor/versions/cleanup-api';
// EZD-3081: the feature's Revert, Name snapshot and cleanup save calls load with the panel (version-actions.ts).
export { revertVersion, saveCleanupChoices, snapshotVersion, versionErrorKey } from '../../editor/versions/version-actions';
// EZD-2212 (CLAUDE.md rule 11): the version compare, which the version view (editor/versions/version-view.ts) loads
// beside the version it opens.
export { compareVersions } from '../../editor/versions/version-diff';
// EZD-2227 (CLAUDE.md rule 11): the read-only copy a version opens into and the routing, with the compare.
export { changedIds, readOnlyStore, routeVersion, versionObjects } from '../../editor/versions/version-open';
// EZD-2227 (CLAUDE.md rule 11): the feature's slot parts with their props (editor/features/versions.tsx).
export {
  VersionSlot,
  nameSnapshotIn,
  revertIn,
  saveCleanupIn,
  type VersionSlotProps,
} from '../../editor/versions/version-slots';
