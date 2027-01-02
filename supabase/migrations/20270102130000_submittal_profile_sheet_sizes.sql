-- EZD-2245 (spec additions 2026-12-19-model-2-5d-build-spec.md "Scale and paper": "Paper sizes: 11x17 by default,
-- 24x36 as an option"; audit decision 4 "Lift the forced 24x36 on permit sets" and Spec Q1 "Three sizes: 8 1/2 x 11
-- (letter), 11x17 (default), 24x36"; AC-EZD-2245-1, AC-EZD-2245-2): a submittal profile's sheet size takes letter,
-- 11x17 or 24x36, the same values as a sheet set's size (packages/geometry/src/schema/sheet-set.ts SHEET_SIZES), and
-- a profile made from the table default (the seeded company default, a first profile) is 11x17.
--
-- Every stored profile keeps its size: no row is updated. Row security is unchanged: no policy, grant or function
-- is touched (update_submittal_profile already accepts sheet_size and turns a failed check into 22023). A project's
-- sheet size lives in its sheet sets and is not read or written here (AC-EZD-2245-3).
alter table public.submittal_profile drop constraint submittal_profile_sheet_size_check;
alter table public.submittal_profile
  add constraint submittal_profile_sheet_size_check check (sheet_size in ('8.5x11', '11x17', '24x36'));
alter table public.submittal_profile alter column sheet_size set default '11x17';
