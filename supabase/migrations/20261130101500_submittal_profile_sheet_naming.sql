-- EZD-727 (08 Department submittal rules, Boca Raton "names by sheet number (A-101)"; S15c File naming pattern;
-- vault/build/assumptions/EZD-727.md): a naming template may name files by the sheet number alone. The template must
-- hold {address} or {sheet}; a file of more than one sheet still gets the address (the export adds it). The rest of
-- the check (1 to 200 characters) is unchanged. No new table or policy.
alter table public.submittal_profile drop constraint submittal_profile_naming_template_check;
alter table public.submittal_profile add constraint submittal_profile_naming_template_check
  check (
    length(naming_template) between 1 and 200
    and (position('{address}' in naming_template) > 0 or position('{sheet}' in naming_template) > 0)
  );
