// EZD-1713 (vault/build/assumptions/EZD-1713.md Settled "Sign-up against the invite-only hook": the form is
// company name, your name, email and the terms tick; "Terms": the tick is needed). Expected limits: names 1 to 100
// characters (the company_signup checks), an email of at most 320 characters stored lower-case.
import { describe, expect, it } from 'vitest';
import { parseSignupInput } from './signup-input';

const GOOD = {
  companyName: 'Harbor Remodeling',
  personName: 'Dana Reyes',
  email: 'dana@harbor.example',
  terms: 'on',
};

describe('EZD-1713 parseSignupInput', () => {
  it('accepts the four fields, trimmed, with the email lower-cased', () => {
    expect(
      parseSignupInput({
        companyName: '  Harbor Remodeling ',
        personName: ' Dana Reyes  ',
        email: ' Dana@Harbor.Example ',
        terms: 'on',
      }),
    ).toEqual({
      ok: true,
      value: { companyName: 'Harbor Remodeling', personName: 'Dana Reyes', email: 'dana@harbor.example' },
    });
    expect(parseSignupInput({ ...GOOD, terms: true }).ok).toBe(true);
  });

  it('needs the Terms of service tick', () => {
    for (const terms of [null, undefined, '', 'off', false]) {
      expect(parseSignupInput({ ...GOOD, terms }), String(terms)).toEqual({ ok: false, fields: ['terms'] });
    }
  });

  it('names each missing or too-long field', () => {
    expect(parseSignupInput({ ...GOOD, companyName: '   ' })).toEqual({ ok: false, fields: ['companyName'] });
    expect(parseSignupInput({ ...GOOD, personName: null })).toEqual({ ok: false, fields: ['personName'] });
    expect(parseSignupInput({ ...GOOD, companyName: 'x'.repeat(101) })).toEqual({
      ok: false,
      fields: ['companyName'],
    });
    expect(parseSignupInput({ ...GOOD, companyName: 'x'.repeat(100) }).ok).toBe(true);
    expect(parseSignupInput({ companyName: '', personName: '', email: '', terms: null })).toEqual({
      ok: false,
      fields: ['companyName', 'personName', 'email', 'terms'],
    });
  });

  it('refuses what is not one email address', () => {
    for (const email of ['dana', 'dana@harbor', 'a b@harbor.example', 'a@b@c.example', 42]) {
      expect(parseSignupInput({ ...GOOD, email }), String(email)).toEqual({ ok: false, fields: ['email'] });
    }
    const long = `${'a'.repeat(310)}@harbor.example`;
    expect(parseSignupInput({ ...GOOD, email: long })).toEqual({ ok: false, fields: ['email'] });
  });
});
