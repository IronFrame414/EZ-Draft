-- EZD-516 (05-screens.md Q-0768 "Catalog gets a tenth group, Trim and beams, at the end of the list. Faux beam
-- finishes pick from it (EZD-516 adds the group); crown and trim items go there too"; S05 Controls "Beam finish
-- (client selection): Opens catalog picker filtered to beam finishes"; AC-EZD-516-1): catalog_item.category takes
-- 'trim_beams'. Only the check changes: the table's RLS policies (20261118120000) are untouched, so a company still
-- sees and changes only its own rows (proved for the new group in catalog-trim-beams.db.test.ts).
alter table public.catalog_item drop constraint catalog_item_category_check;
alter table public.catalog_item add constraint catalog_item_category_check
  check (category in ('cabinets', 'countertops', 'tile', 'plumbing_fixtures', 'lighting',
    'appliances', 'hardware', 'paint', 'windows_doors', 'trim_beams'));
