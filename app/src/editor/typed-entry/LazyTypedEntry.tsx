'use client';
// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the typed dimension bar (TypedEntryLayer) is
// out of the editor's first download. Its module is fetched on the first press or key in the page and drawn once a
// tool or an entry wants the bar (the layer draws nothing without a tool, so nothing changes before then). The keys
// typed while the module is still on its way are taken as the bar would have taken them (a digit opens the box, then
// every character, Tab, Enter and Esc) through the bar's own reducer (typed-entry.ts): a size entered is handed to
// the tool at once, in order with the presses and moves around it, and the bar starts from the state they left.
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { preloadOnFirstInput, useLazy } from '../shared/lazy-part';
import {
  initialTypedEntryState,
  isOpenKey,
  isTypingTarget,
  reduceTypedEntry,
  type TypedEntryAction,
  type TypedEntryState,
  type TypedTool,
} from './typed-entry';

type TypedModule = typeof import('../../lazy/typed-entry');
type LayerProps = ComponentProps<TypedModule['TypedEntryLayer']>;

export const typedEntryModule = lazyModule<TypedModule>(() => import('../../lazy/typed-entry'));

/** The action the bar takes for a key (its window listener while closed, its box's input while open), or null. */
export function heldAction(state: TypedEntryState, e: KeyboardEvent): TypedEntryAction | null {
  if (!state.open) return isOpenKey(e) ? { type: 'open', text: e.key, anchor: 'cursor' } : null;
  if (e.key === 'Tab') return { type: 'tab', back: e.shiftKey };
  if (e.key === 'Enter') return { type: 'enter' };
  if (e.key === 'Escape') return { type: 'escape' };
  if (e.key === 'Backspace') return { type: 'edit', text: (state.texts[state.active] ?? '').slice(0, -1) };
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) return { type: 'append', text: e.key };
  return null;
}

/**
 * Where the held keys' listener starts: a closed bar, or open on its first field for `openOnMount`.
 * EZD-3052 (a key lost under load in e2e/ezd-2027-touch-text-16.spec.ts): when it restarts for the same tool (the
 * editor drew again between two keys with a new tool object), it goes on from the keys already held, so "12" stays
 * "12".
 */
export function resumeHeld(
  held: { toolId: string; state: TypedEntryState } | null,
  tool: TypedTool,
  openOnMount: boolean | undefined,
): TypedEntryState {
  if (held?.toolId === tool.id) return held.state;
  const closed = initialTypedEntryState(tool);
  return openOnMount === true
    ? reduceTypedEntry(tool, closed, { type: 'open', text: '', anchor: 'bar' }).state
    : closed;
}

/** TypedEntryLayer, drawn from its lazy module. */
export function LazyTypedEntryLayer(props: LayerProps): ReactNode {
  const { tool, canEdit, openOnMount, onCommit, onEscape } = props;
  const on = tool !== null && canEdit;
  const mod = useLazy(typedEntryModule, on) ?? typedEntryModule.peek();
  const loaded = mod !== undefined;
  // The bar's state after the keys taken before it came, for the tool they were typed for; null when none were.
  const [held, setHeld] = useState<{ toolId: string; state: TypedEntryState } | null>(null);
  // A tool turned off or changed drops it, so a later layer starts afresh (React's state adjusted while rendering).
  if (held !== null && (tool === null || tool.id !== held.toolId)) setHeld(null);
  const commitRef = useRef(onCommit);
  const escapeRef = useRef(onEscape);
  useLayoutEffect(() => {
    commitRef.current = onCommit;
    escapeRef.current = onEscape;
  });

  useEffect(() => {
    if (loaded) return;
    return preloadOnFirstInput(window, typedEntryModule);
  }, [loaded]);

  // While the bar is wanted but not there: the keys it would have taken, before anything else sees them. A layout
  // effect, so it stops in the same commit as the layer starts listening and reads the held state (EZD-3019).
  useLayoutEffect(() => {
    if (!on || loaded || tool === null) return;
    let state = resumeHeld(held, tool, openOnMount);
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const action = heldAction(state, e);
      if (action === null) return;
      e.preventDefault();
      e.stopPropagation();
      const step = reduceTypedEntry(tool, state, action);
      state = step.state;
      setHeld({ toolId: tool.id, state });
      if (step.commit !== null) commitRef.current(step.commit);
      if (action.type === 'escape') escapeRef.current?.();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
    // EZD-3052: `held` too, so a restart (a new tool object for the same tool) goes on from the keys held.
  }, [on, loaded, tool, openOnMount, held]);

  if (!mod) return null;
  // The layer reads it once, when it mounts.
  return createElement(mod.TypedEntryLayer, { ...props, heldState: held?.state ?? null });
}
