// EZD-2169 (audit 2026-12-17 N4; AC-EZD-2169-1, -2): while the Countertops screen hands the tablet bar its commands
// (screen-edit.ts), the bar shows Undo, Redo and Delete, the same buttons as the plan editor's (S03dTablet); Delete is
// greyed with nothing picked and runs the screen's delete when pressed. Static markup, as EditBar.adjust.test.tsx.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { EditBar } from './EditBar';
import { screenEdit, type ScreenEdit } from './screen-edit';
import type { SelectionController } from './selection-controller';

const selection = {
  getUi: () => ({ ids: [], selectMore: false }),
  subscribe: () => () => {},
  setSelectMore: vi.fn(),
  selectAll: vi.fn(),
} as unknown as SelectionController;

const bar = () =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <EditBar selection={selection} edit={null} />
    </MessagesProvider>,
  );
const button = (html: string, id: string) =>
  html.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? null;
const off = (html: string, id: string) => /\sdisabled=""/.test(button(html, id)!);

const commands = (o: Partial<ScreenEdit> = {}): ScreenEdit => ({
  canUndo: true,
  canRedo: false,
  canDelete: false,
  undo: vi.fn(),
  redo: vi.fn(),
  delete: vi.fn(),
  ...o,
});

afterEach(() => screenEdit.set(null));

describe('EZD-2169 tablet edit bar on the Countertops screen', () => {
  it('AC-EZD-2169-1 with no screen commands the bar has no Undo, Redo or Delete (as before)', () => {
    const html = bar();
    expect(button(html, 'edit-undo')).toBeNull();
    expect(button(html, 'edit-redo')).toBeNull();
    expect(button(html, 'edit-delete')).toBeNull();
    expect(button(html, 'select-more')).not.toBeNull();
  });

  it('AC-EZD-2169-1 the screen commands show Undo, Redo and Delete in the plan bar order, labelled as there', () => {
    screenEdit.set(commands());
    const html = bar();
    const order = ['edit-undo', 'edit-redo', 'edit-delete', 'select-more', 'select-all'].map((id) =>
      html.indexOf(`data-testid="${id}"`),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('>Undo<');
    expect(html).toContain('>Redo<');
    expect(html).toContain('>Delete<');
    expect(button(html, 'edit-duplicate')).toBeNull();
    expect(button(html, 'edit-copy')).toBeNull();
    expect(button(html, 'edit-paste')).toBeNull();
  });

  it('AC-EZD-2169-2 Delete is greyed with nothing picked and live with a pick; Undo and Redo follow the history', () => {
    screenEdit.set(commands());
    expect(['edit-undo', 'edit-redo', 'edit-delete'].map((id) => off(bar(), id))).toEqual([false, true, true]);
    screenEdit.set(commands({ canDelete: true, canUndo: false, canRedo: true }));
    expect(['edit-undo', 'edit-redo', 'edit-delete'].map((id) => off(bar(), id))).toEqual([true, false, false]);
  });

  it('AC-EZD-2169-2 the store tells readers only when a flag or a command changed', () => {
    const seen = vi.fn();
    const stop = screenEdit.subscribe(seen);
    const c = commands();
    screenEdit.set(c);
    screenEdit.set({ ...c });
    expect(seen).toHaveBeenCalledTimes(1);
    screenEdit.set({ ...c, canDelete: true });
    expect(seen).toHaveBeenCalledTimes(2);
    expect(screenEdit.get()?.canDelete).toBe(true);
    screenEdit.set(null);
    expect(seen).toHaveBeenCalledTimes(3);
    expect(screenEdit.get()).toBeNull();
    stop();
  });
});
