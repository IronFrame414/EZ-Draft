// EZD-2100 (AC-EZD-2100-1; 11 Budgets download size 200 KB; Q-0814 "keep pages small and fast"): the parts of the
// client link page that the first screen does not show are downloaded when they are first opened, not with the
// page: the Plans tab (ClientPlans) and the selections choice step (ChoiceStep, with the edge drawings of
// EdgeChoiceDetail). The first screen is the Design tab: header, render card, option cards, Selections card,
// Signature card and the Approve bar. A failed download is asked for again by Try again (lib/lazy/lazy-module.ts).
import { lazyModule, type LazyModule } from '../../lib/lazy/lazy-module';

export type ClientPlansModule = typeof import('./ClientPlans');
export type ChoiceStepModule = typeof import('./ChoiceStep');

export const clientPlansModule: LazyModule<ClientPlansModule> = lazyModule(() => import('./ClientPlans'));
export const choiceStepModule: LazyModule<ChoiceStepModule> = lazyModule(() => import('./ChoiceStep'));
