// EZD-1712 (AC-EZD-1712-1; Q-0237; 13b R2; vault/build/assumptions/EZD-1712.md Settled "Over the plan", "Where it
// shows", wording rows). Expected text: the wording rows ("Office users", "{used} of {included}", "{n} extra at $10 a
// month", "Field and crew users: {n} (no charge)") with Q-0237's 5 included office users and $10 a month per extra
// one; amber at 5 and over; the dollar amount only for See company costs.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { SeatsMeter } from './SeatsMeter';

const render = (office: number, field: number, showCost: boolean) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <SeatsMeter counts={{ office, field }} showCost={showCost} />
    </MessagesProvider>,
  ).replace(/<!-- -->/g, '');

describe('EZD-1712 SeatsMeter', () => {
  it('M1 AC-EZD-1712-1: 6 office users shows 6 of 5 and 1 extra at $10 a month, amber', () => {
    const html = render(6, 2, true);
    expect(html).toContain('Office users');
    expect(html).toContain('>6 of 5<');
    expect(html).toContain('1 extra at $10 a month');
    expect(html).toContain('Field and crew users: 2 (no charge)');
    expect(html).toContain('data-seats-full="true"');
  });

  it('M2 without See company costs: the extra count, no dollar amount', () => {
    const html = render(7, 0, false);
    expect(html).toContain('>7 of 5<');
    expect(html).toContain('>2 extra<');
    expect(html).not.toContain('$');
  });

  it('M3 under the plan: no extra line, not amber; amber from 5', () => {
    const under = render(4, 3, true);
    expect(under).toContain('>4 of 5<');
    expect(under).not.toContain('extra');
    expect(under).toContain('data-seats-full="false"');
    const at = render(5, 0, true);
    expect(at).toContain('>5 of 5<');
    expect(at).not.toContain('extra');
    expect(at).toContain('data-seats-full="true"');
  });

  it('M4 the meter reads as a meter of the 5 included seats', () => {
    const html = render(6, 0, true);
    expect(html).toContain('role="meter"');
    expect(html).toContain('aria-valuemax="5"');
    expect(html).toContain('aria-valuenow="5"');
  });
});
