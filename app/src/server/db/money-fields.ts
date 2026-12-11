// EZD-133 Step 1 (vault/plans/EZD-133.md): the money field registry. Each entry is a database column that holds
// a company cost or a sell price (03 rule 2; R26 R2; Q-0507). `responseKeys` lists the response keys that differ
// from the column after normalising (lower case, `_` and `-` dropped). Every ticket that adds a money column adds
// its entry here; the money route and page tests read this list.
import type { PermissionKey } from '../../lib/permissions/catalog';

export type MoneyClass = 'company_cost' | 'sell_price';

export type MoneyField = {
  schema: 'public' | 'private';
  table: string;
  column: string;
  moneyClass: MoneyClass;
  responseKeys: readonly string[];
  source: string;
};

export const MONEY_FIELDS: readonly MoneyField[] = [
  // EZD-401 (03c catalog_item; S09 Permissions: cost with See company costs; sell price and markup with See
  // sell prices).
  {
    schema: 'public',
    table: 'catalog_item',
    column: 'unit_cost',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-401; 03c catalog_item; S09 Permissions',
  },
  {
    schema: 'public',
    table: 'catalog_item',
    column: 'sell_price',
    moneyClass: 'sell_price',
    responseKeys: [],
    source: 'EZD-401; 03c catalog_item; S09 Permissions',
  },
  {
    schema: 'public',
    table: 'catalog_item',
    column: 'markup_pct',
    moneyClass: 'sell_price',
    responseKeys: [],
    source: 'EZD-401; 03c catalog_item; S09 Permissions',
  },
  // EZD-1617 (S15e Pricing "Default markup % ... Hidden without See sell prices"; 13b R2; assumptions EZD-1617 Settled
  // "Where the category markup lives"): the category's default markup; the response key is markupPct.
  {
    schema: 'public',
    table: 'catalog_category',
    column: 'markup_pct',
    moneyClass: 'sell_price',
    responseKeys: [],
    source: 'EZD-1617; S15e Pricing; 13b R2',
  },
  // EZD-1102 (S15f; 13b R2: render cost and allowance dollars are See company costs).
  {
    schema: 'public',
    table: 'render_tier_model',
    column: 'cost_usd_per_render',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-1102; S15f Tiers; 13b R2',
  },
  {
    schema: 'public',
    table: 'render_allowance',
    column: 'amount_usd',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-1102; 03d render_allowance; 13b R2',
  },
  {
    schema: 'public',
    table: 'render_allowance',
    column: 'balance_usd',
    moneyClass: 'company_cost',
    // EZD-1117: "Allowance left" on the Render screens.
    responseKeys: ['allowanceLeftUsd'],
    source: 'EZD-1102; 03d render_allowance; 13b R2',
  },
  {
    schema: 'public',
    table: 'render_allowance',
    column: 'refill_amount_usd',
    moneyClass: 'company_cost',
    // EZD-1117: each refill in the S15f refill history.
    responseKeys: ['refillUsd'],
    source: 'EZD-1102; 03d render_allowance; 13b R2',
  },
  // EZD-1009 (03c design_option internal_cost_lines; 13b R2: option cost lines are See company costs).
  {
    schema: 'public',
    table: 'design_option_cost_line',
    column: 'unit_cost',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-1009; 03c design_option; 13b R2',
  },
  // EZD-417 (03c selection_offer price_deltas; S04b "Price hidden without See sell prices"; 13b R2 "edge-profile price
  // differences" are See sell prices). The routes name each rate ratePerLf.
  {
    schema: 'public',
    table: 'selection_offer',
    column: 'price_deltas',
    moneyClass: 'sell_price',
    responseKeys: ['ratePerLf'],
    source: 'EZD-417; 03c selection_offer; S04b Permissions; 13b R2',
  },
  // EZD-1603 (S09 Decision 4 "AI reads the page price into Cost"; assumptions EZD-1603 Settled "Where the read result
  // goes"). GET /api/catalog/read-link names it pageCost.
  {
    schema: 'public',
    table: 'catalog_read',
    column: 'page_cost',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-1603; S09 Decision 4; 13b R2',
  },
  // EZD-1608 (03c project_price_snapshot; vault/build/assumptions/EZD-1608.md Settled "project_price_snapshot columns",
  // "Pending results and Accept / Reject"). GET /api/projects/[id]/price-snapshots names a check's item cost and read
  // price oldUnitCost and newUnitCost, and its sell before and after newSellPrice and oldSellPrice.
  {
    schema: 'public',
    table: 'project_price_snapshot',
    column: 'unit_cost',
    moneyClass: 'company_cost',
    responseKeys: ['oldUnitCost'],
    source: 'EZD-1608; 03c project_price_snapshot; S09 Permissions; 13b R2',
  },
  {
    schema: 'public',
    table: 'project_price_snapshot',
    column: 'sell_price',
    moneyClass: 'sell_price',
    responseKeys: ['oldSellPrice', 'newSellPrice'],
    source: 'EZD-1608; 03c project_price_snapshot; S09 Permissions; 13b R2',
  },
  {
    schema: 'public',
    table: 'catalog_price_check',
    column: 'read_unit_cost',
    moneyClass: 'company_cost',
    responseKeys: ['newUnitCost'],
    source: 'EZD-1608; S09 Controls "Refresh prices"; 13b R2',
  },
  // EZD-1101 (03c render cost_usd; 03b rule 2; 13b R2 "render cost" is See company costs; assumptions EZD-1101 Settled
  // "cost_usd is a money field"). EZD-1111: the Render view route and page send it as costUsd, gated.
  {
    schema: 'public',
    table: 'render',
    column: 'cost_usd',
    moneyClass: 'company_cost',
    // EZD-1117: S15f "This period" sums it per tier. EZD-1104a: the worker card's Cloud fallback sums it.
    responseKeys: ['costUsd', 'spentUsd', 'cloudUsd'],
    source: 'EZD-1101; 03c render; 13b R2',
  },
  // EZD-1117 (vault/build/assumptions/EZD-1117.md Settled "When spend is charged": the tier's price taken at request).
  {
    schema: 'public',
    table: 'render',
    column: 'price_usd',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-1117; R24 #18; 13b R2',
  },
  // EZD-1714 (Q-0372 "provider cost is shown only to the operator"): the credit record's real cost; no member read, no
  // response key.
  {
    schema: 'public',
    table: 'render_credit',
    column: 'cost_usd',
    moneyClass: 'company_cost',
    responseKeys: [],
    source: 'EZD-1714; Q-0372; 13b R2',
  },
  // EZD-1714: an extra render's dollars ($1 a credit), what the company pays; Settings and the renders route name the
  // month's sum extraUsd (with See company costs only).
  {
    schema: 'public',
    table: 'render_credit',
    column: 'extra_usd',
    moneyClass: 'company_cost',
    responseKeys: ['extraUsd'],
    source: 'EZD-1714; Q-0372; 13b R2',
  },
  // EZD-1618 (Q-0793; 13b R2 "allowance amounts" are See sell prices; assumptions EZD-1618 Settled "Allowance budgets").
  // GET and PUT /api/projects/[id]/allowance-budgets name it budgetAmount. Not `amount`: the page scan matches the bare
  // word, which other pages print (assumptions EZD-1618 Open).
  {
    schema: 'public',
    table: 'allowance_budget',
    column: 'budget_amount',
    moneyClass: 'sell_price',
    responseKeys: [],
    source: 'EZD-1618; Q-0793; 13b R2',
  },
];

export const MONEY_PERMISSIONS: Readonly<Record<MoneyClass, PermissionKey>> = {
  company_cost: 'see_company_costs',
  sell_price: 'see_sell_prices',
};

const MONEY_CLASS_ORDER: readonly MoneyClass[] = ['company_cost', 'sell_price'];

// The money classes whose permission is not in `permissions`, company_cost first (Decided D8).
export function deniedMoneyClasses(permissions: ReadonlySet<PermissionKey>): MoneyClass[] {
  return MONEY_CLASS_ORDER.filter((moneyClass) => !permissions.has(MONEY_PERMISSIONS[moneyClass]));
}
