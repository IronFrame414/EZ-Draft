// EZD-2132 (AC-EZD-2132-2, AC-EZD-2132-3; a11y audit 2026-12-11 A15; 11 Non-functional requirements "iPad touch
// targets at least 44 px"): the Field tasks, Field measurements, Field conflicts, Electrical, Detail editor, Sheets,
// Cleanup and user dialog controls named by the audit get their 44 px size (var(--ez-touch-target)) only inside
// `@media (any-pointer: coarse)`, written after the desktop rule, and the desktop rules keep the sizes the audit read.
// The Field tasks, Cleanup and Detail editor tick boxes carry the shared touch class (styles/touch.module.css
// .hitArea), which has no rule outside the coarse block. The Detail editor NTS switch draws its knob with ::after, so
// its tap area is its ::before, with the shared class's recipe, inside the coarse block only. The parser is a copy
// of ezd-2003-touch-css.test.ts.
// AC-EZD-2132-4 (the gate passes): the gate's test step runs this file; its e2e step runs
// e2e/ezd-2132-ipad-touch-targets.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');

type Rule = { media: string | null; sels: string[]; decls: string[]; at: number };

function cssRules(text: string): Rule[] {
  const s = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/"/g, "'");
  const out: Rule[] = [];
  const stack: { prelude: string; isMedia: boolean }[] = [];
  let buf = '';
  for (const ch of s) {
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      stack.push({ prelude, isMedia: prelude.startsWith('@media') });
      continue;
    }
    if (ch === '}') {
      const top = stack.pop();
      if (top && !top.isMedia) {
        out.push({
          media: stack.find((x) => x.isMedia)?.prelude ?? null,
          sels: top.prelude.split(',').map((x) => x.trim()),
          decls: buf
            .split(';')
            .map((d) => d.trim())
            .filter((d) => d.length > 0),
          at: out.length,
        });
      }
      buf = '';
      continue;
    }
    buf += ch;
  }
  return out;
}

const COARSE = '@media (any-pointer: coarse)';
const T = 'var(--ez-touch-target)';
const H = [`min-height: ${T}`];
const WH = [`min-width: ${T}`, `min-height: ${T}`];
const BOX = ['box-sizing: border-box', ...H];
// A native select is sized by height on touch, not min-height (pattern RenderModelsForm, SendDialog).
const SELECT = ['box-sizing: border-box', `height: ${T}`];

const TASKS = 'editor/field-tasks/FieldTasks.module.css';
const MEAS = 'editor/field-measurements/FieldMeasurements.module.css';
const CONF = 'editor/field-conflicts/FieldConflicts.module.css';
const PANEL = 'editor/electrical/ElectricalPanel.module.css';
const LOAD = 'editor/electrical/LoadCalcInspector.module.css';
const MENU = 'editor/electrical/DeviceMenu.module.css';
const DETAIL = 'editor/details/DetailEditor.module.css';
const SHEETS = 'lazy/sheets-screen/SheetsScreen.module.css';
const CLEANUP = 'editor/versions/CleanupSheet.module.css';
const ROLES = 'components/settings/users/Roles.module.css';
const ACCESS = 'components/settings/users/ProjectAccess.module.css';

// [file, desktop selector, coarse selector, coarse declarations]
const CASES: Array<[string, string, string, string[]]> = [
  [TASKS, '.draftButton', '.draftButton', H],
  [TASKS, '.roomRow', '.roomRow', H],
  [TASKS, '.phaseRow', '.phaseRow', H],
  [TASKS, '.button', '.button', WH],
  [TASKS, '.buttonBlue', '.buttonBlue', WH],
  [TASKS, '.chip', '.chip', WH],
  [TASKS, '.issueButton', '.issueButton', WH],
  [TASKS, '.link', '.link', WH],
  [TASKS, '.footer .link', '.footer .link', WH],
  [TASKS, '.textButton', '.textButton', WH],
  [TASKS, '.newInput', '.newInput', BOX],
  [MEAS, '.iconButton', '.iconButton', WH],
  [MEAS, '.filter', '.filter', WH],
  [MEAS, '.link', '.link', WH],
  [MEAS, '.primary', '.primary', H],
  [MEAS, '.secondary', '.secondary', H],
  [MEAS, '.footnote', '.footnote a', WH],
  [CONF, '.iconButton', '.iconButton', WH],
  [CONF, '.button', '.button', WH],
  [CONF, '.link', '.link', WH],
  [PANEL, '.select', '.select', SELECT],
  [PANEL, '.rename', '.rename', BOX],
  [PANEL, '.runInput', '.runInput', BOX],
  [LOAD, '.input', '.input', BOX],
  [LOAD, '.select', '.select', SELECT],
  [MENU, '.item', '.item', H],
  [DETAIL, '.input', '.input', BOX],
  [DETAIL, '.rowInput', '.rowInput', BOX],
  [DETAIL, '.layerName', 'input.layerName', BOX],
  [DETAIL, '.select', '.select', SELECT],
  [DETAIL, '.partPick', '.partPick', H],
  [DETAIL, '.swatch', '.swatch', H],
  [DETAIL, '.addLink', '.addLink', WH],
  [DETAIL, '.segBtn', '.segBtn', [`min-width: ${T}`]],
  [DETAIL, '.shapeMenuItem', '.shapeMenuItem', H],
  [SHEETS, '.menuItem', '.menuItem', H],
  [SHEETS, '.revisionNote', '.revisionNote', BOX],
  [SHEETS, '.cloudsButton', '.cloudsButton', WH],
  [SHEETS, '.cloudsRemove', '.cloudsRemove', WH],
  [CLEANUP, '.link', '.link', [`min-width: ${T}`]],
  [ROLES, '.input', '.input', H],
  [ROLES, '.dialogField', '.dialogField select', [`height: ${T}`]],
  [ACCESS, '.search', '.search', [`height: ${T}`]],
  [ACCESS, '.row', '.row', BOX],
];

// What an (any-pointer: coarse) block of these files may set: sizes, how a 44 px button holds its text, the switch's
// tap area, the task board's place under the open left panel, and (rules older than this ticket) text size, spacing
// and wrapping.
const ALLOWED =
  /^(min-width|min-height|width|height|box-sizing|display|align-items|justify-content|content|position|top|bottom|left|right|z-index|font-size|white-space|padding-left|padding-right|padding|gap|flex-wrap|flex|margin|max-width|grid-template-columns|overflow|text-overflow): /;

const desk = (rules: Rule[], sel: string) =>
  rules.filter((r) => r.media === null && r.sels.includes(sel)).flatMap((r) => r.decls);

describe('EZD-2132 office panels touch targets CSS', () => {
  it.each(CASES)('%s %s is 44 px only on a coarse pointer (%s)', (file, baseSel, sel, coarse) => {
    const rules = cssRules(read(file));
    const base = rules.filter((r) => r.media === null && r.sels.includes(baseSel));
    expect(base.length, `${baseSel} desktop rule`).toBeGreaterThan(0);
    const desktop = rules.filter((r) => r.media === null && r.sels.includes(sel));
    for (const d of coarse) expect(desktop.flatMap((r) => r.decls)).not.toContain(d);
    const touch = rules.filter((r) => r.media === COARSE && r.sels.includes(sel));
    expect(touch.length, `${sel} coarse rule`).toBeGreaterThan(0);
    const decls = touch.flatMap((r) => r.decls);
    for (const d of coarse) expect(decls).toContain(d);
    const lastBase = Math.max(-1, ...base.map((r) => r.at));
    expect(Math.min(...touch.map((r) => r.at))).toBeGreaterThan(lastBase);
  });

  it.each([TASKS, MEAS, CONF, PANEL, LOAD, MENU, SHEETS, ROLES, ACCESS])(
    '%s: the touch token is used only inside a coarse block',
    (file) => {
      const text = read(file);
      // SheetsScreen.module.css had a 44px size before this ticket (not a rule of this ticket).
      if (file !== SHEETS) expect(text).not.toContain('44px');
      for (const r of cssRules(text)) {
        if (r.decls.some((d) => d.includes(T))) expect(r.media, r.sels.join(', ')).toBe(COARSE);
        if (r.media === COARSE) for (const d of r.decls) expect(d).toMatch(ALLOWED);
      }
    },
  );

  it('the Detail editor and Cleanup rules of this ticket sit in a coarse block', () => {
    // DetailEditor.module.css has older (pointer: coarse) blocks and CleanupSheet.module.css already gives its close
    // button, links and name box 44 px for everyone; only this ticket's rules are held here.
    for (const [file, sels] of [
      [
        DETAIL,
        ['.input', '.rowInput', 'input.layerName', '.select', '.partPick', '.swatch', '.addLink'],
      ],
      [DETAIL, ['.shapeMenuItem', 'button.switch::before']],
      [CLEANUP, ['.link']],
    ] as const) {
      const rules = cssRules(read(file));
      for (const sel of sels) {
        const withToken = rules.filter(
          (r) => r.sels.includes(sel) && r.decls.some((d) => d.includes(T)) && r.media !== null,
        );
        expect(withToken.length, `${file} ${sel}`).toBeGreaterThan(0);
        for (const r of withToken) expect(r.media).toBe(COARSE);
      }
    }
    // Cleanup: the 44 px height All and None had before this ticket is as it was; only the width is new, on touch.
    const cleanup = cssRules(read(CLEANUP));
    expect(desk(cleanup, '.link')).toContain(`min-height: ${T}`);
    expect(desk(cleanup, '.link')).not.toContain(`min-width: ${T}`);
  });

  it('the desktop sizes named by the audit are as they were', () => {
    const tasks = cssRules(read(TASKS));
    // Audit A15: Field tasks room and phase rows 32 px, tick boxes 16 px.
    expect(desk(tasks, '.roomRow')).toContain('min-height: 32px');
    expect(desk(tasks, '.phaseRow')).toContain('min-height: 32px');
    expect(desk(tasks, '.check')).toEqual(['width: 16px', 'height: 16px']);
    expect(desk(tasks, '.chip')).toContain('padding: 4px 10px');
    expect(desk(tasks, '.button')).toContain('padding: 7px 12px');
    expect(desk(tasks, '.issueButton')).toContain('padding: 9px 16px');
    expect(desk(tasks, '.stage')).toContain('z-index: 5');
    // Field measurements and conflicts icon buttons 32 x 32, the two main buttons 40 px, conflict buttons 32 px.
    for (const file of [MEAS, CONF]) {
      const rules = cssRules(read(file));
      expect(desk(rules, '.iconButton')).toContain('min-width: 32px');
      expect(desk(rules, '.iconButton')).toContain('min-height: 32px');
    }
    const meas = cssRules(read(MEAS));
    expect(desk(meas, '.filter')).toContain('padding: 4px 8px');
    expect(desk(meas, '.primary')).toContain('min-height: 40px');
    expect(desk(cssRules(read(CONF)), '.button')).toContain('min-height: 32px');
    // Electrical selects and load boxes, device menu rows.
    expect(desk(cssRules(read(PANEL)), '.select')).toContain('padding: 4px 6px');
    expect(desk(cssRules(read(LOAD)), '.input')).toContain('padding: 4px 6px');
    expect(desk(cssRules(read(MENU)), '.item')).toContain('padding: 6px 10px');
    // Detail editor: inspector boxes, row boxes, layer names, the switch 32 x 18, shape menu rows, swatches 40 x 30.
    const detail = cssRules(read(DETAIL));
    expect(desk(detail, '.input')).toContain('padding: 9px 12px');
    expect(desk(detail, '.rowInput')).toContain('padding: 5px 8px');
    expect(desk(detail, '.layerName')).toContain('padding: 4px 6px');
    expect(desk(detail, '.switch')).toContain('width: 32px');
    expect(desk(detail, '.switch')).toContain('height: 18px');
    expect(desk(detail, '.shapeMenuItem')).toContain('padding: 7px 10px');
    expect(desk(detail, '.swatchTile')).toContain('width: 40px');
    expect(desk(detail, '.swatchTile')).toContain('height: 30px');
    // Sheets: set menu rows 36 px, revision note 32 px, Clouds 32 px.
    const sheets = cssRules(read(SHEETS));
    expect(desk(sheets, '.menuItem')).toContain('min-height: 36px');
    expect(desk(sheets, '.revisionNote')).toContain('min-height: 32px');
    expect(desk(sheets, '.cloudsButton')).toContain('min-height: 32px');
    // Cleanup tick box 20 px; the dialog boxes and the project search box.
    expect(desk(cssRules(read(CLEANUP)), '.box')).toContain('width: 20px');
    expect(desk(cssRules(read(CLEANUP)), '.box')).toContain('height: 20px');
    expect(desk(cssRules(read(ROLES)), '.input')).toContain('padding: 9px 10px');
    expect(desk(cssRules(read(ACCESS)), '.search')).toContain('height: 38px');
  });

  it('AC-EZD-2132-2 the tick boxes carry the shared hit-area class and the switch has its own, on touch only', () => {
    const tasks = read('editor/field-tasks/FieldTasks.tsx');
    expect(tasks).toContain("import touch from '../../styles/touch.module.css';");
    expect(tasks).toContain('className={`${styles.check} ${touch.hitArea}`}');
    const cleanup = read('editor/versions/CleanupSheet.tsx');
    expect(cleanup).toContain("import touch from '../../styles/touch.module.css';");
    expect(cleanup).toContain('className={`${styles.box} ${touch.hitArea}`}');
    // Detail editor left panel: the part's "ex." box, each layer's show box and active mark, the underlay's show box.
    const left = read('editor/details/left-tabs.tsx');
    expect(left).toContain("import touch from '../../styles/touch.module.css';");
    expect(left.match(/type="(checkbox|radio)"\n\s+className=\{touch\.hitArea\}/g)).toHaveLength(4);
    expect(left.match(/type="(checkbox|radio)"/g)).toHaveLength(4);
    // Outside the coarse block the shared file has no rule at all, so a mouse sees no change.
    const shared = cssRules(read('styles/touch.module.css'));
    expect(shared.filter((r) => r.media !== COARSE)).toEqual([]);
    // The NTS switch: its ::after is the knob (unchanged), so the tap area is its ::before, with the shared recipe.
    const detail = cssRules(read(DETAIL));
    const area = detail.filter((r) => r.sels.includes('button.switch::before'));
    expect(area).toHaveLength(1);
    expect(area[0]!.media).toBe(COARSE);
    const edge = `min(0px, calc(50% - ${T} / 2))`;
    expect(area[0]!.decls).toEqual([
      "content: ''",
      'position: absolute',
      `top: ${edge}`,
      `bottom: ${edge}`,
      `left: ${edge}`,
      `right: ${edge}`,
    ]);
    const sharedArea = shared.find((r) => r.sels.includes('.hitArea::after'))!;
    expect(area[0]!.decls).toEqual(sharedArea.decls);
    expect(desk(detail, '.switch')).toContain('position: relative');
    expect(desk(detail, '.switch::after')).toContain('width: 14px');
  });

  it('the Issue field pack tick box has the shared hit area, and the open left panel is over the board and the tool strip', () => {
    const box = read('components/shell/ResponsibilityBox.tsx');
    expect(box).toContain("import touch from '../../styles/touch.module.css';");
    expect(box).toContain('className={`${styles.check} ${touch.hitArea}`}');
    // The open left panel is z-index 2 on touch (EditorFrame.module.css); the board and the device tool strip go
    // under it there only, and keep their desktop layer.
    const frame = cssRules(read('components/shell/EditorFrame.module.css'));
    const open = frame.filter((r) => r.sels.some((x) => x === '.leftPanel[data-open]'));
    expect(open.some((r) => r.decls.includes('z-index: 2'))).toBe(true);
    const tasks = cssRules(read(TASKS));
    expect(tasks.filter((r) => r.media === COARSE && r.sels.includes('.stage'))[0]!.decls).toEqual([
      'z-index: 1',
    ]);
    expect(desk(tasks, '.stage')).toContain('z-index: 5');
    const bar = cssRules(read('editor/electrical/DeviceToolbar.module.css'));
    expect(bar.filter((r) => r.media === COARSE && r.sels.includes('.bar'))[0]!.decls).toContain(
      'z-index: 1',
    );
    expect(desk(bar, '.bar')).toContain('z-index: 2');
  });
});
