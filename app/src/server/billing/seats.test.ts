// EZD-1712 (Q-0237, Q-0794; vault/build/assumptions/EZD-1712.md Settled "Who is an office user", "Over the plan"):
// who is an office user, the extra-seat quantity max(0, office - 5), and the meter read's shape. Expected values:
// Q-0794's switch list and Q-0237's 5 included office users.
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { extraOfficeSeats, isOfficeUser } from '../../lib/billing/plan';
import { parseBillingSeats } from './seats';

describe('EZD-1712 seat rules', () => {
  it('U1 Q-0794: any office switch makes an office user; field switches never do', () => {
    for (const k of ['create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions', 'send_to_client']) {
      expect(isOfficeUser(['view_projects', k]), k).toBe(true);
    }
    expect(isOfficeUser(['settings_company'])).toBe(true);
    expect(isOfficeUser(['settings_system_status'])).toBe(true);
    expect(isOfficeUser(['check_off_tasks', 'photo_notes', 'send_field_measurement'])).toBe(false);
    expect(
      isOfficeUser(['view_projects', 'add_markup', 'export', 'see_company_costs', 'run_fast_renders']),
    ).toBe(false);
    expect(isOfficeUser([])).toBe(false);
  });

  it('U2 Q-0237: the extra-seat quantity is office users past the 5 included', () => {
    expect(extraOfficeSeats(0)).toBe(0);
    expect(extraOfficeSeats(5)).toBe(0);
    expect(extraOfficeSeats(6)).toBe(1);
    expect(extraOfficeSeats(12)).toBe(7);
  });

  it('U3 the meter read: counts for a billed company, null otherwise or for a bad answer', () => {
    expect(parseBillingSeats({ applies: true, office: 6, field: 2 })).toEqual({ office: 6, field: 2 });
    expect(parseBillingSeats({ applies: false })).toBeNull();
    expect(parseBillingSeats(null)).toBeNull();
    expect(parseBillingSeats({ applies: true, office: -1, field: 0 })).toBeNull();
    expect(parseBillingSeats({ applies: true, office: '6', field: 0 })).toBeNull();
  });
});
