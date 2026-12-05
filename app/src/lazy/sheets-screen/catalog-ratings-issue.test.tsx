// EZD-1602 (S09:54 "load calc reads ratings from catalog specs first, then standard defaults";
// vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602" (b); assumptions EZD-607 "Rating order"):
// the Sheets screen's issue checklist load calc and the load calc stored with the issued set rate a fixture placed
// from the catalog from its item, before the company default. The house is catalog-loads.test.ts's: the 09a worked
// example with a drawn dishwasher linked to an item rated 120 V x 10 A = 1,200 VA, so the total is 09a's 35,868 VA
// (149.5 A on the 200 A service). With only the 1,500 VA company default (120 V x 12.5 A) it would be 36,093 VA;
// with neither, the calc error.
import { describe, expect, it, vi } from 'vitest';
import { electricalObjects, PANEL_A } from '../../editor/electrical/test-fixture';
import { uid } from '../../editor/tools/test-utils/fixtures';
import { APPLIANCE_RATINGS_URL } from '../../lib/appliance-ratings/defaults-source';
import { CATALOG_SPECS_URL } from '../../lib/catalog/catalog-specs';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { issueChecklist, type IssueFacts } from '../../lib/sheets/issue-checklist';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000001602';
const ITEM = 'a0000000-0000-4000-8000-000000000001';
const DW = uid(990);

const calc = {
  method: 'standard',
  floorAreaSqFt: 2450,
  smallApplianceCircuits: 2,
  laundryCircuits: 1,
  loads: [
    { id: 'disp', name: 'Disposal', kind: 'fixed_appliance', va: 960, motor: true },
    { id: 'mw', name: 'Microwave', kind: 'fixed_appliance', va: 1500 },
    { id: 'wh', name: 'Water heater', kind: 'fixed_appliance', va: 4500 },
    { id: 'dry', name: 'Dryer', kind: 'dryer', va: 4000 },
    { id: 'rng', name: 'Range', kind: 'range', va: 12000 },
    { id: 'heat', name: 'Heat strips', kind: 'heating', va: 9600 },
    { id: 'ac', name: 'A/C', kind: 'cooling', va: 4200, motor: true },
  ],
  overrides: {},
};

function house(): Map<string, ObjectValue> {
  const objects = new Map<string, ObjectValue>(
    [...electricalObjects()].filter(([, v]) => v.type !== 'room'),
  );
  const panel = structuredClone(objects.get(PANEL_A)!);
  const attrs = (panel.data as { attributes: Record<string, unknown> }).attributes;
  attrs.serviceSize = 200;
  attrs.loadCalc = calc;
  objects.set(PANEL_A, panel);
  objects.set(DW, {
    type: 'fixture',
    schemaVersion: 7,
    data: {
      geometry: { center: { x: 40, y: 12 }, axis: { x: 1, y: 0 } },
      status: 'new',
      level: (panel.data as { level: string }).level,
      attributes: { kind: 'dishwasher', width: 24, depth: 24, catalogItemId: ITEM },
    },
  });
  return objects;
}

const sheets = defaultSheetSet([]);
const permit: SheetSetSummary = {
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets,
};
const facts: IssueFacts = {
  sheets: sheets.map((s) => s.number),
  titleBlockMissing: [],
  codeCheck: { state: 'run', at: '2026-11-26T15:41:00Z', open: 0, accepted: 0 },
  orphans: [],
  loadCalc: null,
  engineerLettersMissing: 0,
  rendersAwaiting: 0,
};

// `rows`: the company's appliance rating rows; `specs`: the catalog items' install specs.
function stubApi(rows: unknown[], specs: Record<string, unknown>) {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/code-check?checklist=1'))
      return json({ facts: { ...facts, edition: 'fbc9_nec2023' }, checklist: issueChecklist(facts) });
    if (url === APPLIANCE_RATINGS_URL) return json({ rows });
    if (url === CATALOG_SPECS_URL) return json({ specs });
    if (url.endsWith('/sheet-sets')) return json({ sets: [permit] });
    if (url.endsWith('/issue') && init?.method === 'POST') return json({ revNo: 0, jobId: null }, 201);
    if (url.endsWith('/issue')) return json({ revisions: [], nextRev: 0, canIssue: true });
    return new Response('{}', { status: 404 });
  });
}

async function open(rows: unknown[], specs: Record<string, unknown>) {
  const fetchFn = stubApi(rows, specs);
  const screen = createSheetsScreen(PROJECT, fetchFn);
  const objects = house();
  screen.setModel({ getState: () => ({ objects }), subscribe: () => () => {} });
  await screen.load();
  await screen.reloadChecklist();
  return { screen, fetchFn };
}
const loadCalcRow = (screen: ReturnType<typeof createSheetsScreen>) =>
  screen.get().checklist?.rows.find((r) => r.id === 'load_calc');

const DISHWASHER_DEFAULT = [{ applianceType: 'dishwasher', name: 'Dishwasher', volts: 120, amps: 12.5 }];
const RATED = { [ITEM]: { volts: 120, amps: 10 } };

describe('EZD-1602 Sheets load calc rates a catalog-placed fixture from its item', () => {
  it('the permit set holds E2.0 (the issue stores the load calc with it)', () => {
    expect(sheets.map((s) => s.number)).toContain('E2.0');
  });

  it('checklist: with no company default the item alone rates the dishwasher and the row passes', async () => {
    const { screen, fetchFn } = await open([], RATED);
    expect(fetchFn).toHaveBeenCalledWith(CATALOG_SPECS_URL, expect.anything());
    expect(loadCalcRow(screen)).toMatchObject({
      status: 'pass',
      detail: { state: 'done', service: 200 },
    });
    screen.dispose();
  });

  it('checklist: with neither an item rating nor a default the calc is an error, as before', async () => {
    const { screen } = await open([], {});
    expect(loadCalcRow(screen)?.status).not.toBe('pass');
    screen.dispose();
  });

  it("issue: the stored calc uses the item's 1,200 VA before the 1,500 VA default: 35,868 VA, 149.5 A", async () => {
    const { screen, fetchFn } = await open(DISHWASHER_DEFAULT, RATED);
    await screen.issue();
    const post = fetchFn.mock.calls.find(([, init]) => init?.method === 'POST');
    const body = JSON.parse(String(post?.[1]?.body)) as {
      electrical?: { results: Record<string, unknown> };
    };
    expect(body.electrical?.results).toMatchObject({ ok: true, totalVa: 35868, amps: 149.5 });
    screen.dispose();
  });

  it('issue: an item with no rating leaves the company default: 36,093 VA', async () => {
    const { screen, fetchFn } = await open(DISHWASHER_DEFAULT, {});
    await screen.issue();
    const post = fetchFn.mock.calls.find(([, init]) => init?.method === 'POST');
    const body = JSON.parse(String(post?.[1]?.body)) as {
      electrical?: { results: Record<string, unknown> };
    };
    expect(body.electrical?.results).toMatchObject({ ok: true, totalVa: 36093 });
    screen.dispose();
  });
});
