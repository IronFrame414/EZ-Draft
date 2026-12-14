// EZD-2159 (AC-EZD-2159-1, AC-EZD-2159-2 "Each changed hop still goes to the same address with the same query and
// hash"). The app's unit tests run without a DOM, so a press cannot be made here; each changed hop is pinned by its
// source: the file takes appNavigate from lib/nav/app-navigate and gives it the same address expression it gave
// window.location.assign before this ticket (the expressions below are those of the code before the change).
// appNavigate passing an address through unchanged is lib/nav/app-navigate.test.ts; two hops are followed in a
// browser by e2e/ezd-2159-soft-nav.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const squash = (s: string) => s.replace(/\s+/g, ' ');

/** File (from app/src) to the hops it makes, as written. */
const HOPS: Record<string, readonly string[]> = {
  'app/(editor)/projects/[id]/renders/[renderId]/RenderViewScreen.tsx': [
    'navigate = appNavigate,',
    'navigate(renderHref(projectId, id));',
    'onViewChange={(v) => appNavigate(editorHref(projectId, v))}',
  ],
  'app/(editor)/projects/[id]/supplier/SupplierMarkupScreen.tsx': [
    'const projectHref = `/projects/${projectId}`;',
    'e.preventDefault(); appNavigate(projectHref);',
    'onViewChange={() => appNavigate(projectHref)}',
    "if (id === 'select') appNavigate(projectHref);",
  ],
  'components/projects/ProjectCardMenu.tsx': [
    '`/projects/${projectId}/field-measure`;',
    'onSelect={() => appNavigate(fieldMeasureHref(project.id))}',
  ],
  'components/onboarding/OnboardingSteps.tsx': ["appNavigate('/', { refresh: true });"],
  'lazy/cabinet-run/ElevationSection.tsx': ['open: (href: string) => void = appNavigate,'],
  'lazy/sheets-screen/IssueChecklist.tsx': [
    // In the editor Go to shows the Plan tab in place (Sheets and Plan are one page); elsewhere it opens the plan's page.
    "onGoTo={() => (onPlan ? onPlan() : appNavigate(openHref(screen.projectId, 'orphan_flags')))}",
  ],
  'lazy/sheets-screen/SheetsCanvas.tsx': [
    'appNavigate(detailHref(screen.projectId, detailId));',
    'else appNavigate(calloutHref(screen.projectId, elevationSectionRequest(drag.elevation, drag.from, to)));',
  ],
  'lazy/reference/convert.ts': [
    'go: (href: string) => void = appNavigate,',
    'go(importReviewPath(projectId, jobId));',
  ],
  'editor/tools/controller/detail-callout.ts': ['open: appNavigate }'],
  'editor/tools/parts/pieces/detail-callout-bar.tsx': [
    'if (projectId !== null) appNavigate(detailHref(projectId, readLastDetail(projectId)));',
  ],
  'editor/import-review/ImportReview.tsx': [
    'navigate = appNavigate,',
    'navigate(`/projects/${projectId}`);',
  ],
  'editor/details/use-detail-tool.ts': [
    'appNavigate(detailHref(projectId, readLastDetail(projectId)));',
  ],
  'editor/details/DetailEditor.tsx': ['const go = (href: string) => appNavigate(href);', 'navigate = go,'],
};

describe('EZD-2159 in-app hops use the router', () => {
  for (const [file, hops] of Object.entries(HOPS)) {
    it(file, () => {
      const text = squash(readFileSync(path.join(src, file), 'utf8'));
      expect(text).toMatch(/import \{ appNavigate \} from '(?:\.\.?\/)+(?:lib\/)?nav\/app-navigate';/);
      expect(text).not.toContain('location.assign');
      for (const hop of hops) expect(text, hop).toContain(hop);
    });
  }
});
