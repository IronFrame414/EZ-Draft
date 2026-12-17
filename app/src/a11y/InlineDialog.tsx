'use client';
// EZD-2004 (audit 2026-11-27 A28): a dialog or layer drawn where it already sits in the page (no portal, no overlay, so
// it looks as before), built on Radix Dialog as the other dialogs are. While it is open, focus stays inside it (modal),
// Escape closes it, and on close focus goes back to what had it when the dialog opened (Radix sends it to a
// Dialog.Trigger, which these dialogs do not have). A press outside does not close it unless `outsideCloses` is set.
// EZD-2123: when a press outside closed it and that press put focus on another control (a tab under a field pack
// sheet), focus stays there and is not pulled back to the opener.
// EZD-2133: `returnTo` names the control focus goes back to when what had focus at opening cannot take it (a tap on
// a layer, a button the dialog replaced, a browser that does not focus a pressed button).
// EZD-2162: a finger tap outside closes an `outsideCloses` dialog when the finger lifts. Radix waits for the click
// that follows the press, and iOS Safari sends no click for a tap on something that is not a control (the plan, a
// heading, the page behind), so the sheet stayed open there. A drag (a pan or a scroll) is not a tap and closes nothing.
// The screens' own Escape keys skip events from inside it (isInsideInlineDialog), so Escape closes the layer only.
import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactElement, type ReactNode } from 'react';

export const INLINE_DIALOG_ATTR = 'data-inline-dialog';

export function isInsideInlineDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${INLINE_DIALOG_ATTR}]`) !== null;
}

// A finger that lifts within this many CSS px of where it came down made a tap, not a drag.
export const TAP_SLOP_PX = 10;

const CAPTURE = { capture: true };

type PointerTarget = Pick<Document, 'addEventListener' | 'removeEventListener'>;

/**
 * Calls `onTap` when a finger or pen comes down outside (`isInside` false) and lifts within TAP_SLOP_PX. A mouse press
 * is left out: it always ends in a click, which Radix acts on. Returns the function that stops watching.
 */
export function watchTapOutside(
  doc: PointerTarget,
  isInside: (at: EventTarget) => boolean,
  onTap: (target: EventTarget, e: PointerEvent) => void,
): () => void {
  let press: { id: number; x: number; y: number; target: EventTarget } | null = null;
  const down = (e: PointerEvent) => {
    press =
      e.pointerType !== 'mouse' && e.target !== null && !isInside(e.target)
        ? { id: e.pointerId, x: e.clientX, y: e.clientY, target: e.target }
        : null;
  };
  const up = (e: PointerEvent) => {
    const was = press;
    press = null;
    if (was === null || was.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - was.x, e.clientY - was.y) > TAP_SLOP_PX) return;
    onTap(was.target, e);
  };
  const cancel = () => {
    press = null;
  };
  doc.addEventListener('pointerdown', down, CAPTURE);
  doc.addEventListener('pointerup', up, CAPTURE);
  doc.addEventListener('pointercancel', cancel, CAPTURE);
  return () => {
    doc.removeEventListener('pointerdown', down, CAPTURE);
    doc.removeEventListener('pointerup', up, CAPTURE);
    doc.removeEventListener('pointercancel', cancel, CAPTURE);
  };
}

type ContentProps = Omit<ComponentPropsWithoutRef<typeof Dialog.Content>, 'children'>;

export function InlineDialog({
  onClose,
  modal = true,
  outsideCloses = false,
  returnTo,
  children,
  ...content
}: ContentProps & {
  onClose: () => void;
  modal?: boolean;
  outsideCloses?: boolean;
  /** The control that gets focus back on close, instead of what had focus at opening. */
  returnTo?: () => HTMLElement | null;
  children: ReactNode;
}): ReactElement {
  // What had focus when the dialog opened, read before Radix moves focus into it.
  const [opener] = useState<HTMLElement | null>(() =>
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null),
  );
  const closedOutside = useRef(false);
  const node = useRef<HTMLDivElement | null>(null);
  // The latest handlers, for the document listeners below.
  const live = useRef({ onClose, onInteractOutside: content.onInteractOutside });
  useEffect(() => {
    live.current = { onClose, onInteractOutside: content.onInteractOutside };
  });
  useEffect(() => {
    if (!outsideCloses) return;
    const doc = node.current?.ownerDocument;
    if (doc === undefined) return;
    let stop = () => {};
    const tapped = (target: EventTarget, e: PointerEvent) => {
      // As Radix reports a press outside: a cancelable event whose target is what was pressed.
      const tap = new CustomEvent('inlineDialog.tapOutside', { cancelable: true, detail: { originalEvent: e } });
      const ask = (ev: Event) => live.current.onInteractOutside?.(ev as CustomEvent<{ originalEvent: PointerEvent }>);
      target.addEventListener(tap.type, ask, { once: true });
      target.dispatchEvent(tap);
      target.removeEventListener(tap.type, ask);
      if (tap.defaultPrevented) return;
      closedOutside.current = true;
      live.current.onClose();
    };
    // Not on the press that opened the dialog (as Radix).
    const timer = window.setTimeout(() => {
      stop = watchTapOutside(doc, (at) => at instanceof Node && node.current?.contains(at) === true, tapped);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [outsideCloses]);
  return (
    <Dialog.Root
      open
      modal={modal}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Content
        ref={node}
        aria-describedby={undefined}
        aria-modal={modal ? true : undefined}
        {...content}
        {...{ [INLINE_DIALOG_ATTR]: '' }}
        onKeyDown={(e) => {
          content.onKeyDown?.(e);
          // Radix has closed the dialog on this Escape; the page's own Escape keys must not act on it as well.
          if (e.key === 'Escape') e.stopPropagation();
        }}
        onInteractOutside={(e) => {
          content.onInteractOutside?.(e);
          if (!outsideCloses) e.preventDefault();
          else if (!e.defaultPrevented) closedOutside.current = true;
        }}
        onCloseAutoFocus={(e) => {
          content.onCloseAutoFocus?.(e);
          e.preventDefault();
          const now = document.activeElement;
          if (closedOutside.current && now !== null && now !== document.body) return;
          const back = returnTo?.() ?? opener;
          if (back !== null && back !== document.body && back.isConnected) back.focus();
        }}
      >
        {children}
      </Dialog.Content>
    </Dialog.Root>
  );
}
