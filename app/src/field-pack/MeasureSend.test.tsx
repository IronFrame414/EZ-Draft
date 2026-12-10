// EZD-1407 (S17 Controls "Send measurement", "Flag conflict to office"; Permissions "Flag conflict to office: Flag
// conflict. Send measurement: Send field measurement", "Controls the user lacks are hidden"; Decision 2 "separate
// buttons"; board S17Field "Flag conflict", "Send measurement"; vault/build/assumptions/EZD-1407.md Settled
// "Permissions", "Wording"). Static markup, as MeasurePanel.test.tsx; the taps, the toasts and the queue are covered
// by e2e/field-pack-send.spec.ts. Points sit on SB36's front corners, (15, 24) and (51, 24), 36" apart
// (measure-test-model.ts), so the drawing value is 36 and a typed 36 1/4" is 36.25.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/states/ToastProvider';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { MeasurePanel, measureOps, type MeasureSend } from './MeasurePanel';
import { NO_POINTS, placeAt, type MeasurePoints } from './measure';
import { measureTargets } from './measure-targets';
import { M_FLOOR, M_ROOM, M_SB36, measureStored } from './measure-test-model';
import { DEFAULT_LAYERS } from './plan-layers';
import { fieldPlanData, parseObjects } from './plan/plan-drawing';
import type { FieldPackModel } from './types';

const stored = measureStored();
const MODEL: FieldPackModel = {
  objects: stored,
  finishNames: {},
  plan: fieldPlanData(stored, {}),
  measure: measureTargets(parseObjects(stored)),
};
const targets = MODEL.measure![M_FLOOR.toLowerCase()]!;
const SB36_FRONT: MeasurePoints = { a: placeAt(targets, { x: 15, y: 24 }), b: placeAt(targets, { x: 51, y: 24 }) };
const PROJECT = 'b1111111-1111-4111-8111-111111111111';
const ISSUE = 'b2222222-2222-4222-8222-222222222222';
const BOTH: MeasureSend = { projectId: PROJECT, issueId: ISSUE, canSend: true, canFlag: true };

function render(p: Partial<Parameters<typeof MeasurePanel>[0]> = {}, language: 'en' | 'es' = 'en'): string {
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <ToastProvider>
        <MeasurePanel
          model={MODEL}
          room={M_ROOM}
          layers={DEFAULT_LAYERS}
          onToggle={() => {}}
          tolerance={0.125}
          initialPoints={SB36_FRONT}
          send={BOTH}
          {...p}
        />
      </ToastProvider>
    </MessagesProvider>,
  );
}

const button = (html: string, id: string): string | null =>
  new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0] ?? null;

describe('EZD-1407 Send measurement and Flag conflict on the Measure sheet', () => {
  it('a member with both switches sees both buttons, worded as the board, with Add photo and the note', () => {
    const html = render({ initialTyped: '36 1/4"' });
    expect(button(html, 'send-measurement')).not.toBeNull();
    expect(button(html, 'flag-conflict')).not.toBeNull();
    expect(html).toContain('Send measurement</button>');
    expect(html).toContain('Flag conflict</button>');
    expect(html).toContain('Add photo');
    expect(html).toContain('Note (optional)');
    expect(button(html, 'send-measurement')).not.toContain('disabled');
    expect(button(html, 'flag-conflict')).not.toContain('disabled');
  });

  it('Decision 2: they are two separate buttons', () => {
    const html = render();
    expect(html.match(/data-testid="send-measurement"/g)).toHaveLength(1);
    expect(html.match(/data-testid="flag-conflict"/g)).toHaveLength(1);
  });

  it('without Send field measurement (the Crew preset) only Flag conflict shows', () => {
    const html = render({ send: { ...BOTH, canSend: false } });
    expect(button(html, 'send-measurement')).toBeNull();
    expect(html).not.toContain('Send measurement');
    expect(button(html, 'flag-conflict')).not.toBeNull();
  });

  it('without Flag conflict only Send measurement shows', () => {
    const html = render({ send: { ...BOTH, canFlag: false } });
    expect(button(html, 'flag-conflict')).toBeNull();
    expect(html).not.toContain('Flag conflict');
    expect(button(html, 'send-measurement')).not.toBeNull();
  });

  it('with neither switch nothing of the two shows: no buttons, no photo, no note', () => {
    const html = render({ send: { ...BOTH, canSend: false, canFlag: false } });
    expect(html).not.toContain('data-testid="measure-send-actions"');
    expect(html).not.toContain('Send measurement');
    expect(html).not.toContain('Flag conflict');
    expect(html).not.toContain('Note (optional)');
  });

  it('with no measurement on the sheet there is nothing to send', () => {
    const html = render({ initialPoints: NO_POINTS });
    expect(html).not.toContain('data-testid="measure-send-actions"');
  });

  it('a typed value that does not read disables both buttons', () => {
    const html = render({ initialTyped: 'abc' });
    expect(button(html, 'send-measurement')).toContain('disabled');
    expect(button(html, 'flag-conflict')).toContain('disabled');
  });

  it('Save PDF stays on the sheet beside them', () => {
    const html = render({ savePdf: async () => 'saved' });
    expect(html).toContain('data-testid="save-pdf"');
    expect(html.indexOf('data-testid="save-pdf"')).toBeLessThan(html.indexOf('data-testid="flag-conflict"'));
    expect(html.indexOf('data-testid="flag-conflict"')).toBeLessThan(html.indexOf('data-testid="send-measurement"'));
  });

  it('a Spanish user reads Spanish', () => {
    const html = render({}, 'es');
    expect(html).toContain('Enviar medida</button>');
    expect(html).toContain('Reportar conflicto</button>');
    expect(html).toContain('Agregar foto');
    expect(html).toContain('Nota (opcional)');
  });

  it('the toasts are worded as the spec and the settled proposal, in both languages', () => {
    const en = catalogFor('field', 'en');
    const es = catalogFor('field', 'es');
    expect(en['field.pack.measure.sent']).toBe('Sent to office for approval');
    expect(en['field.pack.measure.flagged']).toBe('Conflict flagged to office');
    expect(en['field.pack.measure.queued']).toBe("Saved on this phone. It will send when you're back online.");
    expect(es['field.pack.measure.sent']).toBe('Enviado a la oficina para aprobación');
    expect(es['field.pack.measure.flagged']).toBe('Conflicto reportado a la oficina');
    expect(es['field.pack.measure.queued']).toBe(
      'Guardado en este teléfono. Se enviará cuando vuelvas a tener conexión.',
    );
  });
});

describe('EZD-1407 measureOps: what is sent', () => {
  it('carries the object, the room, the two points, the value and the drawing value', () => {
    expect(measureOps(ISSUE, M_ROOM, M_SB36, SB36_FRONT, { measured: 36.25, drawing: 36 })).toEqual({
      issueId: ISSUE,
      roomId: M_ROOM,
      objectId: M_SB36,
      a: { x: 15, y: 24 },
      b: { x: 51, y: 24 },
      measured: 36.25,
      drawing: 36,
      note: null,
    });
  });

  it('All rooms and a span between two objects send no room and no object', () => {
    const ops = measureOps(ISSUE, null, null, SB36_FRONT, { measured: 36, drawing: 36 });
    expect(ops?.roomId).toBeNull();
    expect(ops?.objectId).toBeNull();
  });

  it('an object id that is not a model id is left out', () => {
    expect(measureOps(ISSUE, 'r1', 'SB36', SB36_FRONT, { measured: 36, drawing: 36 })).toMatchObject({
      roomId: null,
      objectId: null,
    });
  });

  it('nothing to send without both points or without a length', () => {
    expect(measureOps(ISSUE, M_ROOM, null, NO_POINTS, { measured: 36, drawing: 36 })).toBeNull();
    expect(measureOps(ISSUE, M_ROOM, null, SB36_FRONT, { measured: 0, drawing: 0 })).toBeNull();
  });
});
