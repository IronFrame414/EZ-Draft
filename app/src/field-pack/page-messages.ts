// EZD-1405 (S17 Tab: 3D; CLAUDE.md rule 11 "a page sends only its own messages"): the field pack page's messages:
// the field catalog in the user's language, less the event names in words (EZD-2036), and the labels the 3D tab's
// viewer reads from the office 3D view: its view cube faces, Home and Fit. Those are office. messages, English only as
// every office. message is, so a Spanish crew reads those few labels in English (vault/build/assumptions/EZD-1405.md).
// Server only: it reads the whole catalogs.
import type { Language, Message } from '../lib/messages/types';
import { catalogFor, type MessageKey } from '../server/messages/catalog';
import { withoutEventNames } from '../server/messages/pages/history';

// The 3D view's labels the phone viewer reads (lazy/scene-3d/Navigation3d.tsx with no hint strip: the view cube, Home,
// and the Fit label, which it reads even though the phone shows no Fit button).
export const VIEWER_LABELS = ['office.scene3d.cube.', 'office.scene3d.home', 'office.scene3d.fit'] as const;

export function fieldPackMessages(language: Language): Readonly<Partial<Record<MessageKey, Message>>> {
  const office: Readonly<Record<string, Message | undefined>> = catalogFor('office', 'en');
  const out: Record<string, Message> = {};
  for (const key of Object.keys(office)) {
    const value = office[key];
    if (value !== undefined && VIEWER_LABELS.some((p) => key.startsWith(p))) out[key] = value;
  }
  return Object.freeze({ ...out, ...withoutEventNames(catalogFor('field', language)) });
}
