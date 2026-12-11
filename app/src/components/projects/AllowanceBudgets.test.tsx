// EZD-1618 AC-EZD-1618-1 ("A member with See sell prices types a budget per allowance category in Project settings ›
// Allowances; a member without it sees no Allowances section"; assumptions EZD-1618 Settled wording: section
// "Allowances", "Budget", "No allowance categories yet. Add them in Settings › Catalog."). Static markup of the dialog's
// content, as ProjectSettingsDialog.test.tsx renders it. The dialog passes `allowances` only when the budgets route
// answered (See sell prices); without it the prop is null.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { draftOf, type ProjectSettings } from '../../lib/projects/project-settings';
import { catalogFor } from '../../server/messages/catalog';
import { ProjectSettingsContent, type AllowancesState } from './ProjectSettingsDialog';

const settings = (details: boolean): ProjectSettings => ({
  project: { id: 'p1', name: 'Lee bath', address: '1 Oak St', type: 'bath', scopeOfWork: '' },
  client: null,
  defaults: {},
  codeEdition: { own: null, effective: 'fbc9_nec2023' },
  can: { details, client: false, typeAndDefaults: details },
});

const render = (s: ProjectSettings, allowances: AllowancesState | null) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <ProjectSettingsContent
        load={{ status: 'ready', settings: s }}
        draft={draftOf(s)}
        holding={false}
        fields={{}}
        error={null}
        busy={false}
        online
        allowances={allowances}
        onDraft={() => {}}
        onRetry={() => {}}
        onSave={() => {}}
        onClose={() => {}}
      />
    </MessagesProvider>,
  );

const TWO: AllowancesState = {
  categories: [
    { id: 'cab', name: 'Cabinets', budgetAmount: null },
    { id: 'tile', name: 'Tile', budgetAmount: 3000 },
  ],
  texts: { cab: '', tile: '3000.00' },
  invalid: [],
};

describe('EZD-1618 Project settings › Allowances', () => {
  it('AC-EZD-1618-1: with See sell prices, one Budget field per allowance category', () => {
    const html = render(settings(true), TWO);
    const section = elements(html, 'project-settings-allowances');
    expect(section).toHaveLength(1);
    expect(textOf(section[0]!.inner)).toContain('Allowances');
    const rows = elements(html, 'project-settings-allowance');
    expect(rows.map((r) => attr(r.attrs, 'data-id'))).toEqual(['cab', 'tile']);
    expect(textOf(rows[0]!.inner)).toContain('Cabinets');
    const inputs = elements(html, 'project-settings-allowance-budget');
    expect(inputs.map((i) => attr(i.attrs, 'value'))).toEqual(['', '3000.00']);
    expect(attr(inputs[0]!.attrs, 'placeholder')).toBe('Budget');
    expect(attr(inputs[1]!.attrs, 'aria-label')).toBe('Tile Budget');
  });

  it('AC-EZD-1618-1: without See sell prices there is no Allowances section', () => {
    const html = render(settings(true), null);
    expect(elements(html, 'project-settings-allowances')).toHaveLength(0);
    expect(html).not.toContain('Allowances');
  });

  it('a member who may change only the budgets still gets Save', () => {
    expect(elements(render(settings(false), null), 'project-settings-save')).toHaveLength(0);
    expect(elements(render(settings(false), TWO), 'project-settings-save')).toHaveLength(1);
  });

  it('with no allowance categories it says where to add them', () => {
    const html = render(settings(true), { categories: [], texts: {}, invalid: [] });
    expect(textOf(elements(html, 'project-settings-allowances-empty')[0]!.inner)).toBe(
      'No allowance categories yet. Add them in Settings › Catalog.',
    );
    expect(elements(html, 'project-settings-allowance-budget')).toHaveLength(0);
  });

  it('a text that is not an amount shows the field error on its row', () => {
    const html = render(settings(true), { ...TWO, texts: { cab: 'lots', tile: '3000.00' }, invalid: ['cab'] });
    const errors = elements(html, 'project-settings-allowance-error');
    expect(errors).toHaveLength(1);
    expect(textOf(errors[0]!.inner)).toBe('Enter the budget in dollars and cents, like 3000.00.');
  });
});
