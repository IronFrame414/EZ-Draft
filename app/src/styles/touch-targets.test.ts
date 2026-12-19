// EZD-2172 AC-2 (audit 2026-12-17 N12; 11 Non-functional requirements "iPad touch targets at least 44 px"): one check
// over every component file. Each button, link, input, select and text area whose className names a CSS module class
// must be held on touch: the shared touch class (styles/touch.module.css), a size rule for one of its classes inside
// `(any-pointer: coarse)`, a 44 px height with every pointer, or a ::before / ::after tap area from
// --ez-touch-target. The few intentional exceptions are allowed below by file, tag and className, each with its
// reason; an allow-list entry that no longer matches a control fails too, so the list only shrinks.
// Expected values: 44 px is the spec's touch target (11 Non-functional requirements; tokens.css --ez-touch-target).
// AC-EZD-2172-4 (the gate passes): the gate's unit step runs this file.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  controlKey,
  controlsIn,
  cssModuleImports,
  heldBy,
  moduleInfo,
  type ModuleInfo,
} from './touch-targets';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOUCH_CSS = path.join(src, 'styles', 'touch.module.css');

// Dev benches under app/**/dev/ answer 404 in production (server/dev-gate.ts, each page's notFound()), so no
// finger reaches them.
const DEV_ROUTE = /^app\/(?:\([^)]+\)\/)?dev\//;

function componentFiles(dir = src, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) componentFiles(full, out);
    else if (e.name.endsWith('.tsx') && !e.name.endsWith('.test.tsx')) out.push(full);
  }
  return out;
}

const REASON = {
  card: 'a card or tile with a picture or several lines of text, taller than 44 px by its content',
  photoFull: 'the full-screen photo view: the whole screen is the button',
  thumb: 'a 64 px photo thumbnail (audit 2026-12-17 "What passed", FieldTasks.module.css)',
  inPlace:
    'an in-place text box drawn at the text or chip it edits, at plan or drawing scale, opened by a tap',
  codeRows:
    'a list row whose height is set in code: 44 px on touch (CodeRules.tsx TOUCH_ROW_PX, ReferenceDiff.tsx DIFF_ROW_TOUCH_PX)',
} as const;

/** file (from app/src) + tag + className as written → reason. */
const ALLOWED: Record<string, string> = {
  'app/(editor)/projects/[id]/renders/[renderId]/RenderViewScreen.tsx <a> styles.tile': REASON.card,
  'components/client/ClientPlans.tsx <button> styles.sheet': REASON.card,
  'components/client/CompareSheet.tsx <button> styles.column': REASON.card,
  'components/client/OptionCards.tsx <button> styles.optionItem': REASON.card,
  'components/projects/NewProjectStep2.tsx <button> on ? styles.source : `${styles.source} ${styles.sourceOff}`':
    REASON.card,
  'components/projects/ProjectCard.tsx <Link> styles.card': REASON.card,
  'lazy/cabinet-run/RunInspector.tsx <button> styles.tile': REASON.card,
  'lazy/render-setup/AnglePanel.tsx <button> styles.tile': REASON.card,
  'lazy/render-setup/StylePanel.tsx <button> styles.preset': REASON.card,
  'editor/field-conflicts/FieldConflictsPanel.tsx <button> styles.photoFull': REASON.photoFull,
  'editor/field-measurements/FieldMeasurementsInspector.tsx <button> styles.photoFull':
    REASON.photoFull,
  'editor/field-tasks/FieldTasks.tsx <a> styles.photoThumb': REASON.thumb,
  'editor/details/DetailDrawing.tsx <textarea> styles.textBox': REASON.inPlace,
  'editor/tools/text-box.tsx <textarea> styles.textBox': REASON.inPlace,
  'lazy/countertops/CountertopsView.tsx <input> styles.chipInput': REASON.inPlace,
  'components/settings/code-edition/CodeRules.tsx <button> styles.row': REASON.codeRows,
  'lazy/reference/ReferenceDiff.tsx <button> styles.row': REASON.codeRows,
};

function infoFor(file: string, tsx: string): Map<string, ModuleInfo> {
  const out = new Map<string, ModuleInfo>();
  for (const [ident, rel] of cssModuleImports(tsx)) {
    const css = rel.startsWith('@/')
      ? path.join(src, rel.slice(2))
      : path.resolve(path.dirname(file), rel);
    if (existsSync(css)) out.set(ident, moduleInfo(readFileSync(css, 'utf8'), css === TOUCH_CSS));
  }
  return out;
}

/** Every control that names a CSS module class and is not held on touch, as its allow-list key. */
function unheld(): { key: string; at: string }[] {
  const out: { key: string; at: string }[] = [];
  for (const file of componentFiles()) {
    const rel = path.relative(src, file).split(path.sep).join('/');
    if (DEV_ROUTE.test(rel)) continue;
    const tsx = readFileSync(file, 'utf8');
    const modules = infoFor(file, tsx);
    for (const c of controlsIn(tsx)) {
      if (c.classes.length === 0) continue; // no CSS module class here: sized by a parent rule or a shared part
      if (heldBy(c, modules) === null)
        out.push({ key: controlKey(rel, c), at: `${rel}:${c.line}` });
    }
  }
  return out;
}

const fixture = (css: string, tsx: string) => {
  const modules = new Map<string, ModuleInfo>([
    ['styles', moduleInfo(css, false)],
    ['touch', moduleInfo(readFileSync(TOUCH_CSS, 'utf8'), true)],
  ]);
  const head =
    "import styles from './X.module.css';\nimport touch from '../../styles/touch.module.css';\n";
  return controlsIn(head + tsx).map((c) => heldBy(c, modules));
};

describe('EZD-2172 AC-2: the check fails on a new touch control under 44 px', () => {
  it('AC-EZD-2172-2: a new small button, link or box with no touch rule is not held', () => {
    const css = '.tiny { padding: 2px; }\n.box { height: 32px; }';
    expect(fixture(css, '<button className={styles.tiny}>x</button>')).toEqual([null]);
    expect(fixture(css, '<a className={styles.tiny} href="/a">a</a>')).toEqual([null]);
    expect(fixture(css, '<Link className={styles.tiny} href="/a">a</Link>')).toEqual([null]);
    expect(fixture(css, '<input className={styles.box} />')).toEqual([null]);
    expect(fixture(css, '<select className={styles.box}></select>')).toEqual([null]);
    expect(fixture(css, '<textarea className={styles.box} rows={1} />')).toEqual([null]);
  });

  it('AC-EZD-2172-2: a coarse rule that sizes nothing, a rule under another media query, or a rule for a parent does not hold it', () => {
    const tsx = '<button className={styles.tiny}>x</button>';
    // the typed-text rule (font size only) is not a size
    expect(fixture('@media (any-pointer: coarse) { .tiny { font-size: 16px; } }', tsx)).toEqual([
      null,
    ]);
    // (pointer: coarse) is false with a trackpad (audit N9)
    expect(
      fixture('@media (pointer: coarse) { .tiny { min-height: var(--ez-touch-target); } }', tsx),
    ).toEqual([null]);
    expect(fixture('@media (min-width: 900px) { .tiny { min-height: 48px; } }', tsx)).toEqual([
      null,
    ]);
    // `.tiny .icon` sizes the icon, not .tiny
    expect(
      fixture(
        '@media (any-pointer: coarse) { .tiny .icon { min-height: var(--ez-touch-target); } }',
        tsx,
      ),
    ).toEqual([null]);
    // a 40 px height is under the target
    expect(fixture('.tiny { min-height: 40px; }', tsx)).toEqual([null]);
    // a rule for another tag with the same class (`select.tiny`) does not size a button
    expect(
      fixture(
        '@media (any-pointer: coarse) { select.tiny { height: var(--ez-touch-target); } }',
        tsx,
      ),
    ).toEqual([null]);
    // a small button shown on hover (opacity 0 without covering anything) is not a covered input
    expect(fixture('.tiny { opacity: 0; }', tsx)).toEqual([null]);
  });

  it('AC-EZD-2172-2: a touch rule, the touch class, a 44 px height or a tap area holds it', () => {
    const tsx = '<button className={styles.tiny}>x</button>';
    expect(
      fixture(
        '@media (any-pointer: coarse) { .tiny { min-height: var(--ez-touch-target); } }',
        tsx,
      ),
    ).toEqual(['touch rule']);
    expect(fixture('.tiny { height: 44px; }', tsx)).toEqual(['touch rule']);
    expect(
      fixture(
        '.tiny::after { content: ""; position: absolute; inset: calc(50% - var(--ez-touch-target) / 2); }',
        tsx,
      ),
    ).toEqual(['touch rule']);
    expect(fixture('', '<button className={`${styles.tiny} ${touch.target}`}>x</button>')).toEqual([
      'touch class',
    ]);
    // a className built from a named string counts that string's classes
    expect(
      fixture(
        '',
        'const button = `${styles.tiny} ${touch.target}`;\n<button className={button}>x</button>',
      ),
    ).toEqual(['touch class']);
  });

  it('AC-EZD-2172-2: a tick inside a touch-sized label, a hidden input and a two-row text area are held', () => {
    const css =
      '.tick { width: 18px; }\n.cover { position: absolute; inset: 0; opacity: 0; }\n' +
      '@media (any-pointer: coarse) { .row { min-height: var(--ez-touch-target); } }';
    expect(
      fixture(
        css,
        '<label className={styles.row}><input type="checkbox" className={styles.tick} /></label>',
      ),
    ).toEqual(['label touch rule']);
    expect(
      fixture(
        '@media (any-pointer: coarse) { select.box { height: var(--ez-touch-target); } }',
        '<select className={styles.box}></select>',
      ),
    ).toEqual(['touch rule']);
    expect(fixture(css, '<input type="checkbox" className={styles.cover} />')).toEqual([
      'hidden under its label or button',
    ]);
    expect(fixture(css, '<input type="hidden" className={styles.tick} />')).toEqual([
      'hidden input',
    ]);
    expect(fixture(css, '<textarea className={styles.tick} rows={2} />')).toEqual([
      'text area of two rows or more',
    ]);
    // a closed label before the tick does not count
    expect(
      fixture(
        css,
        '<label className={styles.row}>a</label>\n<input type="checkbox" className={styles.tick} />',
      ),
    ).toEqual([null]);
  });

  it('AC-EZD-2172-2: every touch-reachable control in the app is held on touch or allowed with a reason', () => {
    const found = unheld();
    const notAllowed = found.filter((f) => !(f.key in ALLOWED)).map((f) => `${f.at} ${f.key}`);
    expect(notAllowed).toEqual([]);
  });

  it('AC-EZD-2172-2: the allow list is short, every entry has a reason and still matches a control', () => {
    const keys = new Set(unheld().map((f) => f.key));
    const stale = Object.keys(ALLOWED).filter((k) => !keys.has(k));
    expect(stale).toEqual([]);
    expect(Object.keys(ALLOWED).length).toBeLessThanOrEqual(20);
    for (const [k, why] of Object.entries(ALLOWED)) expect(why.length, k).toBeGreaterThan(20);
  });

  it('AC-EZD-2172-2: none of the audit N8 controls is on the allow list', () => {
    const n8 = [
      'components/catalog-drawer/FieldRows.tsx',
      'components/shell/ClientCommentsList.tsx',
      'lazy/notification-panel/NotificationPanelView.tsx <button> styles.link',
      'editor/check/CheckResultsPanel.tsx',
      'editor/conflicts/ConflictPanel.tsx',
      'lazy/my-profile/',
      'editor/versions/VersionsPanel.tsx',
      'editor/layers/RoomFields.tsx',
      'editor/ceiling/RoomCeiling.tsx',
      'lazy/fixtures-panel/FixturesPanel.tsx',
      'components/settings/libraries/TaskTemplates.tsx',
      'lazy/sheets-screen/IssueButton.tsx',
      'editor/details/DetailStatusBar.tsx',
    ];
    for (const k of Object.keys(ALLOWED))
      for (const p of n8) expect(k.startsWith(p), k).toBe(false);
  });
});
