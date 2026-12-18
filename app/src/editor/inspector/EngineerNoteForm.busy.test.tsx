// EZD-2191 (AC-EZD-2191-2; flaky-test audit 2026-12-17 T6; vault/build/assumptions/EZD-2191.md): the engineer letter control says when
// its upload is busy and when it is done, and Save note waits while the letter is on its way. The busy flag is
// pure; the idle markup goes through renderToStaticMarkup in the real office catalog, as EngineerNoteForm.test.tsx.
// The uploading state in the running form is covered by app/e2e/bearing-wall.spec.ts B1 (the letter's last step is
// held there while the busy control is checked).
import { CURRENT_SCHEMA_VERSION, type EngineerNoteData } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createModelStore } from '../model/model-store';
import { baseObjects, F1, uid } from '../tools/test-utils/fixtures';
import { EngineerNoteForm, letterBusy } from './EngineerNoteForm';

const P = '11111111-1111-4111-8111-111111111111';
const FILE = '00000001-0000-4000-8000-000000000000';
const NOTE = uid(900);

function render(fileId: string | null) {
  const value: ObjectValue = {
    type: 'engineer_note',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { start: { x: 0, y: 0 }, end: { x: 144, y: 0 } },
      status: 'existing',
      level: F1,
      attributes: {
        wallId: uid(1),
        action: 'delete',
        engineerName: 'A. Engineer',
        approvedText: 'Header 2-2x12',
        fileId,
        letterOnFile: false,
      },
    } satisfies EngineerNoteData as unknown as Record<string, unknown>,
  };
  const store = createModelStore({ objects: new Map(baseObjects()).set(NOTE, value) });
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <EngineerNoteForm store={store} noteId={NOTE} canEdit projectId={P} />
    </MessagesProvider>,
  );
}

describe('EZD-2191 engineer letter upload state', () => {
  it('only an upload in progress is busy', () => {
    expect(letterBusy({ kind: 'uploading' })).toBe(true);
    expect(letterBusy({ kind: 'idle' })).toBe(false);
    expect(letterBusy({ kind: 'failed', code: 'upload_failed' })).toBe(false);
    expect(letterBusy({ kind: 'refused', reason: 'not_letter' })).toBe(false);
  });

  it('at rest the letter line is a status that is not busy, and Attach and Save are offered', () => {
    for (const [fileId, text, button] of [
      [null, 'No letter attached.', 'Attach letter'],
      [FILE, 'Letter attached.', 'Replace letter'],
    ] as const) {
      const html = render(fileId);
      const state = elements(html, 'engineer-letter-state')[0]!;
      expect(textOf(state.inner)).toBe(text);
      expect(attr(state.attrs, 'role')).toBe('status');
      expect(attr(state.attrs, 'aria-busy')).toBe('false');
      expect(elements(html, 'engineer-letter-uploading')).toHaveLength(0);
      const attach = elements(html, 'engineer-letter-attach')[0]!;
      expect(textOf(attach.inner)).toBe(button);
      expect(attach.attrs).not.toContain('disabled');
      expect(elements(html, 'engineer-save')[0]!.attrs).not.toContain('disabled');
    }
  });
});
