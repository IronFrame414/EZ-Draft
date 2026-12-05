// EZD-650 (vault/build/assumptions/EZD-650.md Settled "Garage door number and schedule"): a garage door is named as
// one, with its number from the door series, wherever an object label is shown (conflicts, issue lists).
import { describe, expect, it } from 'vitest';
import { catalogFor } from '../../server/messages/catalog';
import { objectLabel } from './conflicts';

describe('EZD-650 garage door object label', () => {
  it('is "Garage door {number}", or "Garage door" with no number; never a window', () => {
    const gd = (number?: number) => ({ type: 'opening', data: { attributes: { kind: 'garage_door', number } } });
    expect(objectLabel(gd(3))).toEqual({ key: 'office.conflicts.object.garage_door', params: { number: 3 } });
    expect(objectLabel(gd())).toEqual({ key: 'office.conflicts.object.garage_door_unnumbered', params: {} });
    const en = catalogFor('office', 'en') as Record<string, unknown>;
    expect(en['office.conflicts.object.garage_door']).toBe('Garage door {number}');
    expect(en['office.conflicts.object.garage_door_unnumbered']).toBe('Garage door');
  });
});
