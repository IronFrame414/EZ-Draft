// EZD-1920 panel kit (AC-EZD-1920-1 "One LengthInput (parse, error line, commit on Enter and blur, Escape reverts)
// replaces the 7 length inputs; one Tabs replaces the 9 tab strips; each keeps its current class"; AC-EZD-1920-2
// "Unifying the looks waits for Josh's answers to D1-D4"). Expected values come from the AC text and the editor plan
// 2026-11-23 R6 and C4 lists (the 7 boxes and the 9 strips by file), never from running the code. Markup through
// renderToStaticMarkup in the real office catalog, English. No browser: the typing rules are the pure lengthCommit.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor, type MessageKey } from '../../server/messages/catalog';
import { LengthInput, lengthCommit } from './LengthInput';
import { EmptyState, PanelButton, Section } from './PanelParts';
import { Tab, Tabs } from './Tabs';
import kit from './panel.module.css';

const html = (el: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {el}
    </MessagesProvider>,
  ).replace(/^<div lang="en" style="display:contents">([\s\S]*)<\/div>$/, '$1');

const REFUSED: MessageKey = 'office.cabinets.entry_refused';

describe('EZD-1920 panel kit', () => {
  describe('lengthCommit: Enter and blur commit the typing', () => {
    const base = { value: `3'-0"`, skipUnchanged: 'always', afterTaken: 'value' } as const;

    it('a taken entry is sent once and the box shows the value again', () => {
      const onText = vi.fn(() => null);
      const r = lengthCommit({ ...base, draft: `4'`, on: 'enter', onText });
      expect(onText).toHaveBeenCalledWith(`4'`);
      expect(r).toEqual({ draft: `3'-0"`, error: null });
    });

    it('blur commits the same way as Enter', () => {
      const onText = vi.fn(() => null);
      lengthCommit({ ...base, draft: `4'`, on: 'blur', onText });
      expect(onText).toHaveBeenCalledWith(`4'`);
    });

    it('a refusal with a message keeps the typing and shows the message line', () => {
      const r = lengthCommit({ ...base, draft: 'abc', on: 'enter', onText: () => REFUSED });
      expect(r).toEqual({ draft: 'abc', error: REFUSED });
    });

    it('a quiet refusal puts the value back with no line', () => {
      const r = lengthCommit({ ...base, draft: '-2', on: 'blur', onText: () => 'revert' });
      expect(r).toEqual({ draft: `3'-0"`, error: null });
    });

    it('typing equal to the value is not sent and clears the line', () => {
      const onText = vi.fn(() => null);
      const r = lengthCommit({ ...base, draft: `3'-0"`, on: 'enter', onText });
      expect(onText).not.toHaveBeenCalled();
      expect(r).toEqual({ draft: `3'-0"`, error: null });
    });

    it('skipUnchanged blur still sends an unchanged Enter (the backsplash sets every splash edge)', () => {
      const onText = vi.fn(() => null);
      lengthCommit({ ...base, skipUnchanged: 'blur', draft: `3'-0"`, on: 'blur', onText });
      expect(onText).not.toHaveBeenCalled();
      lengthCommit({ ...base, skipUnchanged: 'blur', draft: `3'-0"`, on: 'enter', onText });
      expect(onText).toHaveBeenCalledTimes(1);
    });

    it('skipUnchanged never sends an unchanged entry too', () => {
      const onText = vi.fn(() => null);
      lengthCommit({ ...base, skipUnchanged: 'never', draft: `3'-0"`, on: 'blur', onText });
      expect(onText).toHaveBeenCalledTimes(1);
    });

    it('afterTaken keep leaves the typing until the value changes', () => {
      const r = lengthCommit({
        ...base,
        afterTaken: 'keep',
        draft: `4'`,
        on: 'enter',
        onText: () => null,
      });
      expect(r).toEqual({ draft: `4'`, error: null });
    });
  });

  describe('LengthInput markup keeps the caller look', () => {
    it('draws the caller class, test id and attributes, the value, and no line before a refusal', () => {
      const s = html(
        <LengthInput
          className="callerInput"
          data-testid="box"
          inputMode="decimal"
          maxLength={32}
          value={`36"`}
          onText={() => null}
          errorTestId="box-error"
        />,
      );
      expect(s.startsWith('<input ')).toBe(true);
      for (const a of [
        // EZD-1922 (Q-0796): the kit look comes first, the caller class places the box.
        `class="${kit.length} callerInput"`,
        'data-testid="box"',
        'inputMode="decimal"',
        'maxLength="32"',
        'value="36&quot;"',
        'aria-invalid="false"',
      ])
        expect(s).toContain(a);
      expect(s).not.toContain('role="alert"');
    });

    it('writes aria-invalid only while invalid when asked (the cabinet size box)', () => {
      const s = html(
        <LengthInput value="1" onText={() => null} invalidAttr="when-invalid" data-testid="b" />,
      );
      expect(s).not.toContain('aria-invalid');
    });

    it('the controlled form draws the owner typing and leaves the keys to the owner', () => {
      const s = html(
        <LengthInput
          className="boxInput"
          aria-invalid
          draft="12"
          onDraft={() => {}}
          data-testid="typed"
        />,
      );
      expect(s.startsWith('<input ')).toBe(true);
      for (const a of [
        `class="${kit.length} boxInput"`,
        'aria-invalid="true"',
        'data-testid="typed"',
        'value="12"',
      ])
        expect(s).toContain(a);
    });
  });

  describe('Tabs and Tab', () => {
    it('a tab strip is a tablist of tab buttons with aria-selected and the caller classes', () => {
      const s = html(
        <Tabs className="tabs" label="Panel tabs">
          <Tab selected className="seg segOn" data-testid="t-a">
            A
          </Tab>
          <Tab selected={false} className="seg" data-testid="t-b">
            B
          </Tab>
        </Tabs>,
      );
      expect(s).toBe(
        '<div role="tablist" aria-label="Panel tabs" class="tabs">' +
          '<button type="button" role="tab" aria-selected="true" class="seg segOn" data-testid="t-a">A</button>' +
          '<button type="button" role="tab" aria-selected="false" class="seg" data-testid="t-b">B</button></div>',
      );
    });

    it('a one-of choice is a radiogroup of radio buttons with aria-checked', () => {
      const s = html(
        <Tabs kind="radio" label="Scale" className="group">
          <Tab selected data-value="48">
            1/4&quot;
          </Tab>
        </Tabs>,
      );
      expect(s).toBe(
        '<div role="radiogroup" aria-label="Scale" class="group">' +
          '<button type="button" role="radio" aria-checked="true" data-value="48">1/4&quot;</button></div>',
      );
    });
  });

  describe('Section, EmptyState and PanelButton keep the caller class', () => {
    it('Section draws its head then its body', () => {
      expect(
        html(
          <Section className="section" head="Impact" headClassName="head">
            <i />
          </Section>,
        ),
      ).toBe('<div class="section"><span class="head">Impact</span><i></i></div>');
    });

    it('EmptyState is one line', () => {
      expect(html(<EmptyState className="none">No panel</EmptyState>)).toBe(
        '<p class="none">No panel</p>',
      );
    });

    it('PanelButton is a plain button unless it submits', () => {
      expect(html(<PanelButton className="button">Add</PanelButton>)).toBe(
        '<button type="button" class="button">Add</button>',
      );
      expect(html(<PanelButton submit>Save</PanelButton>)).toBe(
        '<button type="submit">Save</button>',
      );
    });
  });

  // The editor plan 2026-11-23 R6 (7 boxes) and C4 (9 strips) by file: each now draws through the kit, with no tab
  // role or length box of its own left.
  const SRC = resolve(__dirname, '../..');
  const read = (f: string) => readFileSync(resolve(SRC, f), 'utf8');

  describe('the 7 length boxes and the 9 tab strips use the kit', () => {
    const BOXES = [
      'editor/inspector/kinds/SharedFields.tsx',
      'lazy/cabinet-run/BoxInspector.tsx',
      'lazy/countertops/CountertopPieceInspector.tsx',
      'lazy/countertops/CountertopsPanel.tsx',
      'editor/inspector/kinds/ActGridPanel.tsx',
      'editor/typed-entry/TypedEntryLayer.tsx',
      'editor/tools/BeamSpacingPill.tsx',
    ];
    it.each(BOXES)('%s draws its length box through LengthInput', (f) => {
      const s = read(f);
      expect(s).toContain("components/panel/LengthInput'");
      expect(s).toContain('<LengthInput');
      expect(s).not.toMatch(/<input\b/);
    });

    // InspectorPanel x2 of the plan now live in kinds/OpeningPanel.tsx and kinds/SharedFields.tsx (EZD-1915 split).
    const STRIPS: [string, number][] = [
      ['editor/layers/LeftPanel.tsx', 1],
      ['editor/electrical/ElectricalPanel.tsx', 1],
      ['editor/inspector/kinds/OpeningPanel.tsx', 1],
      ['editor/inspector/kinds/SharedFields.tsx', 1],
      ['editor/status/PlanStatus.tsx', 2],
      ['lazy/cabinet-run/CabinetLibrary.tsx', 1],
      ['lazy/countertops/CountertopsPanel.tsx', 1],
      ['lazy/template-picker/TemplatePicker.tsx', 1],
    ];
    it('the strips add up to 9', () => {
      expect(STRIPS.reduce((n, [, c]) => n + c, 0)).toBe(9);
    });
    it.each(STRIPS)('%s draws %i strip(s) through Tabs', (f, count) => {
      const s = read(f);
      expect(s).toContain("components/panel/Tabs'");
      expect(s.match(/<Tabs\b/g)?.length).toBe(count);
      expect(s).not.toMatch(/\srole="(tablist|tab|radiogroup|radio)"/);
    });
  });
});
