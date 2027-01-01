// EZD-3068 (AC-EZD-3068-3; ticket record "The tab keys ... become 1 to 6 in tab order so every tab keeps a keyboard
// path"): one window key listener for the header tabs. The company's key for a tab (1 to 6 by default) chooses it, as
// a press of the tab does, when the tab is listed now; not while typing in a field, and not a key another listener
// took first (a typed length's digits are taken in the capture phase).
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { EditorView } from '../../components/shell/editor-views';
import { tabForKey, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { isTypingTarget } from '../typed-entry/typed-entry';

type TabKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'defaultPrevented' | 'target' | 'preventDefault'
>;

/** The listener: a tab's key chooses that tab when it is listed and not the one shown. */
export function tabKeyHandler(
  bindings: ShortcutBindings,
  listed: readonly string[],
  shown: EditorView,
  choose: (view: EditorView) => void,
): (e: TabKeyEvent) => void {
  return (e) => {
    if (e.defaultPrevented || isTypingTarget(e.target)) return;
    const view = tabForKey(bindings, e);
    if (view === null || !listed.includes(view)) return;
    e.preventDefault();
    if (view !== shown) choose(view as EditorView);
  };
}

/** `bindings` is the open editor's key map (absent until it is ready: no listener); `choose` is read when a key comes. */
export function useTabKeys(
  bindings: ShortcutBindings | undefined,
  listed: readonly EditorView[],
  shown: EditorView,
  choose: (view: EditorView) => void,
): void {
  // One string, so a new array each render does not add the listener again; the latest `choose` through a ref.
  const views = listed.join(' ');
  const chooseRef = useRef(choose);
  useLayoutEffect(() => {
    chooseRef.current = choose;
  });
  useEffect(() => {
    if (bindings === undefined) return;
    const onKey = tabKeyHandler(bindings, views.split(' '), shown, (v) => chooseRef.current(v));
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, views, shown]);
}
