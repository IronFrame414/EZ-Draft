// EZD-1920 (editor plan 2026-11-23 C2, C3, C5): the panel kit's section, empty message and panel button. Each takes
// the caller's class, so a panel keeps the look it has today; one look for all waits for Josh's D2 and D3 answers
// (EZD-1922). Other attributes pass through to the element.
import type { ButtonHTMLAttributes, HTMLAttributes, ReactElement, ReactNode } from 'react';

export type SectionProps = HTMLAttributes<HTMLDivElement> & {
  /** The section's heading, drawn first in its own span. */
  head?: ReactNode;
  headClassName?: string;
};

/** A titled block in a panel. */
export function Section({ head, headClassName, children, ...rest }: SectionProps): ReactElement {
  return (
    <div {...rest}>
      {head === undefined ? null : <span className={headClassName}>{head}</span>}
      {children}
    </div>
  );
}

export type EmptyStateProps = HTMLAttributes<HTMLElement> & {
  /** The element drawn: a paragraph, or the list's own element when it is not one (EZD-1956). */
  as?: 'p' | 'div' | 'span';
};

/** The line a panel or a list shows when it has nothing to list. */
export function EmptyState({ as: Tag = 'p', children, ...rest }: EmptyStateProps): ReactElement {
  return <Tag {...rest}>{children}</Tag>;
}

export type PanelButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  /** A form's submit button; a plain button otherwise. */
  submit?: boolean;
};

/** A button inside a panel. */
export function PanelButton({ submit = false, children, ...rest }: PanelButtonProps): ReactElement {
  return (
    <button type={submit ? 'submit' : 'button'} {...rest}>
      {children}
    </button>
  );
}
