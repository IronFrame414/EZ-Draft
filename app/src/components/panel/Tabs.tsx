'use client';
// EZD-1920 (editor plan 2026-11-23 C4): the one tab strip and segmented choice of the editor panels. `Tabs` is the
// strip (role tablist, or radiogroup for a one-of choice) and `Tab` one button in it (aria-selected, or aria-checked).
// Each caller passes its own classes and content, so every strip keeps the look it has today (D4 waits for
// EZD-1922). Other attributes pass through to the element.
import {
  createContext,
  useContext,
  type HTMLAttributes,
  type ButtonHTMLAttributes,
  type ReactElement,
} from 'react';

export type TabsKind = 'tabs' | 'radio';

const KindContext = createContext<TabsKind>('tabs');

export type TabsProps = HTMLAttributes<HTMLDivElement> & {
  /** A tab strip (default) or a one-of choice. */
  kind?: TabsKind;
  /** The strip's accessible name. */
  label?: string;
};

export function Tabs({ kind = 'tabs', label, children, ...rest }: TabsProps): ReactElement {
  return (
    <KindContext.Provider value={kind}>
      <div role={kind === 'radio' ? 'radiogroup' : 'tablist'} aria-label={label} {...rest}>
        {children}
      </div>
    </KindContext.Provider>
  );
}

export type TabProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'role'> & {
  selected: boolean;
};

export function Tab({ selected, children, ...rest }: TabProps): ReactElement {
  const kind = useContext(KindContext);
  return kind === 'radio' ? (
    <button type="button" role="radio" aria-checked={selected} {...rest}>
      {children}
    </button>
  ) : (
    <button type="button" role="tab" aria-selected={selected} {...rest}>
      {children}
    </button>
  );
}
