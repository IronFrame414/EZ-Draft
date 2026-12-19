// EZD-2171 (accessibility audit 2026-12-17 N3, N6, N7, N9; AC-EZD-2171-1 to -4): the markup and source half of the
// four fixes (the unit tests have no DOM). The keyboard and focus half is in e2e: sheet-rail-buttons.spec.ts (the
// Symbol key menu's arrow keys, Escape and aria-expanded) and ezd-2116-task-photos.spec.ts (the task photo's focus and
// Escape). Expected text: the editor's existing "{name} · Editing" (office.lock.presence_editing, LockUi); the media
// query is the audit's (any-pointer: coarse).
// AC-EZD-2171-5 (tests cover each; the gate passes): this file covers AC-EZD-2171-1 to -4, the two e2e specs above cover
// the keyboard and focus of -2 and -3, and the gate (`node scripts/check.mjs`) runs all three.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { pageMessages } from '../server/messages/page-messages';
import { ProjectCard } from '../components/projects/ProjectCard';
import { ToolRail } from '../components/shell/ToolRail';
import type { RailTool } from '../components/shell/rail-types';
import { attr, elements } from '../../test-harness/projects-markup';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');
const office = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

describe('EZD-2171 N3 the Projects card lock badge names who is editing', () => {
  const card = {
    id: '44444444-4444-4444-8444-444444444444',
    name: 'Kitchen remodel',
    clientName: null,
    address: '4 Lock St',
    status: 'draft' as const,
    openItems: 0,
    hasThumbnail: false,
  };

  it('AC-EZD-2171-1: its accessible name is "{name} · Editing"; the initials when there is no name', () => {
    const named = elements(
      office(<ProjectCard project={{ ...card, lockHolder: { name: 'Dana Reyes', initials: 'DR' } }} />),
      'project-card-lock-holder',
    );
    expect(attr(named[0]!.attrs, 'aria-label')).toBe('Dana Reyes · Editing');
    const unnamed = elements(
      office(<ProjectCard project={{ ...card, lockHolder: { name: null, initials: 'D' } }} />),
      'project-card-lock-holder',
    );
    expect(attr(unnamed[0]!.attrs, 'aria-label')).toBe('D · Editing');
  });

  it('the Projects page is sent the text (a page sends only its own messages)', () => {
    expect(pageMessages('projects')['office.lock.presence_editing' as never]).toBe('{name} · Editing');
  });
});

describe('EZD-2171 N6 the Symbol key menu is a keyboard menu', () => {
  const tools: RailTool[] = [
    { kind: 'tool', id: 'select', icon: 'arrow_selector_tool', label: 'office.sheets.tool.select' },
    { kind: 'tool', id: 'symbol-key', icon: 'key', label: 'office.sheets.tool.symbol_key', menu: true },
  ];
  const tag = (markup: string, id: string) =>
    new RegExp(`<button[^>]*data-rail-tool="${id}"[^>]*>`).exec(markup)?.[0] ?? '';

  it('AC-EZD-2171-2: a menu tool says it opens a menu, and aria-expanded follows whether it is open', () => {
    const closed = office(<ToolRail top={tools} bottom={[]} activeId="select" onSelect={() => {}} />);
    expect(tag(closed, 'symbol-key')).toContain('aria-haspopup="menu"');
    expect(tag(closed, 'symbol-key')).toContain('aria-expanded="false"');
    expect(tag(closed, 'select')).not.toContain('aria-expanded');
    const open = office(
      <ToolRail top={tools} bottom={[]} activeId="select" pressedIds={['symbol-key']} onSelect={() => {}} />,
    );
    expect(tag(open, 'symbol-key')).toContain('aria-expanded="true"');
  });

  it('AC-EZD-2171-2: the menu is built on the shared menu helper, which moves between radio items too', () => {
    const rail = read('lazy/sheets-screen/SheetRail.tsx');
    expect(rail).toContain("from '../../a11y/use-menu-dismiss'");
    expect(rail).toMatch(/useMenuDismiss\(\{/);
    // The hand-made Escape listener is gone.
    expect(rail).not.toMatch(/e\.key !== 'Escape'/);
    expect(read('a11y/use-menu-dismiss.ts')).toContain('[role="menuitemradio"]');
  });
});

describe('EZD-2171 N7 the phone task photo is the shared inline dialog', () => {
  it('AC-EZD-2171-3: the full-size photo is an InlineDialog that gives focus back to its thumbnail', () => {
    const text = read('field-pack/TaskPhotos.tsx');
    expect(text).toContain("from '../a11y/InlineDialog'");
    const open = /<InlineDialog\s[\s\S]*?data-testid="task-photo-full"/.exec(text);
    expect(open).not.toBeNull();
    expect(open![0]).toContain('returnTo=');
    expect(open![0]).toContain('aria-label=');
    expect(text).not.toContain('role="dialog"');
  });
});

describe('EZD-2171 N9 the detail editor touch rules use any-pointer', () => {
  it('AC-EZD-2171-4: no (pointer: coarse) block is left; the touch blocks are (any-pointer: coarse)', () => {
    const css = read('editor/details/DetailEditor.module.css').replace(/\/\*[\s\S]*?\*\//g, ' ');
    expect(css).not.toMatch(/@media\s*\(pointer:\s*coarse\)/);
    // The four the audit names and the one EZD-2132 added.
    expect(css.match(/@media \(any-pointer: coarse\)/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });
});
