// EZD-136 section 3 (vault/plans/EZD-136.md): every page and not-found file outside app/src/app/dev/ that
// carries the disclaimer line, with the path a browser test opens, whether it needs a session and where the
// line sits. `file` is relative to app/. A later ticket that adds a page or a group not-found.tsx adds its row
// (test-author edit; U6 in app/src/components/disclaimer/disclaimer-pages.test.ts fails otherwise).
export type DisclaimerPage = {
  file: string;
  path: string;
  signedIn: boolean;
  placement: 'bar' | 'page';
};

export const DISCLAIMER_PAGES: readonly DisclaimerPage[] = [
  { file: 'src/app/(office)/page.tsx', path: '/', signedIn: true, placement: 'page' },
  { file: 'src/app/sign-in/page.tsx', path: '/sign-in', signedIn: false, placement: 'page' },
  {
    file: 'src/app/auth/confirm/page.tsx',
    path: '/auth/confirm',
    signedIn: false,
    placement: 'page',
  },
  { file: 'src/app/terms/page.tsx', path: '/terms', signedIn: false, placement: 'page' },
  // EZD-1713: the public sign-up form, and the emailed link's page with a token that is no sign-up.
  { file: 'src/app/sign-up/page.tsx', path: '/sign-up', signedIn: false, placement: 'page' },
  {
    file: 'src/app/sign-up/[token]/page.tsx',
    path: '/sign-up/not-a-token',
    signedIn: false,
    placement: 'page',
  },
  // EZD-1713: the browser test signs in as Worth Properties, a company with no onboarding step, which the page
  // sends on to Projects, so the line is the Projects page's. The steps' own line is checked in e2e/onboarding.spec.ts.
  {
    file: 'src/app/(office)/onboarding/page.tsx',
    path: '/onboarding',
    signedIn: true,
    placement: 'page',
  },
  {
    file: 'src/app/invite/[token]/page.tsx',
    path: '/invite/not-a-token',
    signedIn: false,
    placement: 'page',
  },
  // EZD-1202: the client link page (a token of no link shows its message with the footer line).
  {
    file: 'src/app/(client)/c/[token]/page.tsx',
    path: '/c/not-a-token',
    signedIn: false,
    placement: 'page',
  },
  {
    file: 'src/app/(office)/dev/entry/office/page.tsx',
    path: '/dev/entry/office',
    signedIn: false,
    placement: 'bar',
  },
  {
    file: 'src/app/(editor)/dev/entry/editor/page.tsx',
    path: '/dev/entry/editor',
    signedIn: false,
    placement: 'bar',
  },
  {
    file: 'src/app/(editor)/dev/saves/[id]/page.tsx',
    path: '/dev/saves/00000000-0000-4000-8000-000000000000',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(editor)/projects/[id]/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-914: Supplier markup; the screen's status bar shows the line.
  {
    file: 'src/app/(editor)/projects/[id]/supplier/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/supplier',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-801: the detail editor; its status bar shows the line.
  {
    file: 'src/app/(editor)/projects/[id]/details/[detailId]/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/details/new',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-814: the detail editor in library mode (Add); its status bar shows the line.
  {
    file: 'src/app/(editor)/settings/libraries/details/[detailId]/page.tsx',
    path: '/settings/libraries/details/new',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-2036: Project history; a project that does not exist is not found, which shows the line on the page (the
  // history page's own footer line is checked in its page test).
  {
    file: 'src/app/(editor)/projects/[id]/history/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/history',
    signedIn: true,
    placement: 'page',
  },
  // EZD-1111: the Render view; a render that does not exist is not found, which shows the line on the page (the view's
  // own footer line is checked in app/e2e/render-view.spec.ts).
  {
    file: 'src/app/(editor)/projects/[id]/renders/[renderId]/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/renders/00000000-0000-4000-8000-000000000000',
    signedIn: true,
    placement: 'page',
  },
  // EZD-307: Import review; an import that does not exist still shows the status bar with the line.
  {
    file: 'src/app/(editor)/projects/[id]/import/[jobId]/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/import/00000000-0000-4000-8000-000000000000',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-1415: Field measure; a project that does not exist is not found, which shows the line on the page.
  {
    file: 'src/app/(field)/projects/[id]/field-measure/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/field-measure',
    signedIn: true,
    placement: 'page',
  },
  // EZD-1404: the field pack; a project that does not exist is not found, which shows the line on the page.
  {
    file: 'src/app/(field)/projects/[id]/field/page.tsx',
    path: '/projects/00000000-0000-4000-8000-000000000000/field',
    signedIn: true,
    placement: 'page',
  },
  {
    file: 'src/app/(field)/dev/entry/field/page.tsx',
    path: '/dev/entry/field',
    signedIn: false,
    placement: 'page',
  },
  {
    file: 'src/app/(client)/dev/entry/client/page.tsx',
    path: '/dev/entry/client',
    signedIn: false,
    placement: 'page',
  },
  {
    file: 'src/app/(office)/settings/page.tsx',
    path: '/settings',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-1711: the browser test signs in as Worth Properties (billing exempt), for which Settings > Billing is not
  // found (AC-EZD-1711-2), so the line is the not-found page's.
  {
    file: 'src/app/(office)/settings/billing/page.tsx',
    path: '/settings/billing',
    signedIn: true,
    placement: 'page',
  },
  {
    file: 'src/app/(office)/settings/company/page.tsx',
    path: '/settings/company',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/users/page.tsx',
    path: '/settings/users',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/code-edition/page.tsx',
    path: '/settings/code-edition',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-1710: the printable code rule table, inside the same Settings shell.
  {
    file: 'src/app/(office)/settings/code-edition/print/page.tsx',
    path: '/settings/code-edition/print',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/catalog/page.tsx',
    path: '/settings/catalog',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-1609: Settings > Catalog > Open catalog, the company catalog.
  {
    file: 'src/app/(office)/settings/catalog/items/page.tsx',
    path: '/settings/catalog/items',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/render-models/page.tsx',
    path: '/settings/render-models',
    signedIn: true,
    placement: 'bar',
  },
  // EZD-2240: Settings > Render worker.
  {
    file: 'src/app/(office)/settings/render-worker/page.tsx',
    path: '/settings/render-worker',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/sheet-presets/page.tsx',
    path: '/settings/sheet-presets',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/defaults/page.tsx',
    path: '/settings/defaults',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/libraries/page.tsx',
    path: '/settings/libraries',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/system-status/page.tsx',
    path: '/settings/system-status',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/title-block/page.tsx',
    path: '/settings/title-block',
    signedIn: true,
    placement: 'bar',
  },
  {
    file: 'src/app/(office)/settings/[section]/page.tsx',
    // EZD-614: every Settings section has its own page now, so this route answers only an unknown slug, with the
    // not-found page and its line.
    path: '/settings/no-such-section',
    signedIn: true,
    placement: 'page',
  },
  {
    file: 'src/app/(office)/dev/settings/page.tsx',
    path: '/dev/settings',
    signedIn: true,
    placement: 'bar',
  },
  { file: 'src/app/not-found.tsx', path: '/no-such-page', signedIn: true, placement: 'page' },
];
