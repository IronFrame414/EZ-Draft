// EZD-2193 (11 Non-functional requirements "44 px minimum on touch"; flaky-test audit 2026-12-17 T8): the plan's
// Edit menu is fitted to the screen whenever its height changes, for every pointer type, so its last row never falls
// below the bottom edge. The menu opens at the press point and moves up just enough to keep 8 px clear below it.

export const MENU_EDGE = 8;

// The menu's top: at the press point, moved up so its bottom stays MENU_EDGE above the screen's bottom, and never
// above MENU_EDGE (a menu taller than the screen scrolls inside its own max height).
export function fitMenuTop(atY: number, menuHeight: number, viewHeight: number): number {
  return Math.max(MENU_EDGE, Math.min(atY, viewHeight - MENU_EDGE - menuHeight));
}

type SizeObserver = { observe(el: Element): void; disconnect(): void };
export type SizeObserverClass = new (onResize: () => void) => SizeObserver;

// Fits once now, then again each time the menu's size changes (rows arriving or growing after the first draw, a
// sub-menu opening). Returns the stop function.
export function watchMenuFit(
  el: Element & { offsetHeight: number },
  atY: number,
  onTop: (top: number) => void,
  env: { viewHeight: () => number; Observer: SizeObserverClass | undefined } = {
    viewHeight: () => window.innerHeight,
    Observer: typeof ResizeObserver === 'undefined' ? undefined : ResizeObserver,
  },
): () => void {
  const fit = () => onTop(fitMenuTop(atY, el.offsetHeight, env.viewHeight()));
  fit();
  if (env.Observer === undefined) return () => {};
  const watch = new env.Observer(fit);
  watch.observe(el);
  return () => watch.disconnect();
}
