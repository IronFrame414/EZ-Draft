// EZD-1405 (S17 Tab: 3D; CLAUDE.md rule 11 "a page sends only its own messages"): the field pack page's messages:
// the field catalog in the user's language, less the event names in words (EZD-2036), and the labels the 3D tab's
// viewer reads from the office 3D view: its view cube faces, Home and Fit.
// EZD-1503 (AC-EZD-1503-2 "no English button label"): those labels are office. messages, English only as every office.
// message is, so the page sends them under their office keys with the text of the field.phone3d.view.* message in the
// user's language; the shared 3D view is unchanged, and the field.phone3d.view.* keys themselves are not sent twice.
// Server only: it reads the whole catalogs.
import type { Language, Message } from '../lib/messages/types';
import { catalogFor, type MessageKey } from '../server/messages/catalog';
import { withoutEventNames } from '../server/messages/pages/history';

// The 3D view's labels the phone viewer reads (lazy/scene-3d/Navigation3d.tsx with no hint strip: the view cube, Home,
// and the Fit label, which it reads even though the phone shows no Fit button).
export const VIEWER_LABELS = ['office.scene3d.cube.', 'office.scene3d.home', 'office.scene3d.fit'] as const;

// Each office label the viewer reads, and the field message that gives its text on the field page.
export const VIEWER_FIELD_KEYS: Readonly<Record<string, MessageKey>> = {
  'office.scene3d.cube.top': 'field.phone3d.view.top',
  'office.scene3d.cube.front': 'field.phone3d.view.front',
  'office.scene3d.cube.right': 'field.phone3d.view.right',
  'office.scene3d.cube.top_view': 'field.phone3d.view.top_view',
  'office.scene3d.cube.front_view': 'field.phone3d.view.front_view',
  'office.scene3d.cube.right_view': 'field.phone3d.view.right_view',
  'office.scene3d.cube.corner_view': 'field.phone3d.view.corner_view',
  'office.scene3d.home': 'field.phone3d.view.home',
  'office.scene3d.fit': 'field.phone3d.view.fit',
};

const VIEW_PREFIX = 'field.phone3d.view.';

export function fieldPackMessages(language: Language): Readonly<Partial<Record<MessageKey, Message>>> {
  const office: Readonly<Record<string, Message | undefined>> = catalogFor('office', 'en');
  const field: Readonly<Record<string, Message | undefined>> = withoutEventNames(catalogFor('field', language));
  const out: Record<string, Message> = {};
  for (const key of Object.keys(office)) {
    if (!VIEWER_LABELS.some((p) => key.startsWith(p))) continue;
    const mapped = VIEWER_FIELD_KEYS[key];
    const value = (mapped === undefined ? undefined : field[mapped]) ?? office[key];
    if (value !== undefined) out[key] = value;
  }
  for (const key of Object.keys(field)) {
    const value = field[key];
    if (value !== undefined && !key.startsWith(VIEW_PREFIX)) out[key] = value;
  }
  return Object.freeze(out);
}
