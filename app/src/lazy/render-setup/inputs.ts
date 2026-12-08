// EZD-1108 (AC-EZD-1108-1 "Each of the four directions stores its inputs on the render setup"; EZD-1109 "queues one
// render whose inputs hold all four directions' data"): everything the setup gives Generate for render.inputs now: the
// angle's camera or alignment (EZD-1107, alignment.ts) and the style and the four directions (direct.ts).
import { renderInputs } from './alignment';
import type { RenderSetupState } from './angle';
import { directionInputs } from './direct';

export function setupInputs(
  state: Pick<RenderSetupState, 'angle' | 'alignment' | 'style' | 'direct'>,
): Record<string, unknown> {
  return { ...renderInputs(state), ...directionInputs(state) };
}
