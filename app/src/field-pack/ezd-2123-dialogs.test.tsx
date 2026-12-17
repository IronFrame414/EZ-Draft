// EZD-2123 (a11y audit 2026-12-11 A2; AC-EZD-2123-1 "The detail / elevation view, the Layers sheet, the photo pin
// sheet and the stale actions sheet are built on InlineDialog"; AC-EZD-2123-2 "A tap outside the Layers, photo pin or
// stale actions sheet closes it (outsideCloses) ... the detail view keeps Tab inside it"; AC-EZD-2123-3 "The look is
// unchanged (same position, size and z-order)"; AC-EZD-2123-4 "the field pack page download budget is not raised").
// Static markup and source checks; focus, Escape, the tap outside and offline are in
// e2e/ezd-2123-field-pack-dialogs.spec.ts. Expected position and z-order are the audit's: the sheets fixed at
// bottom 0 with z-index 15 (Layers, photo pin) and 16 (stale actions); the view fixed over the page, z-index 20.
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { INLINE_DIALOG_ATTR } from '../a11y/InlineDialog';
import { MessagesProvider } from '../lib/messages';
import type { FieldAction } from '../lib/outbox/field-action';
import { catalogFor } from '../server/messages/catalog';
import { LayersSheet } from './LayersSheet';
import { PhotoPinSheet } from './PhotoPinSheet';
import { StaleActionsSheet } from './StaleActionsSheet';
import type { PlanPin } from './photo-pins';
import { PlanView } from './plan/PlanViews';
import { DEFAULT_LAYERS } from './plan-layers';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

// The module names a file imports with a plain `import ... from` (not `import type`, not import()).
const staticValueImports = (text: string) =>
  [...text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)';/gms)].map((m) => m[1]!);

const wrap = (node: ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('field', 'en')}>
      {node}
    </MessagesProvider>,
  );

// The opening tag of the element with this test id.
function tag(html: string, testId: string): string {
  const m = new RegExp(`<div[^>]*data-testid="${testId}"[^>]*>`).exec(html);
  expect(m, testId).not.toBeNull();
  return m![0];
}

const pin: PlanPin = {
  key: 'pin-1',
  xy: { x: 60, y: 90 },
  roomId: null,
  note: 'Outlet behind the fridge',
  source: { kind: 'server', pinId: 'b1111111-1111-4111-8111-111111111111', photo: false },
};

const stale: FieldAction = {
  id: 't1',
  kind: 'task_check',
  projectId: 'p',
  baseVersionId: null,
  queuedAt: 1,
  photo: null,
  state: 'conflicted',
  refusal: null,
  conflict: {
    made: { kind: 'rev', no: 1 },
    current: { kind: 'rev', no: 2 },
    currentVersionId: 'a2222222-2222-4222-8222-222222222222',
  },
  ops: { taskId: 'T1', done: true },
};

const SHEETS = [
  {
    file: './LayersSheet.tsx',
    testId: 'layers-sheet',
    name: 'Layers',
    html: () => wrap(<LayersSheet layers={DEFAULT_LAYERS} onToggle={() => {}} onClose={() => {}} />),
  },
  {
    file: './PhotoPinSheet.tsx',
    testId: 'photo-pin-sheet',
    name: 'Photo pin',
    html: () => wrap(<PhotoPinSheet pin={pin} projectId="p" onClose={() => {}} onRetry={null} />),
  },
  {
    file: './StaleActionsSheet.tsx',
    testId: 'stale-actions-sheet',
    name: 'Made on an older version',
    html: () =>
      wrap(
        <StaleActionsSheet
          actions={[stale]}
          pack={null}
          language="en"
          onResend={async () => {}}
          onDiscard={async () => 'done'}
          onClose={() => {}}
        />,
      ),
  },
];

describe('EZD-2123 the field pack sheets and the detail view are built on the shared inline dialog', () => {
  for (const sheet of SHEETS) {
    it(`AC-EZD-2123-1, -2 ${sheet.testId} is an InlineDialog that a press outside closes`, () => {
      const text = source(sheet.file);
      expect(staticValueImports(text)).toContain('../a11y/InlineDialog');
      const open = /<InlineDialog\s[^>]*>/s.exec(text);
      expect(open).not.toBeNull();
      expect(open![0]).toMatch(/\soutsideCloses\s/);
      expect(open![0]).toContain(`data-testid="${sheet.testId}"`);
      // No hand-made dialog is left.
      expect(text).not.toContain('role="dialog"');

      const drawn = tag(sheet.html(), sheet.testId);
      expect(drawn).toContain('role="dialog"');
      expect(drawn).toContain(INLINE_DIALOG_ATTR);
      expect(drawn).toContain(`aria-label="${sheet.name}"`);
      // The page behind a sheet stays in use, so the sheet does not say it is modal, and it names no missing title.
      expect(drawn).not.toContain('aria-modal');
      expect(drawn).not.toContain('aria-labelledby');
    });
  }

  it('AC-EZD-2123-1, -2 the detail / elevation view is a modal InlineDialog (Tab stays inside)', () => {
    const text = source('./plan/PlanViews.tsx');
    expect(staticValueImports(text)).toContain('../../a11y/InlineDialog');
    const open = /<InlineDialog\s[^>]*>/s.exec(text);
    expect(open).not.toBeNull();
    expect(open![0]).not.toContain('outsideCloses');
    expect(open![0]).not.toContain('modal={false}');
    expect(text).not.toContain('role="dialog"');

    // The detail and the elevation are the one view, named by `testId`.
    for (const [testId, title] of [
      ['detail', 'Detail 3'],
      ['elevation', 'Kitchen north'],
    ] as const) {
      const drawn = tag(
        wrap(
          <PlanView
            title={title}
            subtitle={null}
            marks={[]}
            box={{ minX: 0, minY: 0, maxX: 10, maxY: 10 }}
            testId={testId}
            onClose={() => {}}
          />,
        ),
        `${testId}-view`,
      );
      expect(drawn).toContain('role="dialog"');
      expect(drawn).toContain(INLINE_DIALOG_ATTR);
      expect(drawn).toContain('aria-modal="true"');
      expect(drawn).toContain(`aria-label="${title}"`);
      expect(drawn).toContain('data-readonly="true"');
    }
  });

  it('AC-EZD-2123-3 same position and z-order: the sheets fixed at the bottom (15, 15, 16), the view over the page (20)', () => {
    const rule = (file: string, selector: string) => {
      const m = new RegExp(`(?:^|\\n)\\${selector} \\{([^}]*)\\}`).exec(source(file));
      expect(m, `${file} ${selector}`).not.toBeNull();
      return m![1]!;
    };
    for (const [file, z] of [
      ['./LayersSheet.module.css', 15],
      ['./PhotoPanel.module.css', 15],
      ['./StaleActionsSheet.module.css', 16],
    ] as const) {
      const css = rule(file, '.sheet');
      expect(css, file).toMatch(/position: fixed;\s+right: 0;\s+bottom: 0;\s+left: 0;\s+z-index: (\d+);/);
      expect(Number(/z-index: (\d+);/.exec(css)![1]), file).toBe(z);
    }
    const view = rule('./plan/PlanViews.module.css', '.view');
    expect(view).toMatch(/position: fixed;\s+inset: 0;\s+z-index: 20;/);
  });

  it('AC-EZD-2123-4 the page reaches the dialog code only through its tap-loaded parts (import())', () => {
    // The files of the field pack's first download: none imports the dialog or Radix with a plain import.
    for (const path of [
      './FieldPackScreen.tsx',
      './PlanPanel.tsx',
      './LazyPart.tsx',
      './use-lazy.ts',
      './plan/FieldPlan.tsx',
    ]) {
      for (const name of staticValueImports(source(path))) {
        expect(name, path).not.toMatch(/InlineDialog|radix|LayersSheet|PhotoPinSheet|StaleActionsSheet|PlanViews/);
      }
    }
    const lazy = source('./LazyPart.tsx');
    expect(lazy).toContain("import('./LayersSheet')");
    expect(lazy).toContain("import('./PhotoPinSheet')");
    expect(lazy).toContain("import('./plan/PlanViews')");
    expect(source('./FieldPackScreen.tsx')).toContain("import('./StaleActionsSheet')");
  });
});
