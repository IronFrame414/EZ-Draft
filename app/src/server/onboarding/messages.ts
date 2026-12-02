// EZD-1713 (CLAUDE.md rule 11 "a page sends only its own messages"; Q-0121: sign-up and onboarding are office
// screens, English only): the messages the sign-up pages and the onboarding page send with their HTML, by key
// prefix. messages.test.ts reads each page's source and fails, naming the key, when a page can use a message its
// list leaves out.
import type { Message } from '../../lib/messages/types';
import { catalogFor } from '../messages/catalog';
import type { MessageKey } from '../messages/catalog';
import { PAGE_MESSAGES, SHARED_PREFIXES } from '../messages/page-messages';

export const ONBOARDING_MESSAGES = {
  // /sign-up and /sign-up/[token], signed out: the form, the disclaimer line and the app-wide error wording.
  sign_up: ['common.disclaimer', 'office.signup.'],
  // /onboarding: the two steps, on top of what Settings > Company and Users (the forms' own pages) send.
  onboarding: [...SHARED_PREFIXES, ...PAGE_MESSAGES.settings, 'office.onboarding.'],
} as const satisfies Record<string, readonly string[]>;

export type OnboardingPage = keyof typeof ONBOARDING_MESSAGES;

type Catalog = Readonly<Partial<Record<MessageKey, Message>>>;

const built = new Map<OnboardingPage, Catalog>();

export function onboardingMessages(page: OnboardingPage): Catalog {
  const done = built.get(page);
  if (done) return done;
  const prefixes: readonly string[] = ONBOARDING_MESSAGES[page];
  const all = catalogFor('office', 'en');
  const out: Partial<Record<MessageKey, Message>> = {};
  for (const key of Object.keys(all) as MessageKey[]) {
    if (prefixes.some((p) => key.startsWith(p))) out[key] = all[key];
  }
  const frozen = Object.freeze(out);
  built.set(page, frozen);
  return frozen;
}
