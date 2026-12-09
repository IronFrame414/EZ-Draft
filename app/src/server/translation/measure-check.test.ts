// EZD-1502 AC-EZD-1502-2 (Q-0792): the measurement check. Cases from the ticket (34 1/2" becomes 34") and the S16 Row
// warnings examples (34 1/2", 2700K, 120V 15A); the code abbreviations from the Settled "Prompt content" row.
import { describe, expect, it } from 'vitest';
import { keepsMeasurements, measureTokens } from './measure-check';

describe('EZD-1502 measurement check', () => {
  it('AC-EZD-1502-2 a draft that changes 34 1/2" to 34" fails the check', () => {
    expect(
      keepsMeasurements('Set the vanity top at 34 1/2" AFF', 'Coloque la cubierta del lavabo a 34" AFF'),
    ).toBe(false);
  });

  it('AC-EZD-1502-2 a draft that keeps every number and unit passes the check', () => {
    expect(
      keepsMeasurements('Set the vanity top at 34 1/2" AFF', 'Coloque la cubierta del lavabo a 34 1/2" AFF'),
    ).toBe(true);
    expect(
      keepsMeasurements(
        'Install 2700K LED cans on a 120V 15A GFCI circuit',
        'Instale luces LED de 2700K en un circuito GFCI de 120V 15A',
      ),
    ).toBe(true);
  });

  it('reads the S16 examples as numbers with their unit marks', () => {
    expect(measureTokens('34 1/2" 2700K 120V 15A')).toEqual(['120V', '15A', '2700K', '34 1/2"'].sort());
  });

  it('a dropped unit, a changed number or a lost code fails', () => {
    expect(keepsMeasurements('Run 120V to the hood', 'Lleve 120 a la campana')).toBe(false);
    expect(keepsMeasurements('Run 120V to the hood', 'Lleve 240V a la campana')).toBe(false);
    expect(keepsMeasurements('Add a GFCI outlet', 'Agregue un tomacorriente')).toBe(false);
    expect(keepsMeasurements("Frame a 6' wall", 'Arme un muro de 6 pies')).toBe(false);
    expect(keepsMeasurements('Two 2x4 plates', 'Dos placas de 2x4 y 2x4')).toBe(false);
  });

  it('the Spanish word "A" and quotes around words are not units', () => {
    expect(keepsMeasurements('Move the sink', 'A mover el "fregadero"')).toBe(true);
    expect(keepsMeasurements('Hang 15 sheets', 'Cuelgue 15 hojas de "drywall"')).toBe(true);
  });

  it('a number written after a slash still counts', () => {
    expect(keepsMeasurements('Run a 120V/15A circuit', 'Circuito de 120V/20A')).toBe(false);
    expect(keepsMeasurements('Run a 120V/15A circuit', 'Circuito de 120V/15A')).toBe(true);
  });

  it('the order of the numbers may change', () => {
    expect(keepsMeasurements('12" from 3 1/2" edge', 'a 3 1/2" del borde, 12"')).toBe(true);
  });
});
