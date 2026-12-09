// EZD-1702 in the browser (AC-EZD-1702-1 "... and the message names the limit (MB for size, entity count for
// entities)"; vault/build/assumptions/EZD-1702.md Settled "Wording for Josh to confirm"). The upload clients turn the
// server's refusal into a typed error that carries the limit, and each screen that shows it has the message with the
// limit filled in, from the messages that screen's page or lazy module sends. Numbers are the settled fixture values
// (1 MB; 150,000 entities against 149,999). No live service: fetch is a stub (CLAUDE.md rule 5).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DxfTooLargeRefusal } from '../../lib/defaults/dxf-limits';
import { ImportUploadError, uploadAndStartImport } from '../../lib/imports/upload-client';
import type { UploadItem } from '../../lib/imports/upload-files';
import { MessagesProvider, useT } from '../../lib/messages';
import { pageMessages, type MessagePage } from '../../server/messages/page-messages';
import { screenSlice } from '../../server/messages/screen-messages';
import type { MessageKey } from '../../server/messages/catalog';
import { uploadReference } from './upload-reference';
import { uploadVersion } from './versions';

const P = '11111111-1111-4111-8111-111111111111';
const FILE_ID = '22222222-2222-4222-8222-222222222222';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
// The source-files route's answer for a DXF over a 1 MB limit.
const tooLarge = () =>
  json(400, { error: { code: 'dxf_too_large', message_key: 'error.invalid_input', params: { limit: 1 } } });

// Every call goes to `answer`; the calls are kept.
function stub(answer: (path: string) => Response) {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const path = typeof input === 'string' ? input : input.toString();
    calls.push(path);
    return answer(path);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const file = Object.assign(new Blob([new Uint8Array(Math.round(1.1 * 1048576))]), { name: 'A-101.dxf' });
const drawing: UploadItem<Blob>[] = [
  {
    id: 'i1',
    name: 'A-101.dxf',
    size: file.size,
    file,
    contentType: 'image/vnd.dxf',
    kind: 'dxf',
    kindEdited: false,
  },
];

function Say(props: { k: MessageKey; params: Record<string, string | number> }): ReactElement {
  const t = useT();
  return <p>{t(props.k, props.params)}</p>;
}
const say = (messages: Readonly<Record<string, unknown>>, k: MessageKey, params: Record<string, string | number>) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages as never}>
      <Say k={k} params={params} />
    </MessagesProvider>,
  );

describe('EZD-1702 upload clients carry the limit', () => {
  it('a reference upload refused for size throws the limit, and nothing more is sent', async () => {
    const h = stub(() => tooLarge());
    const err = await uploadReference({ projectId: P, file, fetchImpl: h.fetchImpl }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DxfTooLargeRefusal);
    expect(err).toMatchObject({ limit: 1 });
    expect(h.calls).toEqual([`/api/projects/${P}/source-files`]);
  });

  it('a new version refused for size throws the limit', async () => {
    const h = stub(() => tooLarge());
    const err = await uploadVersion({
      projectId: P,
      referenceId: FILE_ID,
      file,
      revLabel: 'B',
      sourceName: '',
      fetchImpl: h.fetchImpl,
    }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'dxf_too_large', limit: 1 });
  });

  it('an import refused for size names the file and the limit, and no bytes go up', async () => {
    const h = stub(() => tooLarge());
    const err = await uploadAndStartImport(P, drawing, {
      done: new Map(),
      fetchImpl: h.fetchImpl,
      retryDelaysMs: [],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ImportUploadError);
    expect(err).toMatchObject({ code: 'dxf_too_large', fileName: 'A-101.dxf', limit: 1 });
    expect(h.calls).toEqual([`/api/projects/${P}/source-files`]);
  });

  it("an import whose drawing is over the entity limit names the count and the limit (the layers route's answer)", async () => {
    // The file is already sent (its start, bytes and complete are EZD-301's, tested there); then its layers are read.
    const h = stub((path) =>
      path.endsWith('/layers')
        ? json(400, {
            error: {
              code: 'too_many_entities',
              message_key: 'error.invalid_input',
              params: { n: 150000, limit: 149999 },
            },
          })
        : json(500, {}),
    );
    const err = await uploadAndStartImport(P, drawing, {
      done: new Map([['i1', FILE_ID]]),
      fetchImpl: h.fetchImpl,
      retryDelaysMs: [],
      chooseLayers: async () => ({ layers: [], revLabel: 'A' }),
    }).catch((e: unknown) => e);
    expect(err).toMatchObject({
      code: 'dxf_too_many_entities',
      fileName: 'A-101.dxf',
      entities: 150000,
      limit: 149999,
    });
    expect(h.calls).toEqual([`/api/projects/${P}/source-files/${FILE_ID}/layers`]);
  });
});

describe('EZD-1702 the message names the limit on every screen that shows it', () => {
  const SIZE = 'This DXF is larger than 1 MB.';
  const COUNT =
    "This DXF has 150,000 entities. The limit is 149,999. Remove layers you don't need in your CAD program and upload again.";
  const size = (m: Readonly<Record<string, unknown>>) => say(m, 'office.upload.dxf_too_large' as MessageKey, { limit: 1 });
  const count = (m: Readonly<Record<string, unknown>>) =>
    say(m, 'office.upload.dxf_too_many_entities' as MessageKey, { n: '150,000', limit: '149,999' });

  it('New project (its lazy screen), the editor (references and Upload files) and the supplier page: size and count', () => {
    for (const m of [screenSlice('new-project'), pageMessages('editor'), pageMessages('supplier')]) {
      expect(size(m)).toContain(SIZE);
      expect(count(m)).toContain(COUNT.replace("'", '&#x27;'));
    }
  });

  it('Import review: the count', () => {
    expect(count(pageMessages('import_review' as MessagePage))).toContain(COUNT.replace("'", '&#x27;'));
  });

  it('Settings > Defaults: the two rows and their refusals', () => {
    const m = pageMessages('settings');
    expect(m['office.dxf_limits.row.dxf_max_mb' as MessageKey]).toBe('Largest DXF file (MB)');
    expect(m['office.dxf_limits.row.dxf_max_entities' as MessageKey]).toBe('Most DXF entities');
    expect(m['office.dxf_limits.error.dxf_max_mb' as MessageKey]).toBe('Enter a whole number from 1 to 50');
  });
});
