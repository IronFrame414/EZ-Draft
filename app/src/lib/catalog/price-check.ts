// EZD-1608 (S09 Controls "Refresh prices", "Price snapshot indicator"; States "Price refresh results pending review";
// Validation "Refresh: shows 'price changed' and 'discontinued' before update"; vault/build/assumptions/EZD-1608.md
// Settled rows): the shapes the browser reads from GET /api/projects/[id]/price-snapshots. Browser and server; no zod.
// Money keys are present only for the member's switches: unit costs with See company costs, sell prices with See sell
// prices (13b R2). A check's old values are the item's cost and sell now; its new values are what Accept would write.

// The ai_read purpose of one price check (EZD-021 T19: named from lib outside server/ai and server/jobs).
export const CATALOG_CHECK_PRICE_PURPOSE = 'catalog.check_price';

export type PriceSnapshot = {
  itemId: string;
  capturedAt: string;
  unitCost?: number | null;
  sellPrice?: number | null;
};

export type PriceCheck = {
  id: string;
  itemId: string;
  // The item's name, so a Refresh all list reads on its own.
  name: string;
  // A new price was read (its values are shown only with a money switch).
  priceChanged: boolean;
  discontinued: boolean;
  createdAt: string;
  oldUnitCost?: number | null;
  newUnitCost?: number | null;
  oldSellPrice?: number | null;
  newSellPrice?: number | null;
};

export type PriceSnapshots = { snapshots: PriceSnapshot[]; checks: PriceCheck[] };

// The job's output: no money (architecture AI "No dollar cost and no money in job rows").
export type PriceCheckOutput = { itemId: string; outcome: 'changed' | 'unchanged' };

/** S09 Decision 4: sell = cost × (1 + markup / 100), in dollars, rounded half up to the cent. */
export function sellFrom(cost: number, markupPct: number): number {
  const cents = Math.round(cost * 100);
  return Math.floor((cents * (100 + markupPct)) / 100 + 0.5 + 1e-9) / 100;
}
