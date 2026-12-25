-- EZD-3130 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and size are pulled from
-- the product page where the page allows it, else entered by hand"; ticket: "The link is stored on the selection";
-- AC-EZD-3130-1, -3; vault/build/assumptions/EZD-3130.md): a tile or plank and a stone or slab selection may keep the
-- supplier link it was read from, as a product image already does. material_selection_data_check is remade with one
-- more allowed key, `link`, on those two kinds: absent, null, or an http or https address of at most 2048 characters
-- with no spaces (the product image rule). Absent stays allowed, so the rows and fixtures saved before keep passing.
-- Every other kind's rule is unchanged, and keys outside each list are still refused, so no cost or price can ride in
-- `data`. No table, column, policy or grant changes; RLS is as before (CLAUDE.md rule 4: nothing new to isolate).

alter table public.material_selection drop constraint material_selection_data_check;

alter table public.material_selection add
  constraint material_selection_data_check check (
    jsonb_typeof(data) = 'object'
    and case kind
      when 'color' then
        (data - array['brand', 'code', 'hex', 'sheen']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'brand')
          when 'null' then true
          when 'string' then char_length(data ->> 'brand') between 1 and 120 and data ->> 'brand' = btrim(data ->> 'brand')
          else false end
        and case jsonb_typeof(data -> 'code')
          when 'null' then true
          when 'string' then char_length(data ->> 'code') between 1 and 120 and data ->> 'code' = btrim(data ->> 'code')
          else false end
        and case jsonb_typeof(data -> 'hex')
          when 'string' then (data ->> 'hex') ~ '^#[0-9A-Fa-f]{6}$'
          else false end
        and case jsonb_typeof(data -> 'sheen')
          when 'null' then true
          when 'string' then (data ->> 'sheen') in ('flat', 'matte', 'eggshell', 'satin', 'semi_gloss', 'gloss')
          else false end
      when 'product_image' then
        (data - array['imagePath', 'width', 'height', 'productName', 'link']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'imagePath')
          when 'null' then true
          when 'string' then char_length(data ->> 'imagePath') <= 1024
            and starts_with(data ->> 'imagePath', tenant_id::text || '/')
            and strpos(data ->> 'imagePath', '..') = 0
          else false end
        and case when jsonb_typeof(data -> 'width') = 'number' then (data ->> 'width')::numeric > 0 else false end
        and case when jsonb_typeof(data -> 'height') = 'number' then (data ->> 'height')::numeric > 0 else false end
        and case jsonb_typeof(data -> 'productName')
          when 'null' then true
          when 'string' then char_length(data ->> 'productName') between 1 and 200
            and data ->> 'productName' = btrim(data ->> 'productName')
          else false end
        and case jsonb_typeof(data -> 'link')
          when 'null' then true
          when 'string' then char_length(data ->> 'link') <= 2048 and (data ->> 'link') ~ '^https?://[^[:space:]]+$'
          else false end
      when 'tile_plank' then
        (data - array['imagePath', 'width', 'length', 'pattern', 'groutWidth', 'groutColor', 'link']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'imagePath')
          when 'null' then true
          when 'string' then char_length(data ->> 'imagePath') <= 1024
            and starts_with(data ->> 'imagePath', tenant_id::text || '/')
            and strpos(data ->> 'imagePath', '..') = 0
          else false end
        and case when jsonb_typeof(data -> 'width') = 'number' then (data ->> 'width')::numeric > 0 else false end
        and case when jsonb_typeof(data -> 'length') = 'number' then (data ->> 'length')::numeric > 0 else false end
        and case jsonb_typeof(data -> 'pattern')
          when 'string' then (data ->> 'pattern') in ('stack', 'offset', 'herringbone', 'diagonal')
          else false end
        and case when jsonb_typeof(data -> 'groutWidth') = 'number' then (data ->> 'groutWidth')::numeric >= 0
          else false end
        and case jsonb_typeof(data -> 'groutColor')
          when 'string' then (data ->> 'groutColor') ~ '^#[0-9A-Fa-f]{6}$'
          else false end
        and case coalesce(jsonb_typeof(data -> 'link'), 'null')
          when 'null' then true
          when 'string' then char_length(data ->> 'link') <= 2048 and (data ->> 'link') ~ '^https?://[^[:space:]]+$'
          else false end
      when 'stone_slab' then
        (data - array['imagePath', 'width', 'height', 'vein', 'link']) = '{}'::jsonb
        and case jsonb_typeof(data -> 'imagePath')
          when 'null' then true
          when 'string' then char_length(data ->> 'imagePath') <= 1024
            and starts_with(data ->> 'imagePath', tenant_id::text || '/')
            and strpos(data ->> 'imagePath', '..') = 0
          else false end
        and case when jsonb_typeof(data -> 'width') = 'number' then (data ->> 'width')::numeric > 0 else false end
        and case when jsonb_typeof(data -> 'height') = 'number' then (data ->> 'height')::numeric > 0 else false end
        and case jsonb_typeof(data -> 'vein')
          when 'string' then (data ->> 'vein') in ('horizontal', 'vertical')
          else false end
        and case coalesce(jsonb_typeof(data -> 'link'), 'null')
          when 'null' then true
          when 'string' then char_length(data ->> 'link') <= 2048 and (data ->> 'link') ~ '^https?://[^[:space:]]+$'
          else false end
      else false
    end
  )
;
