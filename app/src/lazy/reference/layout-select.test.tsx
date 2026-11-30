// AC-EZD-905-1: "The selector lists Model and each paper-space layout of the fixture DXF, and each layout's entity
// count equals the parser's." The fixture is converted by the job's own conversion; the choices are what the files
// route answers (reference-read.ts spaceChoices); the select is rendered with the reference screen's own messages.
// Names and counts come from fixtures/synthetic/architect-plan.dxf.expected.json (the generator's declarations); the
// parser's count is a fresh run of the app's one parser grouped by owner (convert.layouts.test.ts holds the same).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { screenSlice } from '../../server/messages/screen-messages';
import { convertReferenceDxf } from '../../server/jobs/reference-dxf/convert';
import { createDxfParser } from '../../server/jobs/reference-dxf/parser';
import { spaceChoices } from '../../server/references/reference-read';
import { LayoutSelect } from './LayoutSelect';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const FIXTURE = path.join(repo, 'fixtures/synthetic/architect-plan.dxf');
const expected = JSON.parse(readFileSync(`${FIXTURE}.expected.json`, 'utf8')) as {
  layouts: Array<{ block: string; name: string; entities: number }>;
};

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={screenSlice('reference')}>
      {ui}
    </MessagesProvider>,
  );

type Owned = { ownerHandle?: string };
function parserCount(bytes: Buffer, block: string): number {
  const parsed = createDxfParser().parseSync(bytes.toString('latin1')) as {
    entities: Owned[];
    blocks: Record<string, Owned & { entities?: Owned[] }>;
  };
  const record = parsed.blocks[block]?.ownerHandle;
  const all = [
    ...parsed.entities,
    ...Object.values(parsed.blocks).flatMap((b) => b.entities ?? []),
  ];
  return all.filter((e) => record !== undefined && e.ownerHandle === record).length;
}

const options = (html: string) =>
  [...html.matchAll(/<option value="(\d+)" data-count="(\d+)"[^>]*>([^<]*)<\/option>/g)].map(
    (m) => ({
      space: Number(m[1]),
      count: Number(m[2]),
      label: m[3],
    }),
  );

describe('EZD-905 layout selector', () => {
  it('AC-EZD-905-1 lists Model and each layout of the fixture; each count equals the parser count', async () => {
    const bytes = readFileSync(FIXTURE);
    const { manifest } = await convertReferenceDxf(bytes);
    const html = render(
      <LayoutSelect choices={spaceChoices(manifest)} space={0} onChange={() => {}} />,
    );
    const opts = options(html);
    expect(opts.map((o) => o.label)).toEqual(['Model', 'A1.0 Floor plan', 'A2.0 Notes']);
    expect(opts.slice(1).map((o) => o.count)).toEqual(expected.layouts.map((l) => l.entities));
    expect(opts.slice(1).map((o) => o.count)).toEqual(
      expected.layouts.map((l) => parserCount(bytes, l.block)),
    );
    expect(html).toContain('aria-label="Layout"');
    expect(html).toContain('data-testid="reference-layout"');
  });

  it('Model is the default; the chosen layout is selected', () => {
    const choices = [
      { space: 0, name: 'Model', count: 3 },
      { space: 1, name: 'A1.0 Floor plan', count: 6 },
    ];
    expect(render(<LayoutSelect choices={choices} space={0} onChange={() => {}} />)).toMatch(
      /<option value="0" data-count="3" selected="">Model<\/option>/,
    );
    expect(render(<LayoutSelect choices={choices} space={1} onChange={() => {}} />)).toMatch(
      /<option value="1" data-count="6" selected="">A1.0 Floor plan<\/option>/,
    );
  });

  it('a file with no layouts shows no selector', () => {
    const html = render(
      <LayoutSelect
        choices={[{ space: 0, name: 'Model', count: 3 }]}
        space={0}
        onChange={() => {}}
      />,
    );
    expect(html).not.toContain('<select');
  });
});
