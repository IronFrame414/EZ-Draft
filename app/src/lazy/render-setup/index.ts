// EZD-1106 (S08; ARCH Entry points and lazy modules; 11 rule 7 "Load code on first use"): the Render tab's setup,
// loaded through lazyModule in editor/features/render.tsx on the first press of Render. Step 1 (angle) is here; the
// later steps add their parts.
export { RenderPart } from './RenderPart';
export { railRender } from './rail-render';
export type { Angle, RenderSetupState, StepId } from './angle';
export { INITIAL_SETUP } from './angle';
export type { RenderOwn } from './RenderPart';
