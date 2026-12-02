// EZD-801 (docs/architecture.md "Entry points and lazy modules": `detail-editor/` is the Detail editor, owner EZD-801;
// vault/build/assumptions/EZD-801.md Settled "How the detail canvas draws"; 11 Performance rule 7 "Load code on first
// use"): the detail editor, loaded through lazyModule by its page (editor/details/DetailEditorLoader.tsx), so the
// page's first download is the loader only and the plan editor never carries it.
export { DetailEditor, type DetailEditorProps } from '../../editor/details/DetailEditor';
