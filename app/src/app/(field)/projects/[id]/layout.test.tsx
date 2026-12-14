// EZD-2158: the field project layout answers "not found" before the loading screen is sent, so the HTTP answer of a
// field route a member may not open stays 404 (EZD-1404 "a project the crew member is not listed on is not found";
// AC-EZD-2144-2). Expected values: the field pages' own first two checks (S17 Field pack: a well-formed id, View
// projects on this project), which this layout repeats; a member who passes them gets the page below unchanged.
import { afterEach, describe, expect, it, vi } from 'vitest';

const ID = '11111111-1111-4111-8111-111111111111';
const NOT_FOUND = new Error('NEXT_NOT_FOUND');

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw NOT_FOUND;
  },
}));
vi.mock('../../../../server/auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'crew@example.com' }),
}));
vi.mock('../../../../server/permissions', () => ({ can: vi.fn(), getPermissionContext: vi.fn() }));

import { can, getPermissionContext } from '../../../../server/permissions';
import Layout from './layout';

const CTX = { appUserId: 'u1' } as never;
const open = (id: string) => Layout({ children: 'the page', params: Promise.resolve({ id }) });

describe('EZD-2158 field project layout', () => {
  afterEach(() => vi.clearAllMocks());

  it('a malformed project id is not found, without a permission read', async () => {
    await expect(open('not-an-id')).rejects.toBe(NOT_FOUND);
    expect(getPermissionContext).not.toHaveBeenCalled();
  });

  it('a member with no active membership is not found', async () => {
    vi.mocked(getPermissionContext).mockResolvedValue(null);
    await expect(open(ID)).rejects.toBe(NOT_FOUND);
  });

  it('a member without View projects on this project is not found', async () => {
    vi.mocked(getPermissionContext).mockResolvedValue(CTX);
    vi.mocked(can).mockReturnValue(false);
    await expect(open(ID)).rejects.toBe(NOT_FOUND);
    expect(can).toHaveBeenCalledWith(CTX, 'view_projects', { projectId: ID });
  });

  it('a member with View projects on this project gets the page below', async () => {
    vi.mocked(getPermissionContext).mockResolvedValue(CTX);
    vi.mocked(can).mockReturnValue(true);
    await expect(open(ID)).resolves.toBe('the page');
  });
});
