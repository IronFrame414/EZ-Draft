# Assumptions: EZD-708a

Choices the spec, decisions and mockups did not settle, and user-visible text not on a mockup (CLAUDE.md rules 1 and 6). Add new rows at the end of the Open table. `node vault/tools/assumptions-index.mjs` rebuilds vault/build/assumptions.md and vault/build/wording-for-josh.md from these files.

## Settled

Recorded up to 2026-11-23, when Josh approved every "Wording for Josh" row (Q-0803), or confirmed by Josh on vault/build/wording-for-josh.md since.

| Ticket | Question or text | Choice made | Source |
| --- | --- | --- | --- |
| EZD-708a | Wording for Josh: fixture schedule table on A6.0 (English only, S13 Decision 7) | Title "FIXTURE SCHEDULE"; headings "TYPE", "DESCRIPTION", "LUMENS", "CCT", "TRIM", "CATALOG", "QTY"; descriptions "Recessed light", "Ceiling fan"; untagged row type "—"; catalog cell "Linked"; color temperature as "3000K"; overflow title "FIXTURE SCHEDULE (N MORE NOT SHOWN)" | S05 Data shown; EZD-508 left panel wording |

## Open

| Ticket | Question or text | Choice made | Source |
| --- | --- | --- | --- |
| EZD-708a | What A6.0 draws | Each plan viewport on A6.0 (and A6.1 ... for further floors) draws the same RCP list the Ceiling surface shows: walls, rooms, ceiling devices, registers, ridges, beams, framing, ACT grids and troffers, switching zones, soffits/trays/coffers and height tags, in the viewport's view. The preview and the PDF use the same list (R7). Height notes and circuits are left off (they belong to E1.0) | S05 Purpose "produce the reflected ceiling plan (RCP) for the permit set (sheet A6.0)"; phase-07 EZD-708a |
| EZD-708a | Which HVAC objects are ceiling items on the RCP and A6.0 | Supply and return registers (hvac kinds supply, return), the same set the fan clearance check counts; air handlers and condensers stay floor items. This also shows registers on the editor's Ceiling surface. Exhaust fans do not exist yet (the HVAC tool, EZD-512, is not built), so none print; when EZD-512 adds the kind it should join RCP_HVAC_KINDS | Q-0780; S05 Controls "HVAC diffuser or return"; geometry fan-clearance CEILING_HVAC_KINDS |
| EZD-708a | "A supply diffuser placed on the RCP" before the RCP has an HVAC tool | A supply register on the floor, however it was placed (existing details tool EZD-229, mechanical layout EZD-731), is on the RCP and prints on A6.0 | Q-0780; EZD-512 not built |
| EZD-708a | Where the fixture schedule prints on A6.0 | A table at the bottom left of the drawing area (as the cabinet schedule on A4.0), the RCP viewports above it, each A6.x listing its own floor's fixtures. No table when the floor has no fixtures. The table takes at most a third of the drawing area's height; rows that do not fit are counted in the title rather than continued on another sheet | S05 Data shown "on sheet also lumens, color temperature, trim, catalog link"; EZD-707 cabinet schedule precedent |
| EZD-708a | The catalog link column on paper | The sheet worker and the PDF job do not read catalog items, so the column prints "Linked" when the fixture type links a catalog item and is blank otherwise; printing the item's name or model needs a catalog read and is left for a later ticket | S05 Data shown "catalog link"; ticket ACs do not name it |
| EZD-708a | Where the RCP drawing code runs for sheets | The RCP list and the device marks are editor code (they reuse the plan's text constants, which bring a few three classes), so the sheet worker and the PDF export job load them by import() from the lazy module app/src/lazy/rcp-sheet only when an RCP viewport is drawn (EZD-020 import boundaries, rule 11); the fixture schedule rows and the RCP object kinds moved to lib/sheets so the Sheets screen and the table need no editor code | CLAUDE.md rule 11; docs/architecture.md Lazy modules |
| EZD-708a | Which ceiling checks colour A6.0 | The sheet draws the RCP with the default checks (no fan blade clearance, half-tile ACT minimum), not the company Defaults the editor reads, so a fan the editor flags for clearance prints plain; the code check and issue checklist still list it. Reading the Defaults into the sheet worker and PDF job is left for a later ticket | S05 Validation; EZD-515, EZD-511 |
| EZD-708a | A6.0's symbol key | A6.0 keys only what the RCP draws (walls, access panels, ceiling devices, supply and return registers, beams), not the floor's doors, windows or wall devices | 09h "each set shows only the symbols and abbreviations used"; S13 Board "SYMBOLS USED ON THIS SHEET" |
| EZD-708a | A6.0 with every viewport removed | No RCP and no fixture schedule, in the preview and the PDF alike | R7; EZD-703 viewports |
