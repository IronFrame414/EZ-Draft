-- EZD-3073 (2.5D build spec "Starting a model" item 2: "The image or PDF is placed under the plan at a scale the user
-- sets from one known dimension"; audit Input table "Scanned image as an underlay ... Add image sources"): source_file
-- kind plan_image, a scanned or drawn floor plan as a JPEG or PNG, drawn under the plan as the PDF underlay is. It is
-- stored in the same private sources bucket and table, and its scale goes in scale_calibration (image pixels). Same
-- list and order as app/src/lib/storage/source-file-kinds.ts. No new table, column or policy: the existing
-- source_file policies and the sources bucket's company-folder policies apply.
alter table public.source_file drop constraint source_file_kind_check;
alter table public.source_file add constraint source_file_kind_check check (kind in (
  'polycam_dxf', 'polycam_glb', 'pdf', 'supplier_pdf', 'dxf', 'image', 'order_report', 'photo', 'panel_photo',
  'field_measure', 'engineer_letter', 'plan_image'
));
