// EZD-1709c (AC-EZD-1709c-1): one case per States row of the phone and client screens S17 Field pack, S17b Field
// measure, S18 Client approval and S18b Client edge choice (vault/build/assumptions/EZD-1709c.md Settled "Which
// screens": no translation-review row, Q-0234), each expecting the decided and built result. Tagged @phone, so the
// phone project (390 x 844). Every case makes its own company (never tenant 1) and members, or its own client link.
//
// The cases live in one table per screen group (app/e2e/screen-states-phone-client/*.ts); each test is titled
// "<screen> · <row>", the row being the States bullet's opening words. Expected values: the States rows; Q-0214
// (empty line, failed load inline with Retry, controls hidden not greyed); Q-0190 and Q-0035 (no shared sign-on, no
// Copy link); the Settled "Numbers" row (expiring at 7 days or less, renew for 30 days); the wording rows of the
// tickets that built each screen; the Open rows of vault/build/assumptions/EZD-1709c.md.
import { test } from '../test-harness/e2e/test';
import { cases as client } from './screen-states-phone-client/client';
import { cases as fieldMeasure } from './screen-states-phone-client/field-measure';
import { cases as fieldPack } from './screen-states-phone-client/field-pack';
import { cleanUp, register } from './screen-states-phone-client/shared';

test.describe('EZD-1709c screen states: phone and client screens', () => {
  test.afterAll(cleanUp);
  test.describe('field pack', () => register(fieldPack));
  test.describe('field measure', () => register(fieldMeasure));
  test.describe('client', () => {
    test.use({ timezoneId: 'America/New_York' });
    register(client);
  });
});
