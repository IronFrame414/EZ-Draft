// EZD-1001c (S07 Data shown "finishes as textures"; vault/build/assumptions/EZD-1001c.md Settled "Texture source":
// "catalog_item.texture_path, else thumb_path, else the generic material"; CLAUDE.md rule 4): the item detail's signed
// texture link, which the 3D scene draws, through a member's session client. A member reads links for their own
// company's item; an item with no stored images has neither link; another company reads nothing.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { loadItemDetail } from './catalog';

const NO_MONEY = { seeCosts: false, seeSell: false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1001c catalog item texture link', () => {
  let member: Session;
  let stranger: Session;
  let withImages = '';
  let plain = '';
  const uploaded: string[] = [];

  beforeAll(async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    member = await signIn((await createMember({ tenantId: tenantA, scope: 'all' })).email);
    stranger = await signIn((await createMember({ tenantId: tenantB, scope: 'all' })).email);
    // Tenant-level media, one folder per read (jobs/ai-purposes/catalog-read.ts).
    const folder = `${tenantA}/tenant/catalog/reads/${randomUUID()}`;
    const thumb = `${folder}/thumb.webp`;
    const texture = `${folder}/texture.webp`;
    for (const path of [thumb, texture]) {
      const up = await adminDb()
        .storage.from('media')
        .upload(path, new Uint8Array(16), { contentType: 'image/webp', upsert: true });
      expect(up.error).toBeNull();
      uploaded.push(path);
    }
    const rows = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, height, thumb_path, texture_path)
      values
        (${tenantA}::uuid, 'cabinets', 'Shaker base, white oak', 34.5, ${thumb}, ${texture}),
        (${tenantA}::uuid, 'cabinets', 'Plain base', null, null, null)
      returning id`;
    withImages = rows[0]!.id;
    plain = rows[1]!.id;
  }, 60000);

  afterAll(async () => {
    try {
      if (uploaded.length > 0) await adminDb().storage.from('media').remove(uploaded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('a member reads signed links to the texture and the thumbnail, and the item height', async () => {
    const item = await loadItemDetail(db(member), withImages, NO_MONEY);
    expect(item?.textureUrl).toMatch(/^http.*texture\.webp/);
    expect(item?.thumbUrl).toMatch(/^http.*thumb\.webp/);
    expect(item?.height).toBe(34.5);
  });

  it('an item with no stored images has no links', async () => {
    const item = await loadItemDetail(db(member), plain, NO_MONEY);
    expect(item).not.toBeNull();
    expect(item?.textureUrl).toBeNull();
    expect(item?.thumbUrl).toBeNull();
  });

  it('another company reads neither the item nor its links', async () => {
    expect(await loadItemDetail(db(stranger), withImages, NO_MONEY)).toBeNull();
  });
});
