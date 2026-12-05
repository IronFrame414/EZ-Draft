// EZD-2074 (AC-EZD-2074-1, AC-EZD-2074-2, AC-EZD-2074-3): the money-scan cases live one file per route in cases/, and MONEY_ROUTE_CASES is built
// from every file there. BEFORE_MOVE is the (file, method) list of MONEY_ROUTE_CASES in route-cases.ts as it stood
// just before the move (211 cases, develop at eba0fa4d1); the moved cases must still run, all of them and in that order.
// Cases added later may sit anywhere among them. Pure tests: no database, no route is called.
// AC-EZD-2074-4 (the gate passes): the gate's unit step runs this file and app/src/server/db/money-routes.test.ts, which
// calls every case against the database (C1, M1, M2); no test here stands in for the gate itself.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MONEY_CASE_FILES, MONEY_ROUTE_CASES, orderCases, type MoneyCaseFile } from './cases';
import type { MoneyCaseEntry } from './route-cases';
import { uncoveredRoutes, walkFiles } from './routes';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_SRC = path.resolve(HERE, '..', '..', 'src');
const CASES_DIR = path.join(HERE, 'cases');

const BEFORE_MOVE: readonly (readonly [string, string])[] = [
  ['app/src/app/api/health/route.ts', 'GET'],
  ['app/src/app/api/permissions/route.ts', 'GET'],
  ['app/src/app/api/profile/route.ts', 'GET'],
  ['app/src/app/api/profile/route.ts', 'PATCH'],
  ['app/src/app/api/profile/notifications/route.ts', 'GET'],
  ['app/src/app/api/profile/notifications/route.ts', 'PUT'],
  ['app/src/app/api/profile/rail-order/route.ts', 'GET'],
  ['app/src/app/api/profile/rail-order/route.ts', 'PUT'],
  ['app/src/app/api/realtime/token/route.ts', 'GET'],
  ['app/src/app/api/dev/notifications/route.ts', 'POST'],
  ['app/src/app/api/notifications/route.ts', 'GET'],
  ['app/src/app/api/notifications/[id]/open/route.ts', 'POST'],
  ['app/src/app/api/notifications/read-all/route.ts', 'POST'],
  ['app/src/app/api/dev/jobs/route.ts', 'POST'],
  ['app/src/app/api/jobs/[id]/route.ts', 'GET'],
  ['app/src/app/api/jobs/sweep/route.ts', 'GET'],
  ['app/src/app/api/monitoring/route.ts', 'POST'],
  ['app/src/app/api/dev/storage/route.ts', 'POST'],
  ['app/src/app/api/dev/storage/[id]/complete/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/source-files/route.ts', 'POST'],
  ['app/src/app/api/source-files/[id]/complete/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/imports/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/exports/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/exports/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/issue/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/issue/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/source-files/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/references/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/references/[refId]/files/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/references/[refId]/alignment/route.ts', 'PUT'],
  ['app/src/app/api/projects/[id]/markups/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/markups/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/markups/[markupId]/route.ts', 'DELETE'],
  ['app/src/app/api/projects/[id]/markups/[markupId]/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/supplier-tags/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/supplier-tags/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/supplier-tags/[tagId]/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/supplier-tags/lock/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/references/[refId]/versions/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/references/[refId]/diff/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/references/[refId]/diff/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/references/[refId]/decision/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/supplier-files/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/supplier-files/route.ts', 'POST'],
  ['app/src/app/api/supplier-files/[id]/complete/route.ts', 'POST'],
  ['app/src/app/api/source-files/[id]/scale/route.ts', 'POST'],
  ['app/src/app/api/source-files/[id]/scale/route.ts', 'GET'],
  ['app/src/app/api/source-files/[id]/link/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/source-files/[fileId]/layers/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/imports/[jobId]/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/imports/[jobId]/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/imports/[jobId]/finish/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/imports/[jobId]/cancel/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/imports/[jobId]/retry/route.ts', 'POST'],
  ['app/src/app/api/dev/permissions/projects/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/dev/model/[id]/route.ts', 'GET'],
  ['app/src/app/api/settings/customers/route.ts', 'GET'],
  ['app/src/app/api/settings/customers/route.ts', 'POST'],
  ['app/src/app/api/settings/customers/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/catalog/route.ts', 'GET'],
  ['app/src/app/api/catalog/route.ts', 'GET'],
  ['app/src/app/api/catalog/route.ts', 'POST'],
  ['app/src/app/api/catalog/[id]/route.ts', 'GET'],
  ['app/src/app/api/catalog/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/catalog/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/catalog/[id]/refresh/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/price-snapshots/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/price-snapshots/refresh/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/price-snapshots/checks/[checkId]/route.ts', 'PATCH'],
  ['app/src/app/api/catalog/read-link/route.ts', 'POST'],
  ['app/src/app/api/catalog/read-link/route.ts', 'GET'],
  ['app/src/app/api/catalog/read-link/route.ts', 'DELETE'],
  ['app/src/app/api/catalog/read-text/route.ts', 'POST'],
  ['app/src/app/api/catalog/read-screenshot/route.ts', 'POST'],
  ['app/src/app/api/settings/libraries/route.ts', 'GET'],
  ['app/src/app/api/settings/libraries/route.ts', 'POST'],
  ['app/src/app/api/settings/libraries/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/settings/libraries/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/settings/libraries/usage/route.ts', 'GET'],
  ['app/src/app/api/settings/libraries/details/route.ts', 'GET'],
  ['app/src/app/api/settings/libraries/details/route.ts', 'POST'],
  ['app/src/app/api/settings/libraries/details/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/settings/libraries/details/[id]/route.ts', 'GET'],
  ['app/src/app/api/settings/libraries/details/[id]/route.ts', 'PUT'],
  ['app/src/app/api/settings/libraries/details/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/settings/sheet-presets/route.ts', 'GET'],
  ['app/src/app/api/settings/sheet-presets/route.ts', 'POST'],
  ['app/src/app/api/settings/sheet-presets/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/settings/sheet-presets/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/projects/[id]/submittal-profile/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/submittal-profile/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/sheet-sets/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/details/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/details/library/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/details/library/[libraryId]/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/notes/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/field-pack/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/code-check/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/code-check/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/code-check/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/field-measure/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/field-measure/route.ts', 'PUT'],
  ['app/src/app/api/projects/[id]/field-measure/reopen/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/field-measure/request/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/field-measure/request/route.ts', 'DELETE'],
  ['app/src/app/api/projects/[id]/field-actions/photo/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/field-actions/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/field-tasks/[taskId]/route.ts', 'PATCH'],
  ['app/src/app/api/saved-groups/route.ts', 'GET'],
  ['app/src/app/api/saved-groups/route.ts', 'POST'],
  ['app/src/app/api/settings/system-status/route.ts', 'GET'],
  ['app/src/app/api/settings/users/route.ts', 'GET'],
  ['app/src/app/api/settings/roles/route.ts', 'GET'],
  ['app/src/app/api/settings/roles/route.ts', 'POST'],
  ['app/src/app/api/settings/roles/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/settings/roles/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/settings/users/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/settings/users/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/settings/users/[id]/deactivate/route.ts', 'POST'],
  ['app/src/app/api/settings/users/[id]/reactivate/route.ts', 'POST'],
  ['app/src/app/api/settings/users/[id]/password/route.ts', 'POST'],
  ['app/src/app/api/settings/users/[id]/scope/route.ts', 'GET'],
  ['app/src/app/api/settings/users/[id]/scope/route.ts', 'PUT'],
  ['app/src/app/api/settings/users/projects/route.ts', 'GET'],
  ['app/src/app/api/projects/foremen/route.ts', 'GET'],
  ['app/src/app/api/settings/users/invites/route.ts', 'POST'],
  ['app/src/app/api/settings/users/invites/[id]/route.ts', 'GET'],
  ['app/src/app/api/settings/users/invites/[id]/route.ts', 'DELETE'],
  ['app/src/app/api/settings/users/invites/[id]/resend/route.ts', 'POST'],
  ['app/src/app/api/settings/defaults/route.ts', 'GET'],
  ['app/src/app/api/settings/defaults/route.ts', 'PATCH'],
  ['app/src/app/api/settings/code-edition/route.ts', 'GET'],
  ['app/src/app/api/settings/code-edition/route.ts', 'PATCH'],
  ['app/src/app/api/settings/appliance-ratings/route.ts', 'GET'],
  ['app/src/app/api/settings/appliance-ratings/route.ts', 'PUT'],
  ['app/src/app/api/settings/title-block/route.ts', 'GET'],
  ['app/src/app/api/settings/title-block/route.ts', 'PATCH'],
  ['app/src/app/api/settings/render-models/route.ts', 'GET'],
  ['app/src/app/api/settings/render-models/route.ts', 'PATCH'],
  ['app/src/app/api/settings/company/route.ts', 'PATCH'],
  ['app/src/app/api/onboarding/route.ts', 'POST'],
  ['app/src/app/api/settings/billing/route.ts', 'GET'],
  ['app/src/app/api/settings/billing/checkout/route.ts', 'POST'],
  ['app/src/app/api/settings/billing/portal/route.ts', 'POST'],
  ['app/src/app/api/billing/stripe-webhook/route.ts', 'POST'],
  ['app/src/app/api/settings/company/logo/check/route.ts', 'POST'],
  ['app/src/app/api/settings/company/logo/route.ts', 'POST'],
  ['app/src/app/dev/captcha/stub/route.ts', 'GET'],
  ['app/src/app/dev/cloud-check/read/route.ts', 'GET'],
  ['app/src/app/dev/benchmark-plan/reference/[file]/route.ts', 'GET'],
  ['app/src/app/dev/sw-offline/worker/route.ts', 'GET'],
  ['app/src/app/api/profile/ai-key/route.ts', 'POST'],
  ['app/src/app/api/profile/ai-key/route.ts', 'DELETE'],
  ['app/src/app/api/projects/[id]/assistant/route.ts', 'POST'],
  ['app/src/app/api/profile/password/route.ts', 'POST'],
  ['app/src/app/api/projects/route.ts', 'GET'],
  ['app/src/app/api/projects/route.ts', 'POST'],
  ['app/src/app/api/projects/counts/route.ts', 'GET'],
  ['app/src/app/api/projects/recent/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/objects/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/checkpoints/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/versions/[versionId]/thumbnail/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/versions/[versionId]/thumbnail/complete/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/thumbnail/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/send-recipient/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/sends/route.ts', 'POST'],
  ['app/src/app/api/share-links/resolve/route.ts', 'POST'],
  ['app/src/app/api/c/[token]/route.ts', 'GET'],
  ['app/src/app/api/c/[token]/selections/route.ts', 'POST'],
  ['app/src/app/api/c/[token]/verify-email/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/selections/route.ts', 'GET'],
  ['app/src/app/api/c/[token]/sheets/route.ts', 'GET'],
  ['app/src/app/api/share-links/route.ts', 'GET'],
  ['app/src/app/api/share-links/[id]/renew/route.ts', 'POST'],
  ['app/src/app/api/share-links/[id]/revoke/route.ts', 'POST'],
  ['app/src/app/api/edge-profiles/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/edge-offer/route.ts', 'PUT'],
  ['app/src/app/api/projects/[id]/edge-offer/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/versions/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/versions/[versionId]/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/versions/[versionId]/snapshot/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/versions/[versionId]/revert/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/versions/cleanup/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/versions/cleanup/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/plan-scale/route.ts', 'PUT'],
  ['app/src/app/api/projects/[id]/panel-sheet/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/phase-default/route.ts', 'PUT'],
  ['app/src/app/api/projects/[id]/property-record/route.ts', 'PUT'],
  ['app/src/app/api/projects/[id]/property-record/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/panel-read/route.ts', 'POST'],
  ['app/src/app/api/property-records/read/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/defaults/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/settings/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/settings/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/route.ts', 'PATCH'],
  ['app/src/app/api/projects/[id]/delete/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/model/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/people/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/review/route.ts', 'GET'],
  ['app/src/app/api/benchmark/project/route.ts', 'POST'],
  ['app/src/app/api/benchmark/runs/route.ts', 'GET'],
  ['app/src/app/api/benchmark/runs/route.ts', 'POST'],
  ['app/src/app/api/sync-conflicts/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/sync-conflicts/route.ts', 'POST'],
  ['app/src/app/api/sync-conflicts/[conflictId]/route.ts', 'DELETE'],
  ['app/src/app/api/projects/[id]/lock/route.ts', 'GET'],
  ['app/src/app/api/projects/[id]/lock/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/lock/request/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/lock/request/route.ts', 'DELETE'],
  ['app/src/app/api/projects/[id]/lock/respond/route.ts', 'POST'],
  ['app/src/app/api/projects/[id]/lock/release/route.ts', 'POST'],];

const key = (c: { file: string; method: string }) => `${c.method} ${c.file}`;

const entry = (file: string, order: number, method: 'GET' | 'POST' = 'GET'): MoneyCaseEntry => ({
  order,
  file,
  method,
  load: async () => ({}),
  request: async () => ({ request: new Request('http://localhost/x') }),
  expectStatus: 200,
});

describe('EZD-2074 money route cases, one file per route', () => {
  it('AC-EZD-2074-2 runs every case of the list before the move, in the same order; there were 211', () => {
    expect(BEFORE_MOVE.length).toBe(211);
    const before = new Set(BEFORE_MOVE.map(([file, method]) => `${method} ${file}`));
    const moved = MONEY_ROUTE_CASES.filter((c) => before.has(key(c))).map((c) => [c.file, c.method]);
    expect(moved).toEqual(BEFORE_MOVE.map(([file, method]) => [file, method]));
  });

  it('AC-EZD-2074-1 every .ts file in cases/ is loaded, except index.ts', () => {
    const onDisk = walkFiles(CASES_DIR)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map((f) => `./${path.relative(CASES_DIR, f).split(path.sep).join('/')}`)
      .filter((f) => f !== './index.ts')
      .sort();
    expect(MONEY_CASE_FILES.map((f) => f.path)).toEqual(onDisk);
    expect(readdirSync(CASES_DIR)).toContain('index.ts');
  });

  it('AC-EZD-2074-1 each case file holds the cases of the one route its path names', () => {
    const wrong: string[] = [];
    for (const f of MONEY_CASE_FILES) {
      const route = `app/src/app/${f.path.replace(/^\.\//, '').replace(/\.ts$/, '')}/route.ts`;
      if (f.cases.length === 0) wrong.push(`${f.path}: no cases`);
      for (const c of f.cases) {
        if (c.file !== route) wrong.push(`${f.path}: ${c.method} ${c.file}`);
        if (!Number.isFinite(c.order)) wrong.push(`${f.path}: ${c.method} has no order`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('AC-EZD-2074-2 uncoveredRoutes still names a route method that has no case', () => {
    const health = 'app/src/app/api/health/route.ts';
    const result = uncoveredRoutes(
      APP_SRC,
      MONEY_ROUTE_CASES.filter((c) => c.file !== health),
    );
    expect(result.missing).toEqual([{ file: health, method: 'GET' }]);
    expect(result.stale).toEqual([]);
  });

  it('AC-EZD-2074-1 orders cases by order, then case file path, then place in the file', () => {
    const files: MoneyCaseFile[] = [
      { path: './api/b.ts', cases: [entry('b', 20, 'POST'), entry('b', 10)] },
      { path: './api/a.ts', cases: [entry('a', 20), entry('a', 5, 'POST')] },
      { path: './api/c.ts', cases: [entry('c', 20, 'POST'), entry('c', 20)] },
    ];
    expect(orderCases(files).map((c) => `${c.file} ${c.method}`)).toEqual([
      'a POST',
      'b GET',
      'a GET',
      'b POST',
      'c POST',
      'c GET',
    ]);
  });

  it('AC-EZD-2074-3 route-cases.ts and money-routes.test.ts hold no case, so a route ticket edits neither', () => {
    const routeCases = readFileSync(path.join(HERE, 'route-cases.ts'), 'utf8');
    const routesTest = readFileSync(path.join(APP_SRC, 'server', 'db', 'money-routes.test.ts'), 'utf8');
    expect(routeCases).not.toMatch(/MONEY_ROUTE_CASES\s*[:=]/);
    expect(routeCases).not.toMatch(/\bimport\(/);
    expect(routeCases).not.toMatch(/route\.ts`,|\/route'/);
    expect(routesTest).not.toMatch(/\/route'\)|route\.ts`,/);
    expect(routesTest).toContain("from '../../../test-harness/money/cases'");
  });

  it('AC-EZD-2074-3 the route-cases.ts note, the architecture doc and the plan template say where a case goes', () => {
    const repo = path.resolve(APP_SRC, '..', '..');
    const note = readFileSync(path.join(HERE, 'route-cases.ts'), 'utf8').split('\nimport ')[0].replace(/\n\/\/ /g, ' ');
    expect(note).toContain('one file per route in cases/');
    expect(note).toContain("A new route's ticket adds its own case file there");
    expect(note).toContain('does not edit this file or app/src/server/db/money-routes.test.ts');
    for (const doc of ['docs/architecture.md', 'vault/plans/TEMPLATE.md']) {
      const line = readFileSync(path.join(repo, doc), 'utf8')
        .split('\n')
        .find((l) => l.includes('EZD-2074'));
      expect(line, doc).toBeDefined();
      expect(line, doc).toContain('app/test-harness/money/cases/<route folder below app/src/app>.ts');
      expect(line, doc).toContain('route-cases.ts');
      expect(line, doc).toContain('money-routes.test.ts');
    }
  });
});
