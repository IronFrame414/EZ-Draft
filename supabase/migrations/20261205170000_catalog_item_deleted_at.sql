-- EZD-1607 (S09 Decision 8 "Item detail uses the Add product card layout, filled in, with Refresh prices and Delete (Edit
-- catalog)"; vault/build/assumptions/EZD-1607.md Settled "Deleting an item that is placed or snapshotted": "Delete hides
-- the item: a new `deleted_at` column on catalog_item. Deleted items are not listed, searched or placed; their placed
-- objects and price snapshots keep working"): Delete is an update that sets deleted_at, so the row stays readable by id
-- (placed objects, snapshots, PDF material names) and the existing update policy (EZD-1606) covers it. No delete policy:
-- members never remove catalog rows. The list reads (GET /api/catalog) leave deleted rows out.
alter table public.catalog_item add column deleted_at timestamptz;
