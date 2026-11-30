// EZD-1956 (audit 2026-11-23 U6): the office lists draw their empty message through the panel kit's EmptyState,
// offered from components/states, with each list's element, class and text kept (AC-EZD-1956-1..3).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmptyState as KitEmptyState } from '../panel/PanelParts';
import { EmptyState as StatesEmptyState } from './EmptyState';
import { EmptyState } from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
const components = path.resolve(here, '..');
const read = (rel: string) => readFileSync(path.join(components, rel), 'utf8');

// Each office list and the empty messages it shows (the test id, or the message key where the line has no id).
const LISTS: Record<string, string[]> = {
  'projects/ProjectsView.tsx': ['projects-empty', 'projects-no-match'],
  'projects/CustomerPicker.tsx': ['new-project-customer-empty', 'new-project-customer-no-match'],
  'settings/users/UsersPanel.tsx': ['users-no-match', 'users-inspector-empty'],
  'settings/users/ProjectAccess.tsx': ['${idPrefix}-empty'],
  'settings/sheet-presets/SheetPresetsPage.tsx': [
    'sheet-presets-empty',
    'sheet-presets-inspector-empty',
  ],
  'settings/libraries/LibrariesPanel.tsx': [
    'libraries-empty',
    'libraries-no-match',
    'library-inspector-empty',
    "office.libraries.notes_group_empty'",
  ],
  'settings/libraries/TaskTemplates.tsx': ['libraries-no-match'],
  'settings/catalog/ApplianceRatingsPage.tsx': ['appliance-ratings-empty'],
  'settings/company/CustomersPanel.tsx': [
    'customers-no-match',
    'customers-archived-empty',
    'customers-empty',
  ],
};

describe('EZD-1956 office lists use the shared EmptyState', () => {
  it('AC-EZD-1956-1: components/states offers the panel kit EmptyState itself', () => {
    expect(EmptyState).toBe(KitEmptyState);
    expect(StatesEmptyState).toBe(KitEmptyState);
  });

  for (const [file, marks] of Object.entries(LISTS)) {
    it(`AC-EZD-1956-1: ${file} draws every empty message through EmptyState from components/states`, () => {
      const text = read(file);
      expect(text).toMatch(
        /import \{[^}]*\bEmptyState\b[^}]*\} from '(\.\.\/)+states(\/EmptyState)?';/,
      );
      expect(text).not.toMatch(/from '[./]*panel\/PanelParts'/);
      for (const mark of marks) {
        const at = text.indexOf(
          mark.startsWith('office.')
            ? mark
            : `data-testid=${mark.includes('$') ? `{\`${mark}\`}` : `"${mark}"`}`,
        );
        expect(at, `${file}: ${mark}`).toBeGreaterThan(-1);
        const open = text.lastIndexOf('<', at);
        expect(text.slice(open, open + 11), `${file}: ${mark}`).toBe('<EmptyState');
      }
      // No list empty block is left as a bare element with the empty classes. The Libraries system tab's
      // read-only note borrows groupEmpty's look but is not an empty message, so it stays a paragraph.
      const bare = text
        .split('\n')
        .filter((l) =>
          /<(p|div)\b[^>]*className=\{styles\.(empty|inspectorEmpty|groupEmpty)\}/.test(l),
        )
        .filter((l) => !l.includes("'office.libraries.system_read_only'"));
      expect(bare, file).toEqual([]);
    });
  }

  it('AC-EZD-1956-2: a paragraph empty line draws the same markup as before', () => {
    expect(
      renderToStaticMarkup(
        <EmptyState data-testid="sheet-presets-empty" className="empty">
          No sheet presets yet.
        </EmptyState>,
      ),
    ).toBe('<p data-testid="sheet-presets-empty" class="empty">No sheet presets yet.</p>');
  });

  it('AC-EZD-1956-2: a block empty message keeps its div, attributes and action', () => {
    expect(
      renderToStaticMarkup(
        <EmptyState as="div" data-testid="libraries-empty" data-tab="notes" className="empty">
          No notes yet.
          <button type="button">Add note</button>
        </EmptyState>,
      ),
    ).toBe(
      '<div data-testid="libraries-empty" data-tab="notes" class="empty">No notes yet.<button type="button">Add note</button></div>',
    );
  });

  it('AC-EZD-1956-3: the empty classes and texts are untouched (one look for all waits for Q-0797)', () => {
    // Each list still passes its own class; none switched to a shared one.
    expect(read('projects/ProjectsView.tsx')).toContain(
      '<EmptyState as="div" className={styles.empty} data-testid="projects-empty">',
    );
    expect(read('settings/users/UsersPanel.tsx')).toContain(
      '<EmptyState data-testid="users-inspector-empty" className={styles.inspectorEmpty}>',
    );
    expect(read('settings/libraries/LibrariesPanel.tsx')).toContain(
      '<EmptyState className={styles.groupEmpty}>',
    );
  });
});
