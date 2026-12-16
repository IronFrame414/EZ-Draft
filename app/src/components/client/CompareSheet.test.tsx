// EZD-2126 (AC-EZD-2126-2 "The compare sheet and the opened plan sheet are built on InlineDialog"; AC-EZD-2126-3
// "js-size:client-link stays within its 200,000-byte budget ... (the dialog code may load on first open)"; a11y audit
// 2026-12-11 A9): the compare sheet reaches the dialog only through import(), so the dialog stays out of the client
// page's first load; once the dialog code is here the sheet is drawn in it, and before that it is drawn as before.
// The Plans tab is downloaded on first use already (EZD-2100), so its sheet imports the dialog directly.
// Tab, Shift+Tab, Escape and where focus goes, in a real browser: app/e2e/option-choice.spec.ts (compare sheet),
// app/e2e/client-plans.spec.ts (plan sheet), app/e2e/client-page.spec.ts (the menu, AC-EZD-2126-1).
// AC-EZD-2126-4 (the gate passes): the gate's unit stage runs this file and its e2e stage runs the three specs above,
// with the client page's existing browser tests and the js-size:client-link check (perf-check.spec.ts) unchanged.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { INLINE_DIALOG_ATTR } from '../../a11y/InlineDialog';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { CompareSheet } from './CompareSheet';
import { inlineDialogModule } from './client-parts';
import type { ClientOptionGroup } from './client-page-model';

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/** The module names of every static import or re-export that is not type-only (as LazyPart.test, EZD-2100). */
function staticValueImports(text: string): string[] {
  const found: string[] = [];
  const re = /^(import|export)\s+(type\s+)?[^;]*?\sfrom\s+'([^']+)';/gms;
  for (const m of text.matchAll(re)) if (m[2] === undefined) found.push(m[3]!);
  for (const m of text.matchAll(/^import\s+'([^']+)';/gm)) found.push(m[1]!);
  return found;
}

const opt = (label: string, name: string) => ({
  optionId: `80000000-0000-4000-8000-00000000000${label.toLowerCase()}`,
  label,
  name,
  spec: null,
  thumb: `https://x.test/${label}-400.jpg`,
  src: `https://x.test/${label}-1600.jpg`,
});
const GROUP: ClientOptionGroup = {
  groupId: '70000000-0000-4000-8000-000000000001',
  offerId: '90000000-0000-4000-8000-000000000001',
  name: 'Ceiling beams',
  chosen: null,
  options: [opt('A', 'Ridge only'), opt('B', 'Three beams')],
};

const sheet = () =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('client', 'en')}>
      <CompareSheet
        renders={[]}
        group={GROUP}
        current={undefined}
        chosen={null}
        locked={false}
        onClose={() => {}}
        onChoose={() => {}}
      />
    </MessagesProvider>,
  );

describe('EZD-2126 the compare sheet and the plan sheet are dialogs', () => {
  it('AC-EZD-2126-3 the files of the first screen reach the dialog only by import()', () => {
    const firstScreen = [
      './ClientPage.tsx',
      './LazyPart.tsx',
      './client-parts.ts',
      './ClientComments.tsx',
      './RenderGallery.tsx',
      './CompareSheet.tsx',
      './OptionCards.tsx',
      './SelectionsCard.tsx',
      './SignatureCard.tsx',
      './ApprovedCard.tsx',
    ];
    for (const path of firstScreen) {
      for (const name of staticValueImports(source(path))) {
        expect(name, path).not.toMatch(/InlineDialog|radix/);
      }
    }
    expect(source('./client-parts.ts')).toContain("import('../../a11y/InlineDialog')");
  });

  it('AC-EZD-2126-2 the plan sheet and the compare sheet are built on InlineDialog', () => {
    expect(staticValueImports(source('./ClientPlans.tsx'))).toContain('../../a11y/InlineDialog');
    expect(source('./ClientPlans.tsx')).toMatch(/<InlineDialog\s[^>]*data-testid="client-sheet-viewer"/s);
    expect(source('./CompareSheet.tsx')).toMatch(/<dialog\.InlineDialog\s[^>]*data-testid="client-compare-sheet"/s);
  });

  it('AC-EZD-2126-2, -3 the sheet is plain until the dialog code is here, then drawn in the dialog with the same name and class', async () => {
    // The sheet's own opening tag, and everything inside it.
    const parts = (html: string) => {
      const m = /<div[^>]*data-testid="client-compare-sheet"[^>]*>/.exec(html);
      expect(m).not.toBeNull();
      return { open: m![0], inside: html.slice(m!.index + m![0].length) };
    };
    expect(inlineDialogModule.peek()).toBeUndefined();
    const before = parts(sheet());
    expect(before.open).not.toContain(INLINE_DIALOG_ATTR);
    expect(before.open).toContain('role="dialog"');
    expect(before.open).toContain('aria-label="Compare Ceiling beams"');

    await inlineDialogModule.load();
    const after = parts(sheet());
    expect(after.open).toContain(INLINE_DIALOG_ATTR);
    expect(after.open).toContain('role="dialog"');
    expect(after.open).toContain('aria-modal="true"');
    expect(after.open).toContain('aria-label="Compare Ceiling beams"');
    expect(after.open).not.toContain('aria-labelledby');
    // The same class as the plain sheet, so the look is the same.
    const cls = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1];
    expect(cls(before.open)).toBeDefined();
    expect(cls(after.open)).toBe(cls(before.open));
    // What is inside is the same: Close, then one column for each option.
    expect(after.inside).toBe(before.inside);
  });
});
