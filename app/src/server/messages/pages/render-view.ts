// EZD-1111: the Render view page's message prefix list (PAGE_MESSAGES.render_view in ../page-messages.ts, EZD-1995). A
// ticket that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { EVERY_PAGE, USER_DATES } from './shared';

// The Render view at /projects/[id]/renders/[renderId]: the editor header and its own texts.
export const RENDER_VIEW = [
  ...EVERY_PAGE,
  ...USER_DATES,
  'office.render_view.',
  // EZD-1714: Fix and Regenerate's credit refusals (render-view.ts actionErrorKey).
  'office.render_setup.trial',
  'office.render_setup.extra.refused',
  // EZD-3145: a bundle render's quality level in place of the tier.
  'office.render_setup.quality.name.preview',
  'office.render_setup.quality.name.final',
] as const;
