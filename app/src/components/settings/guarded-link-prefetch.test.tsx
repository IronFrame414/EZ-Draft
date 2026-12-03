// EZD-2066 (AC-EZD-2066-1, AC-EZD-2066-2; CLAUDE.md rule 11, Q-0814): a Settings link never prefetches when it comes
// into view (Next's view prefetch of a section with a loading.tsx downloads that section's page code into every
// Settings page's first download), and prefetches on the user's intent instead: the pointer entering it, focus or a
// touch. A link to the page already open prefetches nothing. Clicking still opens the section (guarded-link.test.tsx
// and the settings e2e specs cover the leave prompt).
// AC-EZD-2066-3 (the gate passes): the gate's unit step runs this file with guarded-link.test.tsx and the settings
// tests, and its e2e step runs the settings specs and e2e/perf-check.spec.ts, which measures every Settings page,
// Projects and Project history against the unchanged download.projects-settings budget (300 KB).
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const prefetch = vi.fn();
const linkProps: Record<string, unknown>[] = [];

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/company',
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch }),
}));

// The props GuardedLink hands to next/link (the unit tests run without a DOM, so the handlers are called directly).
vi.mock('next/link', () => ({
  default: (p: Record<string, unknown> & { children?: ReactNode; href: string }) => {
    linkProps.push(p);
    return <a href={p.href}>{p.children}</a>;
  },
}));

import { MessagesProvider } from '../../lib/messages';
import type { DraftStore } from '../../lib/settings/draft';
import { catalogFor } from '../../server/messages/catalog';
import { StateHost } from '../states/StateHost';
import { GuardedLink, UnsavedChangesProvider } from './unsaved-changes';

const store: DraftStore = {
  read: () => Promise.resolve(null),
  write: () => Promise.resolve(),
  clear: () => Promise.resolve(),
};

type Handlers = { onMouseEnter: () => void; onFocus: () => void; onTouchStart: () => void };

function show(href: string): Handlers {
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <StateHost>
        <UnsavedChangesProvider draftScope="m1" draftStore={store}>
          <GuardedLink href={href}>Go</GuardedLink>
        </UnsavedChangesProvider>
      </StateHost>
    </MessagesProvider>,
  );
  expect(linkProps).toHaveLength(1);
  return linkProps[0] as unknown as Handlers;
}

beforeEach(() => {
  prefetch.mockClear();
  linkProps.length = 0;
});

describe('EZD-2066 GuardedLink prefetch', () => {
  it('turns off the view prefetch and prefetches nothing on render', () => {
    show('/settings/users');
    expect(linkProps[0]?.prefetch).toBe(false);
    expect(prefetch).not.toHaveBeenCalled();
  });

  it('prefetches the section when the pointer enters the link', () => {
    const a = show('/settings/users');
    a.onMouseEnter();
    expect(prefetch).toHaveBeenCalledWith('/settings/users');
  });

  it('prefetches the section when the link takes focus', () => {
    const a = show('/settings/title-block');
    a.onFocus();
    expect(prefetch).toHaveBeenCalledWith('/settings/title-block');
  });

  it('prefetches the section on a touch', () => {
    const a = show('/');
    a.onTouchStart();
    expect(prefetch).toHaveBeenCalledWith('/');
  });

  it('prefetches nothing for the page already open', () => {
    const a = show('/settings/company');
    a.onMouseEnter();
    a.onFocus();
    a.onTouchStart();
    expect(prefetch).not.toHaveBeenCalled();
  });
});
