// EZD-1412 (S17 States "Revision conflict on reconnect: ... a sheet lists them with 'Resend against Rev N' or 'Discard'
// per item"; vault/build/assumptions/EZD-1412.md Settled "Wording for Josh to confirm": title "Made on an older
// version"; line "These were saved on {label}. The office has issued {current label} since."; buttons "Resend against
// {current label}" and "Discard"; Spanish alongside). Static markup inside the field messages, as the other field pack
// sheets' tests. A measurement queued on Rev 1 (36 1/4") and a task check after Rev 2 issued.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import type { FieldAction } from '../lib/outbox/field-action';
import { catalogFor } from '../server/messages/catalog';
import { StaleActionsSheet } from './StaleActionsSheet';
import type { FieldPack } from './types';

const conflict = {
  made: { kind: 'rev' as const, no: 1 },
  current: { kind: 'rev' as const, no: 2 },
  currentVersionId: 'a2222222-2222-4222-8222-222222222222',
};
const base = {
  projectId: 'p',
  baseVersionId: null,
  queuedAt: 1,
  photo: null,
  state: 'conflicted' as const,
  refusal: null,
  conflict,
};
const measurement: FieldAction = { ...base, id: 'm1', kind: 'measurement', ops: { measured: 36.25, note: null } };
const check: FieldAction = { ...base, id: 't1', kind: 'task_check', ops: { taskId: 'T1', done: true } };
const pack = {
  issueId: 'i',
  revision: { kind: 'rev', no: 2 },
  issuedAt: '2026-12-10T00:00:00Z',
  note: null,
  rooms: [],
  openTasks: 1,
  tasks: [
    {
      id: 'T1',
      roomId: null,
      room: 'Kitchen',
      phase: 'Demo',
      phasePosition: 0,
      position: 0,
      textEn: 'Remove the base cabinets',
      textEs: 'Quitar los gabinetes base',
      done: null,
      photos: 0,
    },
  ],
} satisfies FieldPack;

function render(language: 'en' | 'es', actions: FieldAction[]): string {
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <StaleActionsSheet
        actions={actions}
        pack={pack}
        language={language}
        onResend={async () => {}}
        onDiscard={async () => 'done'}
        onClose={() => {}}
      />
    </MessagesProvider>,
  );
}

const texts = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('EZD-1412 stale-actions sheet', () => {
  it('lists each flagged action with Resend against Rev 2 and Discard under the Rev 1 / Rev 2 line', () => {
    const html = render('en', [measurement, check]);
    expect(html).toContain('aria-label="Made on an older version"');
    expect(html).toContain('>Made on an older version</h2>');
    expect(texts(html, 'stale-actions-line')).toEqual([
      'These were saved on Rev 1. The office has issued Rev 2 since.',
    ]);
    expect(html.match(/data-testid="stale-action"/g)).toHaveLength(2);
    expect(html).toContain('Measurement<span');
    expect(html).toContain('36 1/4&quot;');
    expect(html).toContain('Task checked<span');
    expect(html).toContain('Remove the base cabinets');
    expect(texts(html, 'stale-action-resend')).toEqual(['Resend against Rev 2', 'Resend against Rev 2']);
    expect(texts(html, 'stale-action-discard')).toEqual(['Discard', 'Discard']);
  });

  it('is in Spanish for a Spanish crew member', () => {
    const html = render('es', [check]);
    expect(html).toContain('>Hecho en una versión anterior</h2>');
    expect(texts(html, 'stale-actions-line')).toEqual([
      'Se guardaron en Rev 1. La oficina emitió Rev 2 desde entonces.',
    ]);
    expect(html).toContain('Quitar los gabinetes base');
    expect(texts(html, 'stale-action-resend')).toEqual(['Reenviar con Rev 2']);
    expect(texts(html, 'stale-action-discard')).toEqual(['Descartar']);
  });

  it('says "an older version" when the versions have no number', () => {
    const html = render('en', [{ ...check, conflict: { made: null, current: null, currentVersionId: null } }]);
    expect(texts(html, 'stale-actions-line')).toEqual([
      'These were saved on an older version. The office has issued a newer one since.',
    ]);
    expect(texts(html, 'stale-action-resend')).toEqual(['Resend against the newest version']);
  });
});
