// EZD-3130 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and size are pulled from
// the product page where the page allows it, else entered by hand"; AC-EZD-3130-1, -2; vault/build/assumptions/
// EZD-3130.md): what a finished Read puts in a selection form. Only the values the page gave are written: the name,
// and the width and height as feet and inches to 1/16" (the forms' own text, product-image-form.ts); a value the page
// did not give leaves its field as it was, so it stays empty for the user to type. The link check before a read is
// the forms' own (http or https, no spaces). Zod-free: the inspector's lazy chunk stays light.
import { formatLength } from '@ezdraft/geometry';
import { SELECTION_LINK_MAX } from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import type { LinkReadFill } from './link-read-client';

const LINK = /^https?:\/\/\S+$/;

/** The form text the read fills: only the keys the page gave. */
export type ReadFillText = { name?: string; width?: string; height?: string };

export function readFillText(read: LinkReadFill): ReadFillText {
  const out: ReadFillText = {};
  if (read.name !== null) out.name = read.name;
  if (read.width !== null) out.width = formatLength(read.width, 16);
  if (read.height !== null) out.height = formatLength(read.height, 16);
  return out;
}

/** Why the typed link cannot be read, or null: empty, too long, or not an http or https address. */
export function readLinkError(link: string): MessageKey | null {
  const t = link.trim();
  if (t === '') return 'office.inspector.selections.link_read.link_required';
  if (t.length > SELECTION_LINK_MAX)
    return 'office.inspector.selections.product_image.error.too_long';
  if (!LINK.test(t)) return 'office.inspector.selections.product_image.error.link';
  return null;
}

/** The link check on Save: empty is allowed (the link is optional), else as readLinkError. */
export function savedLinkError(link: string): MessageKey | null {
  return link.trim() === '' ? null : readLinkError(link);
}
