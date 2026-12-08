// EZD-721 (AC-EZD-721-1 "Users without Export see no export entries"): the editor page gives the Export menu
// `canExport` only when the member holds Export for this project, from the permission read it already makes; without
// Export, outside a listed member's projects, with no member or a failed read, the prop is absent.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('../../../../server/auth/session', () => ({
  requireSession: vi.fn(async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' })),
}));
vi.mock('../../../../editor/ProjectEditor', () => ({ ProjectEditor: vi.fn(() => null) }));
vi.mock('../../../../server/auth/supabase-server', () => ({ createSessionClient: vi.fn(() => ({})) }));
vi.mock('../../../../server/imports/project-mesh', () => ({ projectMeshUrl: vi.fn(async () => null) }));
vi.mock('../../../../server/profile/rail-order', () => ({ loadRailOrder: vi.fn(async () => []) }));
vi.mock('../../../../server/field-measure/review-redirect', () => ({ fieldMeasureReviewJob: vi.fn(async () => null) }));
vi.mock('../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));
vi.mock('../../../../server/settings/shell-data', () => ({ settingsPermissionContext: vi.fn() }));

import { ProjectEditor } from '../../../../editor/ProjectEditor';
import type { PermissionContext } from '../../../../server/permissions/context';
import type { PermissionKey } from '../../../../lib/permissions/catalog';
import { settingsPermissionContext } from '../../../../server/settings/shell-data';
import EditorPage from './page';

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const member = (permissions: PermissionKey[], listed?: string[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: listed === undefined ? 'all' : 'listed',
  permissions: new Set(permissions),
  listedProjectIds: new Set(listed ?? []),
});

async function propsWith(ctx: PermissionContext | null | 'failed') {
  vi.mocked(settingsPermissionContext).mockResolvedValueOnce(ctx as never);
  vi.mocked(ProjectEditor).mockClear();
  renderToStaticMarkup((await EditorPage({ params: Promise.resolve({ id: ID }) })) as ReactElement);
  return vi.mocked(ProjectEditor).mock.calls[0]![0] as Record<string, unknown>;
}

afterEach(() => {
  vi.mocked(settingsPermissionContext).mockReset();
});

describe('EZD-721 editor page Export permission', () => {
  it('gives canExport to a member with Export for this project', async () => {
    expect((await propsWith(member(['view_projects', 'export']))).canExport).toBe(true);
    expect((await propsWith(member(['view_projects', 'export'], [ID]))).canExport).toBe(true);
  });

  it('gives no canExport without Export, outside a listed member projects, with no member or a failed read', async () => {
    expect('canExport' in (await propsWith(member(['view_projects', 'send_to_client'])))).toBe(false);
    expect('canExport' in (await propsWith(member(['view_projects', 'export'], [OTHER])))).toBe(false);
    expect('canExport' in (await propsWith(null))).toBe(false);
    expect('canExport' in (await propsWith('failed'))).toBe(false);
  });
});

// EZD-1613 (S19 Permissions "Unit costs and totals: See company costs"; 13b R2; assumptions EZD-1613 Settled "Unit
// cost and Cost columns"): the Takeoff screen's cost columns follow `canSeeCosts`, given only with the switch.
describe('EZD-1613 editor page See company costs', () => {
  it('gives canSeeCosts only to a member with See company costs', async () => {
    expect((await propsWith(member(['view_projects', 'see_company_costs']))).canSeeCosts).toBe(true);
    expect('canSeeCosts' in (await propsWith(member(['view_projects', 'see_sell_prices'])))).toBe(false);
    expect('canSeeCosts' in (await propsWith(null))).toBe(false);
    expect('canSeeCosts' in (await propsWith('failed'))).toBe(false);
  });
});
