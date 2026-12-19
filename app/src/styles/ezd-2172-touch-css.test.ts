// EZD-2172 AC-1 (a11y audit 2026-12-17 N8; 11 Non-functional requirements "iPad touch targets at least 44 px"): the
// controls the audit lists under N8 get their 44 px size (var(--ez-touch-target)) only inside
// `@media (any-pointer: coarse)`, as EZD-2124 to EZD-2132 did, and the desktop rules keep the sizes the audit read.
// The rules sit after the desktop rule they enlarge, so they win on touch.
// AC-EZD-2172-4 (the gate passes): the gate's unit step runs this file.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cssRules } from './touch-targets';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');
const T = 'var(--ez-touch-target)';
const COARSE = '@media (any-pointer: coarse)';

type Rules = ReturnType<typeof cssRules>;
const parts = (sel: string) => sel.split(',').map((s) => s.trim());
const indexOf = (rules: Rules, sel: string, coarse: boolean) =>
  rules.findIndex(
    (r) =>
      parts(r.selector).includes(sel) && (coarse ? r.media.includes(COARSE) : r.media.length === 0),
  );
const declsOf = (rules: Rules, i: number) => new Map(rules[i]?.decls ?? []);

const H = ['min-height'];
const WH = ['min-width', 'min-height'];
const SELECT = ['height'];

// [file, selector, the size properties set to the touch target on touch]
const N8: Array<[string, string, string[]]> = [
  ['components/catalog-drawer/AddProductCard.module.css', '.fileName', H],
  ['components/shell/ClientCommentsList.module.css', '.back', H],
  ['components/shell/ClientCommentsList.module.css', '.link', H],
  ['components/shell/ClientCommentsList.module.css', '.where', H],
  ['components/notifications/NotificationBell.module.css', '.link', H],
  ['editor/check/CheckResultsPanel.module.css', '.close', WH],
  ['editor/conflicts/ConflictPanel.module.css', '.close', ['width', 'height']],
  ['lazy/my-profile/my-profile.module.css', '.input', ['height']],
  ['editor/versions/VersionsPanel.module.css', '.input', H],
  ['editor/layers/LeftPanel.module.css', '.input', H],
  ['editor/layers/LeftPanel.module.css', '.select', SELECT],
  ['editor/ceiling/RoomCeiling.module.css', '.select', SELECT],
  ['lazy/fixtures-panel/FixturesPanel.module.css', '.input', H],
  ['lazy/fixtures-panel/FixturesPanel.module.css', 'select.input', SELECT],
  ['components/settings/libraries/Libraries.module.css', '.ttLink', H],
  ['components/settings/libraries/Libraries.module.css', '.ttHandle', WH],
  ['components/settings/libraries/Libraries.module.css', '.ttIconButton', WH],
  ['components/settings/libraries/Libraries.module.css', '.ttPhaseName', H],
  ['lazy/sheets-screen/SheetsScreen.module.css', '.issueFile', H],
  ['editor/details/DetailEditor.module.css', '.warningCount', WH],
];

// The desktop sizes the audit read, unchanged: [file, selector, property, value].
const DESKTOP: Array<[string, string, string, string]> = [
  ['editor/check/CheckResultsPanel.module.css', '.close', 'padding', '4px'],
  ['editor/conflicts/ConflictPanel.module.css', '.close', 'width', '36px'],
  ['editor/conflicts/ConflictPanel.module.css', '.close', 'height', '36px'],
  ['lazy/my-profile/my-profile.module.css', '.input', 'height', '38px'],
  ['components/settings/libraries/Libraries.module.css', '.ttHandle', 'padding', '2px'],
  ['components/settings/libraries/Libraries.module.css', '.ttPhaseName', 'padding', '2px 4px'],
  ['components/shell/ClientCommentsList.module.css', '.back', 'padding', '0'],
  ['components/notifications/NotificationBell.module.css', '.link', 'padding', '0'],
  ['editor/details/DetailEditor.module.css', '.warningCount', 'padding', '0'],
  ['editor/versions/VersionsPanel.module.css', '.input', 'padding', '8px 10px'],
  ['editor/ceiling/RoomCeiling.module.css', '.select', 'padding', '8px 10px'],
  ['lazy/fixtures-panel/FixturesPanel.module.css', '.input', 'padding', '6px 8px'],
];

describe('EZD-2172 AC-1: the N8 controls are at least 44 px on touch, desktop unchanged', () => {
  it.each(N8)(
    'AC-EZD-2172-1: %s %s is sized to the touch target inside (any-pointer: coarse)',
    (file, sel, props) => {
      const rules = cssRules(read(file));
      const coarse = indexOf(rules, sel, true);
      expect(coarse, `${file} ${sel} coarse rule`).toBeGreaterThanOrEqual(0);
      const d = declsOf(rules, coarse);
      for (const p of props) expect(d.get(p), `${file} ${sel} ${p}`).toBe(T);
      // after the desktop rule it enlarges, when there is one
      const desktop = indexOf(rules, sel.replace(/^select/, ''), false);
      if (desktop >= 0) expect(coarse).toBeGreaterThan(desktop);
    },
  );

  it.each(N8)('AC-EZD-2172-1: %s %s has no touch size outside the coarse block', (file, sel) => {
    const cls = sel.replace(/^select/, '');
    for (const r of cssRules(read(file)))
      if (r.media.length === 0 && parts(r.selector).some((p) => p === cls || p === sel))
        for (const [p, v] of r.decls) expect(`${p}: ${v}`, `${file} ${sel}`).not.toContain(T);
  });

  it.each(DESKTOP)('AC-EZD-2172-1: desktop %s %s keeps %s: %s', (file, sel, prop, value) => {
    const rules = cssRules(read(file));
    const i = indexOf(rules, sel, false);
    expect(i, `${file} ${sel}`).toBeGreaterThanOrEqual(0);
    expect(declsOf(rules, i).get(prop)).toBe(value);
  });

  it('AC-EZD-2172-1: the inline links on touch become boxes so min-height applies', () => {
    for (const [file, sel] of [
      ['components/catalog-drawer/AddProductCard.module.css', '.fileName'],
      ['components/shell/ClientCommentsList.module.css', '.where'],
      ['lazy/sheets-screen/SheetsScreen.module.css', '.issueFile'],
    ] as const) {
      const rules = cssRules(read(file));
      const display = declsOf(rules, indexOf(rules, sel, true)).get('display');
      expect(display, `${file} ${sel}`).toMatch(/^inline-(block|flex)$/);
    }
  });

  it('AC-EZD-2172-1: the controls use the classes the rules size (file:line list in the audit)', () => {
    const uses: Array<[string, string]> = [
      ['components/catalog-drawer/FieldRows.tsx', 'styles.fileName'],
      ['components/shell/ClientCommentsList.tsx', 'styles.back'],
      ['components/shell/ClientCommentsList.tsx', 'styles.link'],
      ['components/shell/ClientCommentsList.tsx', 'styles.where'],
      ['lazy/notification-panel/NotificationPanelView.tsx', 'styles.link'],
      ['editor/check/CheckResultsPanel.tsx', 'styles.close'],
      ['editor/conflicts/ConflictPanel.tsx', 'styles.close'],
      ['lazy/my-profile/MyProfileDialog.tsx', 'styles.input'],
      ['editor/versions/VersionsPanel.tsx', 'styles.input'],
      ['editor/layers/RoomFields.tsx', 'styles.input'],
      ['editor/layers/RoomFields.tsx', 'styles.select'],
      ['editor/ceiling/RoomCeiling.tsx', 'styles.select'],
      ['lazy/fixtures-panel/FixturesPanel.tsx', 'styles.input'],
      ['components/settings/libraries/TaskTemplates.tsx', 'styles.ttLink'],
      ['components/settings/libraries/TaskTemplates.tsx', 'styles.ttHandle'],
      ['components/settings/libraries/TaskTemplates.tsx', 'styles.ttIconButton'],
      ['components/settings/libraries/TaskTemplates.tsx', 'styles.ttPhaseName'],
      ['lazy/sheets-screen/IssueButton.tsx', 'styles.issueFile'],
      ['editor/details/DetailStatusBar.tsx', 'styles.warningCount'],
    ];
    for (const [file, ref] of uses) expect(read(file), `${file} ${ref}`).toContain(ref);
  });
});
