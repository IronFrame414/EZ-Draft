// EZD-1613: the Takeoff screen's shared state of each editor page, made when it is first asked for.
// EZD-3113: its own module, so the page's live takeoff (live-takeoff.ts) reads the same state without loading the
// screen's parts.
import type { FeaturePage } from '../../editor/shared/feature-page';
import { createTakeoffUi, type TakeoffUi } from '../../lib/takeoff/takeoff-ui';

const uis = new WeakMap<FeaturePage, TakeoffUi>();

export function takeoffUiOf(page: FeaturePage): TakeoffUi {
  let ui = uis.get(page);
  if (ui === undefined) uis.set(page, (ui = createTakeoffUi()));
  return ui;
}
