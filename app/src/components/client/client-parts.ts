// EZD-2100 (AC-EZD-2100-1; 11 Budgets download size 200 KB; Q-0814 "keep pages small and fast"): the parts of the
// client link page that the first screen does not show are downloaded when they are first opened, not with the
// page: the Plans tab (ClientPlans) and the selections choice step (ChoiceStep, with the edge drawings of
// EdgeChoiceDetail). The first screen is the Design tab: header, render card, option cards, Selections card,
// Signature card and the Approve bar. A failed download is asked for again by Try again (lib/lazy/lazy-module.ts).
// EZD-2126 (AC-EZD-2126-3 "the dialog code may load on first open"): the compare sheet is on the first screen's code,
// so the dialog it is built on (a11y/InlineDialog.tsx, Radix Dialog) is downloaded when the sheet is first opened.
import { lazyModule, type LazyModule } from '../../lib/lazy/lazy-module';

export type ClientPlansModule = typeof import('./ClientPlans');
export type ChoiceStepModule = typeof import('./ChoiceStep');
export type InlineDialogModule = typeof import('../../a11y/InlineDialog');

export const clientPlansModule: LazyModule<ClientPlansModule> = lazyModule(() => import('./ClientPlans'));
export const choiceStepModule: LazyModule<ChoiceStepModule> = lazyModule(() => import('./ChoiceStep'));
export const inlineDialogModule: LazyModule<InlineDialogModule> = lazyModule(() => import('../../a11y/InlineDialog'));
