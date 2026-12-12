# Questions for Josh from the 2026-12-11 audits

Sources: vault/plans/audit-a11y-ipad-2026-12-11.md (A), vault/plans/audit-spec-readiness-2026-12-11.md (G, D), vault/plans/audit-security-2026-12-11.md (N). Plain fixes were queued as EZD-2088 to EZD-2136; these needed his call because they change a look, a layout, a rule or wording.

| # | Question | Recommendation |
| --- | --- | --- |
| 924 | Light grey text is hard to read (A20, the open part of 906): pale grey text has grown to 174 places. | Darken at the colour tokens, once: reading text uses slate-500, red text uses red-text, one input-outline token; pale grey kept for disabled controls only; shown on /dev/tokens; a check stops it growing back. |
| 925 | Client comment pin numbers are white on amber, 2.57:1 (A21). | Darker amber (amber-strong, 8.39:1) behind the white number. |
| 926 | The field pack on an iPad is the phone layout with a 420 px plan strip (A4). | Let the plan take the free height on an iPad. |
| 927 | Field measure on an upright iPad stacks drawing over keypad (A5). | Side by side on any iPad, from 744 px wide, either way up. |
| 928 | The offline icon explains itself only on mouse hover (A6). | A tap shows its existing label text; no new wording. |
| 929 | The editor's phone notice has no way out (A7). | Two links: "Open field pack" and "Projects". |
| 930 | The field pack plan cannot be panned, and a measure or pin cannot be placed, without a pointer (A19). | Leave for later; crews use touch. |
| 931 | The "Create change orders" permission switch gates nothing until EZ Binder is connected (G13, D1). | Remove it until EZ Binder is connected. |
| 932 | The sheet rail lacks Title block, Symbol key and Viewport (G12, D3). | Add them as drawn. |
| 933 | A member with Send to client but without See sell prices can download the Selections PDF Allowance summary page (N2). | Require See sell prices for that page. |
| 934 | Small ones (D4): winder and spiral stair symbols; the editor's initials on a locked project card; a separate Draft badge on Sheets; 351 new wording rows in vault/build/wording-for-josh.md. | Keep the straight flight; yes to initials; no Draft badge (the watermark is enough); skim the wording when convenient. |

## Answers
- Josh 2026-12-11, chat: "follow recommendation on all decisions". So 924 to 934 are all as recommended above.
