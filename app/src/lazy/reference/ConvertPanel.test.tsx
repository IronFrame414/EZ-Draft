// EZD-906 (S11 Convert layer "Converted layers show 'Converted'. Text explains result"; S11 Permissions "Convert needs
// Edit model"; States view-only; vault/build/assumptions/EZD-906.md Settled "The action box's result line", "Convert
// all and Convert none", "Who may convert"): the reference panel's convert parts, rendered with the editor's messages.
// The result line's words are the Settled wording row's; a layer starts with the role its name suggests (EZD-306).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ReferencePanel } from './ReferencePanel';
import { createReferenceView } from './reference-view';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const FILES = [
  { name: 'A-WALL', color: '#ffffff', visible: true, count: 9 },
  { name: 'A-DOOR', color: '#00ff00', visible: true, count: 2 },
  { name: 'A-FURN', color: '#808080', visible: true, count: 38, converted: true },
];
const start = async () => {};

function view(selected: string | null) {
  const v = createReferenceView();
  v.setFiles('r1', 'A-101.dxf', FILES);
  v.select(selected);
  return v;
}

const tag = (html: string, testId: string) => {
  const at = html.indexOf(`data-testid="${testId}"`);
  expect(at, testId).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
};

describe('EZD-906 reference panel convert', () => {
  it('the action box explains the result with the guessed role and offers the four roles and Convert', () => {
    const html = render(
      <ReferencePanel view={view('A-WALL')} store={null} convert={{ may: true, start }} />,
    );
    expect(html).toContain(
      'data-testid="reference-convert-result">Converts to walls. Original layer stays as reference.<',
    );
    for (const role of ['Walls', 'Doors', 'Windows', 'Rooms'])
      expect(html).toContain(`>${role}</option>`);
    expect(tag(html, 'reference-convert-role')).toContain('aria-label="Read A-WALL as"');
    expect(tag(html, 'reference-convert')).not.toContain('disabled');
    expect(html).toContain('>Convert</button>');

    const door = render(
      <ReferencePanel view={view('A-DOOR')} store={null} convert={{ may: true, start }} />,
    );
    expect(door).toContain('Converts to doors. Original layer stays as reference.');
  });

  it('a converted layer keeps its Converted badge and its Convert is off', () => {
    const html = render(
      <ReferencePanel view={view('A-FURN')} store={null} convert={{ may: true, start }} />,
    );
    expect(tag(html, 'reference-convert')).toContain('disabled');
    expect(html).toContain('>Converted<');
  });

  it('while view only every Convert is off', () => {
    const html = render(
      <ReferencePanel view={view('A-WALL')} store={null} convert={{ may: false, start }} />,
    );
    expect(tag(html, 'reference-convert')).toContain('disabled');
  });

  it('without Edit model there is no convert line, select or button', () => {
    const html = render(<ReferencePanel view={view('A-WALL')} store={null} />);
    expect(html).toContain('data-testid="reference-action-box"');
    expect(html).not.toContain('reference-convert');
    expect(html).not.toContain('Original layer stays as reference');
  });
});
