// EZD-2181 (audit 2026-12-17 N15 "A6.0 draws the RCP with the default ceiling checks, not the company Defaults";
// vault/build/assumptions/EZD-708a.md "Which ceiling checks colour A6.0", replaced in vault/build/assumptions/EZD-2181.md):
// the ceiling checks the RCP sheet colours its items by, read from the project's effective Defaults as the editor's
// Ceiling surface reads them (EZD-515 "Fan blade clearance", null while Not set: no fan check; EZD-511 "ACT minimum
// border", a share of the tile, half a tile while not set). Plain JSON, so it travels to the sheet worker. No DOM.
export type SheetRcpChecks = { fanClearance: number | null; actMinShare: number };

export const DEFAULT_RCP_CHECKS: SheetRcpChecks = { fanClearance: null, actMinShare: 1 / 2 };

/** EZD-515: the "Fan blade clearance" in inches; null while Not set. */
export const fanClearanceOf = (d: Readonly<Record<string, unknown>>): number | null =>
  typeof d['fan_blade_clearance'] === 'number' ? d['fan_blade_clearance'] : null;

/** EZD-511: the "ACT minimum border" as a share of the tile; half a tile while not read. */
export const actMinShareOf = (d: Readonly<Record<string, unknown>>): number => {
  const v = d['act_min_border'];
  return v === '1/4' ? 1 / 4 : v === '1/3' ? 1 / 3 : 1 / 2;
};

export const rcpChecksOf = (d: Readonly<Record<string, unknown>>): SheetRcpChecks => ({
  fanClearance: fanClearanceOf(d),
  actMinShare: actMinShareOf(d),
});

export function isSheetRcpChecks(v: unknown): v is SheetRcpChecks {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Partial<SheetRcpChecks>;
  const fan = c.fanClearance;
  return (
    (fan === null || (typeof fan === 'number' && Number.isFinite(fan))) &&
    typeof c.actMinShare === 'number' &&
    c.actMinShare > 0 &&
    c.actMinShare <= 1
  );
}
