'use client';
// EZD-1920 (editor plan 2026-11-23 C4): the one tab strip and segmented choice of the editor panels. `Tabs` is the
// strip (role tablist, or radiogroup for a one-of choice) and `Tab` one button in it (aria-selected, or aria-checked).
// Each caller passes its own classes and content. Other attributes pass through to the element.
// EZD-1922 (Q-0799): an editor strip asks for the one look, `look="tabs"` (the S03d left-panel tabs) or
// `look="segments"` (the Floor / Ceiling / Both style switch, S03d inspector `.sg`); its Tabs then draw the kit class
// before the caller's. Without it the caller's classes alone, as for the settings dialogs.
import {
  createContext,
  useContext,
  type HTMLAttributes,
  type ButtonHTMLAttributes,
  type ReactElement,
} from 'react';
import kit from './panel.module.css';
import { kitAttrs } from './PanelParts';

export type TabsKind = 'tabs' | 'radio';
export type TabsLook = 'tabs' | 'segments';

const KindContext = createContext<TabsKind>('tabs');
const LookContext = createContext<TabsLook | undefined>(undefined);

/** The kit classes of a strip and of one of its buttons. */
// Read when drawn, not at import: a loader without CSS (the e2e specs' imports) gives no class map at import time.
function tabLook(look: TabsLook): { strip: string | undefined; tab: string | undefined } {
  return look === 'tabs'
    ? { strip: kit.tabs, tab: kit.tab }
    : { strip: kit.segments, tab: kit.segment };
}

/**
 * Q-0799: the segment look for a switch of pressed buttons (`role="group"`, `aria-pressed`), such as Floor / Ceiling /
 * Both, which keeps its own roles and so does not draw through Tabs.
 */
export const SEGMENT_LOOK = {
  get strip(): string | undefined {
    return kit.segments;
  },
  get button(): string | undefined {
    return kit.segment;
  },
};

export type TabsProps = HTMLAttributes<HTMLDivElement> & {
  /** A tab strip (default) or a one-of choice. */
  kind?: TabsKind;
  /** The strip's accessible name. */
  label?: string;
  /** Q-0799: the kit look for the strip and its buttons. */
  look?: TabsLook;
};

export function Tabs({ kind = 'tabs', label, look, children, ...rest }: TabsProps): ReactElement {
  return (
    <KindContext.Provider value={kind}>
      <LookContext.Provider value={look}>
        <div
          role={kind === 'radio' ? 'radiogroup' : 'tablist'}
          aria-label={label}
          {...kitAttrs(look === undefined ? undefined : tabLook(look).strip, rest)}
        >
          {children}
        </div>
      </LookContext.Provider>
    </KindContext.Provider>
  );
}

export type TabProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'role'> & {
  selected: boolean;
};

export function Tab({ selected, children, ...rest }: TabProps): ReactElement {
  const kind = useContext(KindContext);
  const look = useContext(LookContext);
  const attrs = kitAttrs(look === undefined ? undefined : tabLook(look).tab, rest);
  return kind === 'radio' ? (
    <button type="button" role="radio" aria-checked={selected} {...attrs}>
      {children}
    </button>
  ) : (
    <button type="button" role="tab" aria-selected={selected} {...attrs}>
      {children}
    </button>
  );
}
