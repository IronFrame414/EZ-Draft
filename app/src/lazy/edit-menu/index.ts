// EZD-233 (11 Budgets "editor before its lazy parts 500 KB"; ARCH Entry points and lazy modules): the context menu,
// the inspector More menu and the Save as group dialog with their commands, loaded through lazyModule when a menu
// first opens.
export { EditMenus, postSavedGroup } from './EditMenu';
export type { EditMenuRequest, EditMenusProps, SaveResult } from './EditMenu';
// EZD-2178: the Save as group dialog, opened from the cabinet run screen's box menu too.
export { SaveGroupDialog } from './EditMenu';
// EZD-301: the Upload files dialog for an existing project rides in this module so the editor gains no chunk entry.
export { UploadFilesDialog } from './UploadFilesDialog';
// EZD-3024: Delete of walls that host items (the cascade and its question) rides here too, for the same reason.
export { deleteWalls } from '../../editor/edit/wall-delete';
// EZD-2212 (CLAUDE.md rule 11): Delete, Copy, Paste and Duplicate's changes ride here too, out of the editor's first
// download (editor/edit/edit-controller.ts).
export { copyItems, deleteChanges, pasteChanges } from '../../editor/edit/edit-changes';
