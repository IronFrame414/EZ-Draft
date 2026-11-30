// EZD-1920 (editor plan 2026-11-23 C2, C3, C5): the panel kit's section, empty message and panel button. Each takes
// the caller's class. Other attributes pass through to the element.
// EZD-1922: an editor caller asks for the one look: `size="list"` or `size="panel"` on EmptyState (Q-0797: small and
// left in a list, large and centred where the whole panel is empty) and `size="panel"` on PanelButton (Q-0798: the
// S03 board's size). Without it the element draws the caller's class alone, as for the settings screens.
import type { ButtonHTMLAttributes, HTMLAttributes, ReactElement, ReactNode } from 'react';
import kit from './panel.module.css';

/** The kit class first, then the caller's (placement and colours). */
export function withKit(
  kitClass: string | undefined,
  className: string | undefined,
): string | undefined {
  if (kitClass === undefined) return className;
  return className ? `${kitClass} ${className}` : kitClass;
}

/** The attributes with the kit class added in the caller's own class place, so the markup order stays as it was. */
export function kitAttrs<T extends { className?: string }>(
  kitClass: string | undefined,
  attrs: T,
): T {
  return kitClass === undefined
    ? attrs
    : { ...attrs, className: withKit(kitClass, attrs.className) };
}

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
  /** Q-0797: inside a list (small, left) or a whole empty panel (large, centred). */
  size?: 'list' | 'panel';
};

/** The line a panel or a list shows when it has nothing to list. */
export function EmptyState({
  as: Tag = 'p',
  size,
  children,
  ...rest
}: EmptyStateProps): ReactElement {
  const own = size === 'list' ? kit.emptyList : size === 'panel' ? kit.emptyPanel : undefined;
  return <Tag {...kitAttrs(own, rest)}>{children}</Tag>;
}

export type PanelButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  /** A form's submit button; a plain button otherwise. */
  submit?: boolean;
  /** Q-0798: the S03 board's panel button size. */
  size?: 'panel';
};

/** A button inside a panel. */
export function PanelButton({
  submit = false,
  size,
  children,
  ...rest
}: PanelButtonProps): ReactElement {
  return (
    <button
      type={submit ? 'submit' : 'button'}
      {...kitAttrs(size === 'panel' ? kit.button : undefined, rest)}
    >
      {children}
    </button>
  );
}
