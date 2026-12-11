// EZD-1709b (AC-EZD-1709b-1): one case per States row of the editor tabs S03 Plan, S05 RCP, S06 Electrical, S07 3D,
// S08 Render setup, S08b Render view, S10 Detail, S11 Reference, S12 Supplier markup, S13 Sheets and S19 Takeoff
// (vault/build/assumptions/EZD-1709b.md Settled "Which tabs"), each expecting the decided and built result. Untagged,
// so desktop 1600 x 1000. Every case makes its own company (never tenant 1) and members.
//
// The cases live in one table per group of screens (app/e2e/screen-states-editor-tabs/*.ts); each test is titled
// "<screen> · <row>", the row being the States bullet's opening words. Expected values: the States rows; Q-0214
// (empty line, failed load inline with Retry, controls hidden not greyed, common.no_access); Q-0501 (office offline
// banner wording); Q-0372 and the Settled "Allowance used up" row (tenant 1 never limited by credits); the wording
// rows of the tickets that built each screen; the Open rows of vault/build/assumptions/EZD-1709b.md.
import { test } from '../test-harness/e2e/test';
import { cases as electrical3dTakeoff } from './screen-states-editor-tabs/electrical-3d-takeoff';
import { cases as planRcpDetail } from './screen-states-editor-tabs/plan-rcp-detail';
import { cases as referenceSupplierSheets } from './screen-states-editor-tabs/reference-supplier-sheets';
import { cases as render } from './screen-states-editor-tabs/render';
import { cleanUp, register } from './screen-states-editor-tabs/shared';

test.describe('EZD-1709b screen states: editor tabs', () => {
  test.afterAll(cleanUp);
  register([...planRcpDetail, ...electrical3dTakeoff, ...render, ...referenceSupplierSheets]);
});
