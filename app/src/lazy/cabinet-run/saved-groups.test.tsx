// EZD-2178 (AC-EZD-2178-1; S04 Controls "Tab: Saved | Left panel | Lists saved groups / runs from the company
// library; drag to place a copy", "Right-click box | Canvas | Context menu: Swap box, Duplicate, Delete, Save as group";
// audit 2026-12-17 N5 "The tab shows 'No saved groups yet' whatever the library holds"). Markup through
// renderToStaticMarkup (L-020). Expected values: board S04's run (B15, SB36 and W1530 saved as "Sink wall"), the
// catalog's "Save as group", "No saved groups yet" and "{count} boxes", and the menu order of S04.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { NO_CABINET_SELECTION, cabinetView, modelObjects } from '../../editor/cabinets/cabinet-view';
import { boardModel, CAB_FLOOR, cabId } from '../../editor/cabinets/test-utils/board-run';
import { CabinetSavedList } from './CabinetLibrary';
import { CabinetRunScreen, type CabinetEditHandlers } from './CabinetRunView';
import { cabinetGroupPayload, type CabinetGroupEntry } from './cabinet-groups';

const html = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  )
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

const objects = modelObjects(boardModel());
const view = cabinetView(objects, CAB_FLOOR)!;
const group = (id: string, name: string, ids: string[]): CabinetGroupEntry => ({
  id,
  name,
  data: cabinetGroupPayload(view, objects, ids)!,
});
const GROUPS = [
  group('g1', 'Sink wall', [cabId(2), cabId(4), cabId(7)]),
  group('g2', 'Corner filler', [cabId(1)]),
];

describe('EZD-2178 the Cabinet library Saved tab', () => {
  it('lists the saved groups by name with their box counts', () => {
    const s = html(<CabinetSavedList state={{ kind: 'ready', groups: GROUPS }} canEdit add={() => {}} />);
    const rows = [...s.matchAll(/data-testid="cabinet-library-saved-group" data-group-id="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(rows).toEqual(['g1', 'g2']);
    expect(s).toContain('>Sink wall<');
    // B15, SB36 and W1530 are three boxes; the F3 filler is no box.
    expect(s).toContain('>3 boxes<');
    expect(s).toContain('>Corner filler<');
    expect(s).toContain('>0 boxes<');
    expect(s).not.toContain('No saved groups yet');
  });

  it('with Edit model and the lock a group drags and is a button; without it neither', () => {
    const edit = html(<CabinetSavedList state={{ kind: 'ready', groups: GROUPS }} canEdit add={() => {}} />);
    expect(edit.match(/data-testid="cabinet-library-saved-group"[^>]*draggable="true"/g)).toHaveLength(2);
    expect(edit.match(/role="button"/g)).toHaveLength(2);
    expect(edit).toContain('<circle');
    const read = html(<CabinetSavedList state={{ kind: 'ready', groups: GROUPS }} canEdit={false} />);
    expect(read).not.toMatch(/draggable="true"/);
    expect(read).not.toMatch(/role="button"/);
  });

  it('says "No saved groups yet" only when the library holds none, and when the list fails it says so', () => {
    expect(html(<CabinetSavedList state={{ kind: 'ready', groups: [] }} canEdit />)).toContain(
      'No saved groups yet',
    );
    expect(html(<CabinetSavedList state={{ kind: 'failed' }} canEdit />)).toContain(
      "Couldn't load saved groups.",
    );
  });
});

describe('EZD-2178 the box menu', () => {
  const noop = () => {};
  const edit: CabinetEditHandlers = {
    beginResize: noop,
    beginMove: noop,
    move: () => false,
    end: () => false,
    cancel: noop,
    openWidth: noop,
    openHeight: noop,
    openMenu: noop,
    isDragging: false,
  };
  it('lists Swap box, Duplicate, Delete, Save as group, in S04 order', () => {
    const s = html(
      <CabinetRunScreen
        view={view}
        selection={NO_CABINET_SELECTION}
        onInput={noop}
        edit={edit}
        menu={{ x: 10, y: 20, onSwap: noop, onDuplicate: noop, onDelete: noop, onSaveGroup: noop }}
      />,
    );
    const items = [...s.matchAll(/role="menuitem"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(items).toEqual(['Swap box', 'Duplicate', 'Delete', 'Save as group']);
  });

  it('shows the saved line after a save', () => {
    const s = html(
      <CabinetRunScreen
        view={view}
        selection={NO_CABINET_SELECTION}
        onInput={noop}
        notice="office.saved_groups.saved"
      />,
    );
    expect(s).toMatch(/data-testid="cabinet-group-notice" role="status"><span>Saved to Saved groups.</);
  });
});
