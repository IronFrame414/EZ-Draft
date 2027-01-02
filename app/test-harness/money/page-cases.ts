// EZD-133 section 3 harness row `money/page-cases.ts` (vault/plans/EZD-133.md; C4): one case per page file, in
// listPages order. The path is the file less `app/src/app`, `(group)` segments and `/page.tsx`; `[section]`
// becomes each Settings slug but those with their own pages (OWN_PAGES), `[id]` the dev permissions project, and
// two dev pages take `?project=`. Test-only.
import { SETTINGS_SECTIONS } from '../../src/lib/settings/sections';

export type MoneyPageCase = { file: string; paths: (env: { projectId: string }) => string[] };

const PAGE_FILES = [
  'app/src/app/(client)/c/[token]/page.tsx',
  'app/src/app/(client)/dev/entry/client/page.tsx',
  'app/src/app/(editor)/dev/entry/editor/page.tsx',
  'app/src/app/(editor)/dev/saves/[id]/page.tsx',
  'app/src/app/(editor)/projects/[id]/details/[detailId]/page.tsx',
  'app/src/app/(editor)/projects/[id]/history/page.tsx',
  'app/src/app/(editor)/projects/[id]/import/[jobId]/page.tsx',
  'app/src/app/(editor)/projects/[id]/page.tsx',
  // EZD-1111: the Render view, of the render the sweep seeds (its id is the project's).
  'app/src/app/(editor)/projects/[id]/renders/[renderId]/page.tsx',
  'app/src/app/(editor)/projects/[id]/supplier/page.tsx',
  // EZD-814: the detail editor in library mode (Settings > Libraries Open and Add).
  'app/src/app/(editor)/settings/libraries/details/[detailId]/page.tsx',
  'app/src/app/(field)/dev/entry/field/page.tsx',
  'app/src/app/(field)/projects/[id]/field-measure/page.tsx',
  'app/src/app/(field)/projects/[id]/field/page.tsx',
  'app/src/app/(office)/dev/entry/office/page.tsx',
  'app/src/app/(office)/dev/settings/page.tsx',
  // EZD-1713: the onboarding steps (a company with no step left is sent on to Projects).
  'app/src/app/(office)/onboarding/page.tsx',
  'app/src/app/(office)/settings/[section]/page.tsx',
  'app/src/app/(office)/settings/billing/page.tsx',
  'app/src/app/(office)/settings/catalog/page.tsx',
  // EZD-1609: the company catalog (Open catalog).
  'app/src/app/(office)/settings/catalog/items/page.tsx',
  'app/src/app/(office)/settings/code-edition/page.tsx',
  // EZD-1710: the printable code rule table.
  'app/src/app/(office)/settings/code-edition/print/page.tsx',
  'app/src/app/(office)/settings/company/page.tsx',
  'app/src/app/(office)/settings/defaults/page.tsx',
  'app/src/app/(office)/settings/libraries/page.tsx',
  'app/src/app/(office)/settings/render-models/page.tsx',
  // EZD-2240: the worker card (Cloud fallback dollars only with See company costs).
  'app/src/app/(office)/settings/render-worker/page.tsx',
  'app/src/app/(office)/settings/sheet-presets/page.tsx',
  'app/src/app/(office)/settings/system-status/page.tsx',
  'app/src/app/(office)/settings/title-block/page.tsx',
  'app/src/app/(office)/page.tsx',
  'app/src/app/(office)/settings/page.tsx',
  'app/src/app/(office)/settings/users/page.tsx',
  'app/src/app/auth/confirm/page.tsx',
  'app/src/app/dev/benchmark-plan/page.tsx',
  'app/src/app/dev/captcha/page.tsx',
  'app/src/app/dev/catalog/page.tsx',
  'app/src/app/dev/cloud-check/page.tsx',
  'app/src/app/dev/device/page.tsx',
  'app/src/app/dev/errors/page.tsx',
  'app/src/app/dev/field-outbox/[id]/page.tsx',
  'app/src/app/dev/header/page.tsx',
  'app/src/app/dev/jobs/page.tsx',
  'app/src/app/dev/lazy/page.tsx',
  'app/src/app/dev/messages/page.tsx',
  // EZD-1014: the model-viewer test page.
  'app/src/app/dev/model-viewer/page.tsx',
  'app/src/app/dev/notifications/page.tsx',
  'app/src/app/dev/perf-probe/page.tsx',
  'app/src/app/dev/permissions/page.tsx',
  'app/src/app/dev/permissions/projects/[id]/page.tsx',
  'app/src/app/dev/realtime/page.tsx',
  'app/src/app/dev/shell/page.tsx',
  'app/src/app/dev/shell/rail/page.tsx',
  'app/src/app/dev/states/page.tsx',
  'app/src/app/dev/storage/page.tsx',
  'app/src/app/dev/sw-offline/shell/page.tsx',
  'app/src/app/dev/tokens/page.tsx',
  'app/src/app/dev/typed-bar/page.tsx',
  'app/src/app/invite/[token]/page.tsx',
  'app/src/app/sign-in/page.tsx',
  // EZD-1713: the emailed sign-up link's page and the public sign-up form.
  'app/src/app/sign-up/[token]/page.tsx',
  'app/src/app/sign-up/page.tsx',
  'app/src/app/terms/page.tsx',
] as const;

const WITH_PROJECT_QUERY = new Set([
  'app/src/app/dev/realtime/page.tsx',
  'app/src/app/dev/notifications/page.tsx',
]);

function basePath(file: string): string {
  const segments = file
    .replace(/^app\/src\/app\//, '')
    .replace(/(^|\/)page\.tsx$/, '')
    .split('/')
    .filter((s) => s !== '' && !/^\(.*\)$/.test(s));
  return '/' + segments.join('/');
}

// Settings slugs with their own page.tsx (EZD-131 adds libraries).
const OWN_PAGES = new Set([
  'company',
  // EZD-1711
  'billing',
  'defaults',
  'catalog',
  'users',
  'system-status',
  'libraries',
  'code-edition',
  'sheet-presets',
  'render-models',
  // EZD-2240
  'render-worker',
  'title-block',
]);

// EZD-1711: Settings > Billing answers not found for a company that is not billed (AC-EZD-1711-2), which every
// company of the page sweep is, so the sweep has no path to open. Its dollar amounts (the plan line, See company
// costs only, 13b R2) are checked in app/src/app/(office)/settings/billing/page.test.tsx (P3, P4) and
// app/src/app/api/settings/billing/route.test.ts (R5).
const NOT_SWEPT = new Set(['app/src/app/(office)/settings/billing/page.tsx']);

function pathsFor(file: string, env: { projectId: string }): string[] {
  if (NOT_SWEPT.has(file)) return [];
  const base = basePath(file);
  if (base.includes('[section]')) {
    return SETTINGS_SECTIONS.filter(
      (s) => !OWN_PAGES.has(s.slug),
    ).map((s) => base.replace('[section]', s.slug));
  }
  // EZD-307: an import id of the right shape that does not exist; the page reads nothing.
  if (base.includes('[id]'))
    return [
      base
        .replace('[id]', env.projectId)
        .replace('[jobId]', '00000000-0000-4000-8000-000000000000')
        // EZD-1111: the sweep seeds one finished render in its project whose id is the project's own
        // (e2e/money-pages.spec.ts), so the Render view opens with a real cost to withhold.
        .replace('[renderId]', env.projectId)
        // EZD-801: the detail editor's Empty state.
        .replace('[detailId]', 'new'),
    ];
  // EZD-105: a token of the wrong shape, so the page shows its refusal and reads nothing.
  if (base.includes('[token]')) return [base.replace('[token]', 'not-a-token')];
  // EZD-814: library mode's Add (no library detail read).
  if (base.includes('[detailId]')) return [base.replace('[detailId]', 'new')];
  if (WITH_PROJECT_QUERY.has(file)) return [`${base}?project=${env.projectId}`];
  return [base];
}

export const MONEY_PAGE_CASES: readonly MoneyPageCase[] = PAGE_FILES.map((file) => ({
  file,
  paths: (env) => pathsFor(file, env),
}));
