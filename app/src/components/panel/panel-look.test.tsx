// EZD-1922 (Q-0796 to Q-0799; AC-EZD-1922-1, AC-EZD-1922-2, AC-EZD-1922-3): the editor panels take one look.
// Expected values come from the boards, never from running the code: the length box is S03d `.fl input` (font 400
// 14px DM Mono, padding 9px 10px, radius 8px), the panel button is the S03 board's `.bs` (min-height 36px, padding
// 7px 12px, font 500 13px, radius 8px), the tab is the S03d left panel `.seg` / `.segon` (padding 7px, radius 7px,
// font 500 13px, on: tint and weight 600), the segment is the S03d inspector `.sg` / `.sg .seg` / `.sgon` (padding 3px
// and gap 3px; padding 7px 4px; on: white with a shadow). The file lists name the panels by file.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { LengthInput } from './LengthInput';
import kit from './panel.module.css';
import { EmptyState, PanelButton } from './PanelParts';
import { SEGMENT_LOOK, Tab, Tabs } from './Tabs';

const html = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {el}
    </MessagesProvider>,
  ).replace(/^<div lang="en" style="display:contents">([\s\S]*)<\/div>$/, '$1');

const SRC = resolve(__dirname, '../..');
const read = (f: string) => readFileSync(resolve(SRC, f), 'utf8');

/** The declarations of one rule `selector { ... }` at the top level of a CSS file. */
function rule(css: string, selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  return css.slice(at, css.indexOf('}', at));
}

const KIT_CSS = read('components/panel/panel.module.css');

describe('EZD-1922 the kit draws the board looks', () => {
  it('Q-0796: the length box is the S03d wall inspector box', () => {
    const r = rule(KIT_CSS, '.length');
    expect(r).toContain('font: 400 var(--ez-text-14) var(--ez-font-mono)');
    expect(r).toContain('padding: 9px 10px');
    expect(r).toContain('border: 1px solid var(--ez-border)');
    expect(r).toContain('border-radius: var(--ez-radius-8)');
  });

  it('Q-0798: the panel button is the S03 board size', () => {
    const r = rule(KIT_CSS, '.button');
    expect(r).toContain('min-height: 36px');
    expect(r).toContain('padding: 7px 12px');
    expect(r).toContain('font: 500 var(--ez-text-13) var(--ez-font-sans)');
    expect(r).toContain('border-radius: var(--ez-radius-8)');
  });

  it('Q-0797: a list empty line is small and left, a whole empty panel large and centred', () => {
    const list = rule(KIT_CSS, '.emptyList');
    expect(list).toContain('var(--ez-text-13)');
    expect(list).toContain('text-align: left');
    const panel = rule(KIT_CSS, '.emptyPanel');
    expect(panel).toContain('500 var(--ez-text-14)');
    expect(panel).toContain('text-align: center');
    expect(panel).toContain('justify-content: center');
  });

  it('Q-0799: one tab look and one segment look', () => {
    const tab = rule(KIT_CSS, '.tab');
    expect(tab).toContain('padding: 7px;');
    expect(tab).toContain('border-radius: var(--ez-radius-7)');
    expect(tab).toContain('font: 500 var(--ez-text-13) var(--ez-font-sans)');
    expect(KIT_CSS).toMatch(
      /\.tab\[aria-selected='true'\],\n\.tab\[aria-pressed='true'\] \{[^}]*--ez-cobalt-tint[^}]*font-weight: 600/,
    );
    const strip = rule(KIT_CSS, '.segments');
    expect(strip).toContain('gap: 3px');
    expect(strip).toContain('padding: 3px');
    const seg = rule(KIT_CSS, '.segment');
    expect(seg).toContain('padding: 7px 4px');
    expect(KIT_CSS).toMatch(/\.segment\[aria-pressed='true'\] \{[^}]*--ez-shadow-segment/);
  });
});

describe('EZD-1922 the kit keeps 44 px on touch (11 Non-functional requirements)', () => {
  it.each(['.length', '.button', '.tab', '.segment'])(
    '%s is at least 44 px on a touch device',
    (sel) => {
      const coarse = [...KIT_CSS.matchAll(/@media \(any-pointer: coarse\) \{([\s\S]*?)\n\}/g)].map(
        (m) => m[1],
      );
      expect(
        coarse.some((block) =>
          new RegExp(
            `(^|\\n)\\s*${sel.replace('.', '\\.')}[,\\s][^}]*min-height: var\\(--ez-touch-target\\)`,
          ).test(block),
        ),
      ).toBe(true);
    },
  );
});

describe('EZD-1922 the kit components draw the look', () => {
  it('LengthInput draws the kit box before the caller placement in every form', () => {
    expect(html(<LengthInput className="w" value="1" onText={() => null} />)).toContain(
      `class="${kit.length} w"`,
    );
    expect(html(<LengthInput draft="1" onDraft={() => {}} />)).toContain(`class="${kit.length}"`);
    expect(html(<LengthInput className="w" defaultValue="1" onBlur={() => {}} />)).toContain(
      `class="${kit.length} w"`,
    );
  });

  it('LengthInput look="board" keeps the board-drawn class alone (S04b overhang boxes)', () => {
    const s = html(<LengthInput look="board" className="oh" value="1" onText={() => null} />);
    expect(s).toContain('class="oh"');
    expect(s).not.toContain(kit.length);
  });

  it('EmptyState size="list" and size="panel" draw the two empty looks', () => {
    expect(html(<EmptyState size="list">None</EmptyState>)).toBe(
      `<p class="${kit.emptyList}">None</p>`,
    );
    expect(html(<EmptyState size="panel">None</EmptyState>)).toBe(
      `<p class="${kit.emptyPanel}">None</p>`,
    );
  });

  it('PanelButton size="panel" draws the S03 size before the caller colours', () => {
    expect(
      html(
        <PanelButton size="panel" className="primary">
          Save
        </PanelButton>,
      ),
    ).toBe(`<button type="button" class="${kit.button} primary">Save</button>`);
  });

  it('Tabs look="tabs" and look="segments" draw the strip and every tab', () => {
    expect(
      html(
        <Tabs look="tabs" label="T">
          <Tab selected>A</Tab>
        </Tabs>,
      ),
    ).toBe(
      `<div role="tablist" aria-label="T" class="${kit.tabs}">` +
        `<button type="button" role="tab" aria-selected="true" class="${kit.tab}">A</button></div>`,
    );
    expect(
      html(
        <Tabs kind="radio" look="segments" label="S">
          <Tab selected={false}>B</Tab>
        </Tabs>,
      ),
    ).toBe(
      `<div role="radiogroup" aria-label="S" class="${kit.segments}">` +
        `<button type="button" role="radio" aria-checked="false" class="${kit.segment}">B</button></div>`,
    );
    expect(SEGMENT_LOOK).toEqual({ strip: kit.segments, button: kit.segment });
  });
});

// AC-EZD-1922-1: every editor length or size box draws through LengthInput. A raw <input> left in these files is a
// checkbox, a file picker, or one of the named boxes that is not a length.
const LENGTH_FILES = [
  'editor/inspector/kinds/SharedFields.tsx',
  'editor/inspector/kinds/ActGridPanel.tsx',
  'editor/inspector/kinds/BeamPanel.tsx',
  'editor/inspector/kinds/DevicePanel.tsx',
  'editor/inspector/kinds/wall-fixture.tsx',
  'editor/inspector/FramingKnown.tsx',
  'editor/typed-entry/TypedEntryLayer.tsx',
  'editor/tools/BeamSpacingPill.tsx',
  'editor/ceiling/RoomCeiling.tsx',
  'editor/ceiling/ShapeChooser.tsx',
  'editor/ceiling/AutoLayout.tsx',
  'editor/electrical/SelectedCircuit.tsx',
  'lazy/cabinet-run/BoxInspector.tsx',
  'lazy/cabinet-run/CabinetRunView.tsx',
  'lazy/countertops/CountertopsPanel.tsx',
  'lazy/countertops/CountertopPieceInspector.tsx',
  'lazy/countertops/CountertopsView.tsx',
  'lazy/fixtures-panel/FixturesPanel.tsx',
  'editor/layers/RoomFields.tsx',
];
const NOT_LENGTH = [
  'type="checkbox"',
  'type="file"',
  'data-testid="utility-amps"', // amps, not a length
  'type="file"', // the room photo picker
  '<input className={styles.input} {...attrs} />', // the room name and floor finish text (RoomText without length)
  'data-testid="countertop-overhang-input"', // the overhang label drawn on the plan at plan scale
];

describe('AC-EZD-1922-1 every editor length box is a LengthInput', () => {
  it('the Rooms tab floor tile, joint, start offsets and floor level boxes are length boxes; name and finish are not', () => {
    const s = read('editor/layers/RoomFields.tsx');
    for (const id of ['testId={testId}', 'testId="room-floor-level"'])
      expect(s).toMatch(
        new RegExp(`<RoomText\\s+length\\s+invalid=\\{\\w+\\}\\s+${id.replace(/[{}]/g, '\\$&')}`),
      );
    for (const id of ['room-name', 'room-floor-finish'])
      expect(s).toMatch(new RegExp(`<RoomText\\s+testId="${id}"`));
  });

  it.each(LENGTH_FILES)('%s', (f) => {
    const s = read(f);
    expect(s).toContain('<LengthInput');
    const raw = s.match(/<input\b[\s\S]*?\/>/g) ?? [];
    for (const tag of raw)
      expect(
        NOT_LENGTH.some((ok) => tag.includes(ok)),
        tag,
      ).toBe(true);
  });

  it('the beam spacing box is no longer a rounded pill (Q-0796 names it)', () => {
    const r = rule(read('editor/tools/BeamSpacingPill.module.css'), '.input');
    expect(r).not.toContain('--ez-radius-999');
    expect(r).not.toContain('height: 26px');
  });

  it('a board-drawn box keeps its board look (AC-EZD-1922-3: S04b overhang boxes)', () => {
    expect(read('lazy/countertops/CountertopPieceInspector.tsx')).toContain('look="board"');
  });
});

// AC-EZD-1922-1 (Q-0798): every editor panel button (a bordered text action button in a panel) draws through
// PanelButton at the S03 size. The tablet bar (SelectionLayer) keeps its own 56 px buttons.
const BUTTON_FILES: [string, RegExp][] = [
  ['editor/edit/InspectorMore.tsx', /styles\.button/],
  ['editor/conflicts/ConflictPanel.tsx', /\{button\}/],
  ['editor/check/CheckResultsPanel.tsx', /\{button\}|\$\{button\} \$\{styles\.primary\}/],
  ['editor/ceiling/RoomCeiling.tsx', /styles\.button/],
  ['editor/ceiling/AutoLayout.tsx', /lightingButton|styles\.primary|styles\.secondary/],
  ['editor/inspector/FramingKnown.tsx', /lightingButton/],
  ['editor/inspector/kinds/SwitchZonePanel.tsx', /lightingButton/],
  ['editor/inspector/kinds/ActGridPanel.tsx', /own\.button/],
  ['editor/inspector/PinPanel.tsx', /own\.button/],
  ['editor/layers/RoomFields.tsx', /photoStyles\.button/],
  ['editor/versions/VersionsPanel.tsx', /styles\.btn\b/],
  ['editor/electrical/ElectricalPanel.tsx', /styles\.newCircuit/],
  ['lazy/edit-menu/EditMenu.tsx', /styles\.button|styles\.primary/],
];

describe('AC-EZD-1922-1 every editor panel button is a PanelButton at the S03 size', () => {
  it.each(BUTTON_FILES)('%s', (f, cls) => {
    const s = read(f);
    const panel = s.match(/<PanelButton\b[^>]*?>/g) ?? [];
    expect(panel.length).toBeGreaterThan(0);
    for (const tag of panel) expect(tag).toContain('size="panel"');
    const raw = s.match(/<button\b[\s\S]*?>/g) ?? [];
    for (const tag of raw) {
      const m = /className=\{([^}]*\}?[^}]*)\}/.exec(tag)?.[1] ?? '';
      // A close (icon) button keeps the panel class for its colours only.
      if (m.includes('styles.close')) continue;
      expect(cls.test(m), tag).toBe(false);
    }
  });

  it('the tablet bar keeps its own button size (Q-0798)', () => {
    expect(rule(read('editor/selection/SelectionLayer.module.css'), '.button')).toContain(
      'height: 56px',
    );
  });

  it('a panel button class keeps no size of its own, so the kit size holds in any load order', () => {
    for (const [f, sel] of [
      ['editor/edit/InspectorMore.module.css', '.button'],
      ['editor/conflicts/ConflictPanel.module.css', '.button'],
      ['editor/ceiling/RoomCeiling.module.css', '.button'],
      ['editor/inspector/PinPanel.module.css', '.button'],
      ['editor/check/CheckResultsPanel.module.css', '.button'],
      ['editor/versions/VersionsPanel.module.css', '.btn'],
      ['editor/ceiling/CeilingParts.module.css', '.lightingButton'],
      ['editor/electrical/ElectricalPanel.module.css', '.newCircuit'],
    ]) {
      const r = rule(read(f), sel);
      expect(r, f).not.toMatch(/\n\s*(padding|font|font-size|border-radius|height|min-height):/);
    }
  });
});

// AC-EZD-1922-2 (Q-0797): empty lines in lists are small and left; a whole empty panel is large and centred.
const EMPTY: [string, string, 'list' | 'panel'][] = [
  ['editor/electrical/ElectricalPanel.tsx', 'electrical-empty', 'list'],
  ['editor/electrical/ElectricalPanel.tsx', 'electrical-no-panel', 'list'],
  ['lazy/cabinet-run/CabinetLibrary.tsx', 'cabinet-library-saved-empty', 'list'],
  ['lazy/cabinet-run/CabinetLibrary.tsx', 'cabinet-library-no-match', 'list'],
  ['lazy/cabinet-run/CabinetLibrary.tsx', 'cabinet-library-no-runs', 'list'],
  ['lazy/cabinet-run/CabinetSchedule.tsx', 'cabinet-schedule-empty', 'list'],
  ['lazy/countertops/TopSchedule.tsx', 'top-schedule-empty', 'list'],
  ['lazy/fixtures-panel/FixturesPanel.tsx', 'saved-groups-empty', 'list'],
  ['editor/electrical/ElectricalPanel.tsx', 'electrical-no-devices', 'list'],
  ['editor/electrical/LoadCalcInspector.tsx', 'load-calc-no-panel', 'list'],
  ['editor/layers/sections/parts/RoomList.tsx', 'room-list-empty', 'list'],
  ['editor/conflicts/ConflictPanel.tsx', 'conflict-empty', 'panel'],
  ['lazy/cabinet-run/BoxInspector.tsx', 'box-inspector-empty', 'panel'],
];

describe('AC-EZD-1922-2 empty messages', () => {
  it.each(EMPTY)('%s %s is an EmptyState of size %s', (f, id, size) => {
    const s = read(f);
    const at = s.indexOf(`data-testid="${id}"`);
    expect(at).toBeGreaterThan(0);
    const open = s.slice(s.lastIndexOf('<', at), at);
    expect(open).toMatch(new RegExp(`^<EmptyState size="${size}"`));
  });

  it('the countertop piece lists and the check groups say so small and left', () => {
    expect(
      read('lazy/countertops/CountertopsPanel.tsx').match(/<EmptyState size="list"/g),
    ).toHaveLength(2);
    expect(read('editor/check/CheckResultsPanel.tsx')).toContain('<EmptyState size="list"');
  });
});

// AC-EZD-1922-2 (Q-0799): one tab look for the tab strips and one segment look for the Floor / Ceiling / Both style
// switches.
describe('AC-EZD-1922-2 tabs and segments', () => {
  it.each([
    'editor/layers/LeftPanel.tsx',
    'editor/electrical/ElectricalPanel.tsx',
    'lazy/cabinet-run/CabinetLibrary.tsx',
    'lazy/countertops/CountertopsPanel.tsx',
  ])('%s draws its tab strip with the tabs look', (f) => {
    const s = read(f);
    expect(s).toMatch(/<Tabs look="tabs"/);
    expect(s).not.toMatch(/styles\.segOn|styles\.seg\b/);
  });

  it('the impact switch draws the segments look', () => {
    expect(read('editor/inspector/kinds/SharedFields.tsx')).toContain('look="segments"');
  });

  it.each([
    'editor/layers/sections/parts/SurfaceSegment.tsx',
    'editor/ceiling/RoomCeiling.tsx',
    'editor/ceiling/AutoLayout.tsx',
  ])('%s draws its switch with the segment look', (f) => {
    const s = read(f);
    expect(s).toContain('SEGMENT_LOOK.strip');
    expect(s).toContain('SEGMENT_LOOK.button');
  });
});
