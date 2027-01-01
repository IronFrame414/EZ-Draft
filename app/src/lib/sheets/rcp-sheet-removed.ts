// EZD-3090a (spec "Out of scope": the reflected ceiling plan; audit decision 2 "Sheet set: no reflected ceiling plan";
// AC-EZD-3090a-1): the RCP sheet is gone from the sheet set, the preview and the PDF. A set saved before the removal
// may still name it: A-6 and its floor copies (A-6.1 ...), the old A6.0 and A6.1 read as those once parsed
// (geometry newSheetNumber). Such a set opens without it: the viewports on it, its changed-viewport marks and its
// notes (text, keynotes, callouts and clouds placed on it) are left out; every other sheet keeps its own, in order.
// A callout on another sheet that points to the old RCP sheet stays where it is (it is that sheet's note;
// vault/build/assumptions/EZD-3090a.md). Pure; no DOM.

const RCP_NUMBER = /^A-6(?:\.[1-9]\d*)?$/;

/** Whether a sheet number is the removed reflected ceiling plan sheet (A-6) or one of its floor copies (A-6.1 ...). */
export const isRemovedRcpSheet = (number: string | undefined): boolean =>
  number !== undefined && RCP_NUMBER.test(number);

type StoredSheetFields = {
  viewports?: readonly { sheet: string }[] | null;
  viewportSheets?: readonly string[] | null;
  annotations?: readonly { sheet: string }[] | null;
};

/**
 * A saved set without its RCP sheet: its viewports, changed-viewport marks and notes are dropped; every other sheet's
 * keep their order and ids. The same object when the set holds nothing on the RCP sheet; null stays null.
 */
export function withoutRcpSheet<T extends StoredSheetFields>(data: T): T {
  const on = (x: { sheet: string }) => isRemovedRcpSheet(x.sheet);
  const held =
    (data.viewports ?? []).some(on) ||
    (data.viewportSheets ?? []).some(isRemovedRcpSheet) ||
    (data.annotations ?? []).some(on);
  if (!held) return data;
  const out = { ...data };
  if (data.viewports) out.viewports = data.viewports.filter((v) => !on(v)) as T['viewports'];
  if (data.viewportSheets)
    out.viewportSheets = data.viewportSheets.filter((s) => !isRemovedRcpSheet(s)) as T['viewportSheets'];
  if (data.annotations) out.annotations = data.annotations.filter((a) => !on(a)) as T['annotations'];
  return out;
}
