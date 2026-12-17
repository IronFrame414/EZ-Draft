// EZD-2165 (AC-EZD-2165-1): the sign-up form shows the fixed line when the server answers 'email_limit' (the
// address's daily limit or the site's daily cap), in place of "check your email", and keeps the form so the
// person can try again later. Expected text, from the ticket: "We can't send another sign-up email right now.
// Try again tomorrow." The form's state is set through a stand-in for React's useActionState; no server action
// runs.
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';

const formState = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return { ...actual, useActionState: () => [formState.value, () => undefined, false] };
});
vi.mock('./actions', () => ({ signUp: vi.fn() }));

import { SignUpForm } from '../../components/onboarding/SignUpForm';
import { MessagesProvider } from '../../lib/messages';
import { onboardingMessages } from './messages';

// Static markup escapes the apostrophe; the person reads the plain one.
const text = (inner: string): string => textOf(inner).replaceAll('&#x27;', "'");

const TYPED = { companyName: 'Harbor Remodeling', personName: 'Dana Reyes', email: 'dana@harbor.example' };

function render(result: unknown): string {
  formState.value = { result, typed: TYPED, attempt: 1 };
  const page: ReactNode = (
    <MessagesProvider language="en" messages={onboardingMessages('sign_up')}>
      <SignUpForm captcha={null} />
    </MessagesProvider>
  );
  return renderToStaticMarkup(page);
}

beforeEach(() => {
  formState.value = null;
});

describe('EZD-2165 the sign-up form at a sign-up email limit', () => {
  it('shows the fixed line as an alert, not check your email, and keeps what was typed', () => {
    const html = render({ status: 'email_limit' });
    const errors = elements(html, 'sign-up-error');
    expect(errors).toHaveLength(1);
    expect(text(errors[0].inner)).toBe("We can't send another sign-up email right now. Try again tomorrow.");
    expect(attr(errors[0].attrs, 'role')).toBe('alert');
    expect(elements(html, 'sign-up-sent')).toHaveLength(0);
    expect(elements(html, 'sign-up-form')).toHaveLength(1);
    expect(attr(elements(html, 'sign-up-email')[0].attrs, 'value')).toBe('dana@harbor.example');
  });

  it('the hourly limit keeps its own line, and a sent answer still says check your email', () => {
    const throttled = render({ status: 'throttled' });
    expect(text(elements(throttled, 'sign-up-error')[0].inner)).toBe(
      'Too many sign-ups from this network. Try again in an hour.',
    );
    const sent = render({ status: 'sent' });
    expect(text(elements(sent, 'sign-up-sent')[0].inner)).toBe('Check your email for a link to finish signing up.');
    expect(elements(sent, 'sign-up-error')).toHaveLength(0);
  });
});
