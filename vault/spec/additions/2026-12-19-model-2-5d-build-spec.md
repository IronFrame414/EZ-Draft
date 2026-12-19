# EZ Draft 2.5D model build spec

Dec 19, 2026 · Josh. Filed here as Josh pasted it on 2026-12-19; wording unchanged, only laid out as Markdown. Not yet indexed in `vault/spec/INDEX.md` and not yet turned into tickets. Audit: `vault/spec/additions/2026-12-19-model-2-5d-audit.md`. Josh's answers after the audit override this text where they differ; they are in the audit's "Decisions after the audit" table (first: walls keep the inside-face line, not the centerline).

## Purpose and scope

EZ Draft keeps one 2.5D model per project. Every plan sheet, elevation, 3D view, render and takeoff quantity is generated from that model and nothing is drawn separately.

- 2.5D: walls are drawn in plan and given heights. Openings have head and sill heights. Every object has a plan position, a rotation, a height above the floor and a size. There is no free-form 3D modeling.
- In scope: the model, input and editing, generated plan sheets and elevations, 3D views, renders, takeoff, code-check data, selections and materials, and the render worker.
- How to use this spec: it describes the target system on its own terms. A separate session audits it against the current EZ Draft build and turns the differences into tickets.
- Reference prototype: EZ Draft 2.5D model prototype, approved Dec 19, 2026. It is a demo; this spec governs where they differ.
- Units: the model stores inches. The UI shows feet and inches to 1/8". AFF means above finished floor.

## Decisions

All decisions below are Josh's, from the Dec 19, 2026 interview.

| Area | Decision |
| --- | --- |
| Model | One 2.5D model is the source of truth for all outputs |
| Model source | Draw the layout in EZ Draft, or import a scanned or hand-drawn layout; the system builds the model and the user sets wall heights. A Polycam scan as the starting model comes later |
| Plan sheets | Flatten every item tagged for the sheet, at any height. No cut-height logic |
| Sheet set | Floor plan, demo, electrical and lighting, plumbing, cabinets. No reflected ceiling plan and no mechanical sheet |
| Base drawing | Walls, doors and windows print gray on discipline sheets |
| Stacked items | Symbols at the same plan spot are offset automatically on flattened sheets |
| Shared objects | An object on several sheets shows its own symbol on each |
| Heights on plans | Mounting heights never print on plan sheets; inspectors don't need them |
| Elevations | Show height dimensions |
| Layers | Views can show all layers or any combination |
| Device placement | Final: in 3D, plan and elevation. Elevation placement first |
| Mounting heights | Editable defaults per device type |
| Code checks | Run live from model positions and heights |
| Ceilings | Flat, soffit, tray and vaulted |
| Cabinets | Standard configurations with editable sizes |
| Base cabinet height | A cabinet added to a wall takes that wall's base height; the user can override per cabinet |
| Wall cabinet height | Wall cabinets on a wall align by their tops; the user can edit or override |
| Islands and peninsulas | Their own height group |
| Line drawings | Plans, elevations and 3D linework are generated locally on the user's device |
| Photoreal renders | Blender, running in the background on a render worker; the user never opens Blender |
| Render location | The Mac first, for testing; a cloud worker later |
| AI images | Not used for client renders, because generated images lose accuracy |
| Selections | Cover every surface; colors and real product images |
| Wall zones | A wall face splits into zones, each with its own selection |
| Tile and plank selections | Built from one tile or plank image plus size, pattern, and grout width and color |
| Selection image sources | Supplier links, uploaded photos and an EZ Draft catalog |
| Takeoff | The prototype quantities, plus building materials |
| Reuse | Use existing open-source tools wherever they fit instead of building from scratch |
| UI | Must match the approved UI in the repo |

## Model data

The model is one JSON document per project version. It stores only what the user entered. Sheets, takeoff, code results and 3D meshes are derived from it every time and never stored. All lengths are in inches, and every record has a stable id.

### Project and levels

| Field | Type | Notes |
| --- | --- | --- |
| schemaVersion | integer | Bumped on any breaking change; a migration step is required |
| levels | Level[] | One level in the first release; the structure allows more |
| level.elevation | inches | Finished floor height relative to level 1 |
| level.defaultWallHeight | inches | Default 96 |
| defaults.mounting | map | Mounting height per device type (see Geometry rules) |
| defaults.islandBaseHeight | inches | Default 34 1/2 |

### Wall

| Field | Type | Notes |
| --- | --- | --- |
| a, b | point | Centerline endpoints in plan |
| thickness | inches | Default 4 1/2 |
| height | inches | Per wall; defaults from the level |
| phase | existing, new, demo | Drives the floor plan, demo plan and takeoff |
| cabinetHeights.base | inches | Box height of base cabinets on this wall; default 34 1/2 |
| cabinetHeights.wallTop | inches | Top of wall cabinets on this wall; default 84 |
| faces.inside / faces.outside | Face | Holds surface zones (see Selections) |

### Opening

| Field | Type | Notes |
| --- | --- | --- |
| wallId | id | Host wall |
| kind | door, window, cased opening | |
| center | inches | Along the wall from endpoint a |
| width, height | inches | Rough or unit size; label which on the sheet |
| sill | inches | Windows; 0 for doors |
| swing / hand | enum | Doors: which side and which jamb |
| phase | existing, new, demo | |

### Cabinet

| Field | Type | Notes |
| --- | --- | --- |
| catalogCode | string | For example B24, SB36, W3030, T2484, REF36 |
| group | base, wall, tall, appliance | From the catalog |
| host | wall id, island run id or peninsula run id | |
| offset | inches | Start along the host wall from endpoint a |
| position, rotation | point, degrees | Island and peninsula cabinets |
| width, depth, boxHeight | inches | From the catalog; editable |
| heightOverride | inches or empty | Base: its own height instead of the wall's. Wall: its own top instead of the wall's |
| fillers, end panels | list | Width and side |
| counter | boolean | From the catalog; counter thickness default 1 1/2 |

### Island or peninsula run

| Field | Type | Notes |
| --- | --- | --- |
| baseHeight | inches | Shared by every cabinet in the run unless overridden |
| overhang | inches per side | Counter overhang for seating |
| attachedWallId | id or empty | Peninsulas only |

### Device and fixture

| Field | Type | Notes |
| --- | --- | --- |
| type | catalog type | Receptacle, GFCI, dedicated, switch, 3-way, dimmer, sconce, recessed, pendant, ceiling fixture, fan, ice maker box, sink, toilet, tub, shower, and others from the catalog |
| discipline | electrical, lighting, plumbing | Decides which sheets show it |
| host | wall id, ceiling or floor | |
| offset, height | inches | Wall-hosted: along the wall and center height AFF |
| position | point | Ceiling and floor items |
| circuit | id or empty | Ties to the load calc and panel schedule |
| sourceCabinetId | id or empty | Set when an appliance or cabinet creates the item |

### Ceiling

| Field | Type | Notes |
| --- | --- | --- |
| roomId | id | |
| kind | flat, soffit, tray, vaulted | |
| height | inches | Flat height |
| soffits | list | Outline, drop height |
| tray | object | Inset, step height |
| vault | object | Ridge line, low and high heights |

### Room

Rooms are detected from closed wall loops; the user names them. A room stores its name, ceiling, and floor surface selection. Its area is always computed.

### Catalog item

Each catalog item carries everything every view needs:

- 3D shape: a box with parameters, or a mesh file
- Plan symbol for each sheet it appears on
- Elevation symbol
- Default size and mounting height
- Discipline and layer
- Electrical data (VA, voltage, dedicated circuit), plumbing data (fixture units, supply and drain sizes)
- Takeoff items it adds
- Items it creates on other sheets (a dishwasher adds a dedicated circuit and a supply and drain)

## Geometry and height rules

These rules turn stored values into positions. Every view and the takeoff use the same functions, so no view can disagree with another.

### Walls

- Each wall has a direction u from a to b and an inside normal n, pointing toward the room it bounds. For a wall between two rooms, each face belongs to the room on its side.
- An end that meets another wall is a corner. The inside length runs from thickness/2 past a corner end to thickness/2 before the other.
- An offset along a wall is measured from endpoint a on the centerline. The UI shows it as "from wall start" on the inside face.
- Changing a wall's length moves endpoint b, and every wall endpoint joined to b moves with it.

### Elevation orientation

- An elevation is viewed from inside the room, facing the wall.
- Elevation x runs left to right for that viewer. If the wall's direction points to the viewer's left, offsets are mirrored.

### Cabinet heights

1. Base cabinet on a wall: box height = the wall's base height unless the cabinet has an override. Bottom is at 0.
2. Island or peninsula base cabinet: box height = the run's base height unless overridden.
3. Wall cabinet: top = the wall's wall-cabinet top unless overridden. Bottom = top minus box height.
4. Tall cabinet: bottom at 0, height from the cabinet.
5. Editing a base or wall cabinet's height without an override edits the wall's (or run's) value, so every cabinet on that wall moves together.
6. Counter top = base box height + counter thickness. The counter runs over every cabinet whose catalog item has a counter, with the overhang from the run.
7. Toe kick defaults to 4" high and 3" deep.

### Cabinet placement on a wall

- A cabinet keeps clear of others in the same zone. The floor zone holds base cabinets, tall cabinets and appliance spaces. The upper zone holds wall cabinets and tall cabinets taller than the upper zone's bottom.
- Placement snaps to a neighbor's edge or the wall's inside end within 8".
- If the spot overlaps, the cabinet moves to the nearest free side. If none fits, it is refused with a message.
- Corner conflicts between runs on two walls are flagged, not blocked.

### Device mounting defaults (editable)

| Type | Default height to center |
| --- | --- |
| Receptacle | 16" AFF |
| Receptacle over a counter | Counter top + 6" (42" at a 36" counter), and type becomes GFCI |
| Switch, 3-way, dimmer | 48" AFF |
| Dedicated receptacle | 48" AFF |
| Wall sconce | 66" AFF |
| Ice maker box | 12" AFF |

The over-counter rule applies when a receptacle's offset falls within a counter run on the same wall. Changing a counter height later does not move receptacles. Instead, a code check flags any receptacle now outside the rule.

### Stacked symbols on flattened sheets

1. For each wall, collect the wall-hosted symbols shown on that sheet, sorted by offset.
2. Keep a minimum spacing of 10" in plan between symbol centers. A symbol closer than that to the previous one moves along the wall.
3. A moved symbol gets a leader line from its true location.
4. The model never changes; only the sheet's drawing moves.

### Rooms and areas

- A room is a closed loop of walls. Demo walls count toward the loop until the demo is applied.
- Inside area = centerline area − perimeter × thickness/2 + corners × (thickness/2)². This is exact for rectangles; other shapes use polygon offsetting from the geometry library.
- Open plans: a room boundary can be closed with a non-wall room line the user draws.

## Input and editing

The user builds the model in Plan, Elevation or 3D. Every edit changes the model, and every view updates from it.

### Starting a model

1. Draw in EZ Draft. The Wall tool places corner points by clicking. Typing a length (for example 12'6, 150 or 34 1/2) and pressing Enter sets the segment exactly along the cursor's direction. Clicking the first point closes the room; Esc ends the chain.
2. Import a scanned or hand-drawn layout. The image or PDF is placed under the plan at a scale the user sets from one known dimension. Walls are traced over it with the Wall tool, or detected automatically and then confirmed. The user then sets wall heights.
3. Polycam scan (later): the scan's walls, openings and heights become the starting model.

### Snapping

- 1" grid, wall endpoints within 6", and angles within 8° of 0, 90, 180 and 270 degrees.
- Cabinet edges, wall inside ends and opening edges, as in Geometry rules.
- Holding a modifier key turns snapping off.

### Tools by view

| View | Tools |
| --- | --- |
| Plan | Select, Wall, Door, Window, Cabinet, Ceiling light, Floor and ceiling items, Room line, Dimension |
| Elevation | Select, Electrical, Wall lights, Plumbing, Cabinet |
| 3D | Select, and place on a face: click a wall face to place a device at its default height, then drag on the face |

### Placement behavior

- Door or window: clicking a wall centers the opening at the click, clamped to the wall, and refused if it overlaps another opening.
- Cabinet: pick from the catalog, then click near a wall to add it to that wall's run. Base cabinets clicked in open floor start or join an island run.
- Device in elevation: clicking the wall places the item at the click's offset and its default height, not the click's height. It is then dragged to adjust offset and height in 1" steps.
- Ceiling item: clicking in plan places it at the room's ceiling height.

### Editing

- Clicking selects; the inspector shows editable fields for the selection.
- Dragging moves along the host (cabinets and openings along their wall, devices on the wall face, island cabinets and ceiling items freely).
- Deleting a wall deletes the openings, cabinets and devices it hosts; the user is warned with the count first.
- Undo and redo cover every model change, including drags as one step. Ctrl+Z and Ctrl+Shift+Z, with Cmd on a Mac.
- Shortcuts: V select, W wall, D door, N window, C cabinet, L light, E electrical, Delete removes, Esc cancels.

### Inspector fields

| Selection | Fields |
| --- | --- |
| Wall | Inside length, height, thickness, phase, base cabinet height, wall cabinet top, open elevation |
| Opening | Type, width, height, sill, center from wall start, swing |
| Cabinet | Type, width, depth, height (labeled as the wall's or this cabinet's), custom height checkbox, position, rotate (islands) |
| Device | Type, height to center, from wall start, circuit |
| Nothing selected | Default mounting heights, island height, model counts, room area |

## Generated views

Every view is a function of the model plus the view's settings. No view keeps its own copy of any geometry.

### Layers

| Layer | Contents |
| --- | --- |
| Walls | Existing and new walls |
| Demo | Walls, openings and items marked demo |
| Doors and windows | Openings |
| Base cabinets | Base cabinets, island and peninsula runs, base appliances, counters |
| Wall cabinets | Wall cabinets |
| Tall cabinets | Tall cabinets and appliance spaces |
| Electrical | Receptacles, switches, dedicated circuits, appliance connections |
| Lighting | Ceiling and wall lights, fans |
| Plumbing | Fixtures, supplies and drains, ice maker boxes |
| Dimensions | Plan and elevation dimensions |

Working views (Plan, Elevation, 3D) can show all layers or any combination. Each sheet has a fixed set, plus one custom sheet that uses the current combination.

### Working plan

- Top-down view of everything on the visible layers, at any height.
- Walls are colored by phase: existing dark gray, new in the accent color, demo as a dashed red outline.
- Wall cabinets draw dashed over base cabinets. Tall cabinets and appliance spaces draw with an X.
- Stacked symbols are offset with leaders, the same as on sheets.
- Room name and area appear at the room's center.

### Flattened plan sheets

- Each sheet lists which layers are visible and which of them print dark; visible layers that aren't dark print gray.
- Walls, doors and windows print gray on every discipline sheet.
- Each catalog item draws the symbol defined for that sheet. A dishwasher is a cabinet box on the floor plan, a dedicated-circuit symbol on the electrical sheet, and a supply-and-drain tag on the plumbing sheet.
- No mounting height prints on a plan sheet.
- No text states who supplies a material. Sheets list only the material or spec.

### Elevations

- One per wall face, viewed from inside the room. A wall picker and previous and next buttons switch walls.
- Shows the wall outline, floor line, openings, cabinets with doors, drawers and toe kick, counters, and devices at true height.
- Dimensions:
  - Wall height
  - Base cabinet height and counter height
  - Wall cabinet height and top
  - Height to center of each device
  - Overall inside length
- Ceiling outline follows the ceiling type: soffits, trays and vaults show at their heights.

### 3D view

- Two styles: line drawing (white faces with edges, hidden edges removed) for building, and shaded gray for checking massing.
- Orbit, zoom and pan. Clicking an item selects it, and the inspector opens.
- Demo items are hidden; 3D shows the proposed condition.
- Placing devices on wall faces in 3D (see Input and editing).
- Selections and colors show only when the user turns on finishes.

### Lighting placement

With no reflected ceiling plan, lights and fans appear on the electrical and lighting sheet. Ceiling types still drive the elevations, 3D and renders.

## Sheets and export

The sheet set is generated from the model each time it is opened or exported. A change in Plan or Elevation shows on every sheet immediately.

| Sheet | Title | Visible layers | Printed dark |
| --- | --- | --- | --- |
| A1 | Floor plan | Walls (existing and new), openings, all cabinets, dimensions | All of them; new walls hatched |
| D1 | Demolition plan | Existing walls, demo items, openings | Demo items, dashed and tagged |
| E1 | Electrical and lighting plan | Walls, openings, cabinets, electrical, lighting | Electrical and lighting |
| P1 | Plumbing plan | Walls, openings, base and tall cabinets, plumbing | Plumbing |
| K1 | Cabinet plan | Walls, openings, all cabinets | Cabinets, with codes |
| K2 | Cabinet elevations | Every wall with cabinets | Cabinets, with height dimensions |
| X1 | Custom | The current layer combination | All visible layers |

### Every sheet carries

- Title block: company, project, address, sheet title, sheet number, scale, date, revision. Company and project come from project settings.
- Legend on discipline sheets: each symbol used on the sheet, its name and count.
- Note on sheets with offset symbols: "Symbols at the same spot are offset, with a leader to the true location."

### Scale and paper

- Plans use a standard architectural scale (1/4" = 1'-0", 3/8", 1/2") chosen as the largest that fits the drawing area. The user can override it.
- Elevations use 1/2" = 1'-0" by default.
- Paper sizes: 11x17 by default, 24x36 as an option.

### Export

- PDF with vector linework and searchable text, one page per sheet.
- A 3D line drawing can be placed on a sheet as true vector lines with hidden lines removed (see Libraries).
- Sheets export as a set or one at a time.

## Takeoff

Takeoff is computed from the model on every change and never typed in. Demo walls are excluded from new-work quantities and counted separately for demo.

### Finish and fixture quantities

| Quantity | Rule |
| --- | --- |
| Floor area | Inside area of each room |
| Flooring | Floor area less the footprint of base, tall, island and appliance-space cabinets |
| Ceiling | Floor area; vaulted ceilings use their sloped area |
| Wall area, gross | Inside length × height for each non-demo wall face |
| Openings | Width × height of each opening |
| Drywall and paint, net | Gross wall area less openings |
| Base trim | Inside lengths less door widths and floor-zone cabinet runs |
| Countertop | Length of counter-bearing cabinets; area includes the overhang |
| Backsplash | Counter length × the height from counter to wall cabinet bottom, or to a set height where there is no wall cabinet, less window area |
| Cabinets | Count by code, with where each sits |
| Devices and connections | Count by type, including those created by appliances |
| Plumbing fixtures | Count by type |
| Demo | Demo wall length and area, demo openings and items |

### Building materials (final build)

Waste factors and spacings are editable defaults in settings.

| Material | Rule |
| --- | --- |
| Drywall sheets | Net wall area plus ceiling area, ÷ sheet area (4x8 or 4x12), plus waste (default 12%) |
| Studs | New walls: length ÷ 16" + 1, plus 2 per corner and per wall end, plus king and jack studs per opening |
| Plates | New walls: wall length × 3 (one bottom, two top) |
| Headers | One per opening in new walls, sized by opening width from a header table |
| Paint | Net wall area × coats (default 2) ÷ coverage (default 350 SF per gallon) |
| Flooring material | Flooring area plus waste by type (default 10% plank, 15% tile on a diagonal) |
| Tile | Each tiled zone's area plus waste |
| Electrical boxes | One per device by box type |
| Wire | Needs circuit routing; open question |

## Code checks

The model supplies the positions, heights and relationships that the code rule catalog needs, so Automatic rules run live as the user edits. The rule wording and numbers come only from the catalog, never from this spec.

### What the model exposes to rules

- Room type, area, ceiling height everywhere in the room, and the area under low ceilings
- Hallway and opening clear widths
- Wall-hosted device offsets and heights, and the counter runs and wall segments they sit on
- Counter run lengths, breaks (sinks, ranges, ends) and island or peninsula dimensions
- Fixture clearances measured to walls, other fixtures and cabinets
- Appliances and the circuits they create

### Examples from the catalog

| Rule | Model data used |
| --- | --- |
| R3-052 ceiling height, habitable rooms and halls | Ceiling height and soffit heights per room |
| R3-053 ceiling height, baths and laundry | Ceiling height per room |
| R3-055 ceiling over fixtures and showers | Ceiling height over each fixture's area |
| R3-095 hallway width | Clear width between finished wall faces |
| Countertop receptacle spacing and GFCI | Counter runs, receptacle offsets and types |

### Behavior

- A failing check shows a marker on the item in Plan, Elevation and 3D, and lists in the check results.
- A Needs data rule asks for the missing value in the inspector.
- Checks never move or change the model by themselves.
- Moving an item re-runs only the rules that read it.

## Selections and materials

Every visible surface in the model has a material slot, and a client selection fills it. The browser 3D view and the Blender render read the same material data, so what the client approves matches what was modeled.

### Surfaces that take a selection

- Wall face zones
- Floor of each room
- Ceiling of each room, including soffit and tray faces
- Cabinet boxes, doors and drawer fronts, end panels
- Counters and backsplash
- Fixtures, appliances, hardware, lights
- Trim: base, casing, crown

### Wall zones

- A wall face splits horizontally into bands, such as wainscot to 36", tile to 48" and paint above. It also splits by area, such as backsplash between counter and wall cabinets, or a shower tile area to a set height.
- Each zone has its own selection and its own takeoff area.
- Zones follow the model: moving a cabinet moves the backsplash zone with it.

### Selection types

| Type | Stored | How it renders |
| --- | --- | --- |
| Color | Name, brand and code, hex value, sheen | Flat color |
| Product image | Image, real width and height, product name and link | Image at true size on the surface |
| Tile or plank | One tile or plank image, size, layout pattern (stack, offset, herringbone, diagonal), grout width and color | Pattern built from the single image at true scale |
| Stone or slab | Slab image, real size, vein direction | Image at true size; the user can place where it falls |

### Sources

- Supplier links: the image and size are pulled from the product page where the page allows it, else entered by hand.
- Uploaded photos, with real size entered.
- An EZ Draft catalog the company maintains, reused across projects.

### Rules

- No selection means a standard neutral material.
- Sheets never print who supplies a material, only the material and spec.
- Selections carry into the takeoff as material lines with area or count.

## Rendering pipeline

Photoreal renders are computed by Blender's Cycles engine from the model's geometry and selections. The user stays in EZ Draft, and Blender runs with no window on a render worker.

### Flow of one render

1. In the Render view, the user picks a camera (saved views, presets, or the current 3D view) and a quality level, then presses Render.
2. EZ Draft builds a render job: the model exported as glTF, a materials file (each slot's selection, image and real size), lights from the model's light fixtures, the camera and the output size.
3. The job goes to a queue with status Queued.
4. The render worker takes the job (status Rendering), starts Blender with no window, and runs a script that builds the scene from the job, applies materials at true scale, sets lights and camera, and renders with Cycles.
5. The finished image is stored with the model version id, the camera and the settings (status Done), and appears in the project's renders.
6. A failure retries once, then shows Failed with the error.

### Render worker

- Runs on the Mac to start; Cycles uses the Mac's GPU through Metal.
- A cloud GPU worker is a configuration change later. Cost is estimated at about 1 to 5 cents per still on a rented RTX 4090. This needs a real test.
- The worker shuts down idle cloud machines after each job.
- When no worker is online, jobs wait in the queue and the UI says so.
- One pinned Blender version. Upgrades are tested on a fixed set of scenes first.

### Image rules

- No generative AI changes the image. Blender's denoiser is allowed because it removes grain without adding content.
- Every render records which model version it shows. A render from an older version is marked Out of date.
- Quality levels: Preview (low samples, small size) and Final (full samples, 1920 wide or larger).

## Libraries

Existing tools handle the generic work. Custom code is limited to the drafting rules: which items show on which sheet, the symbols, the offsets, the height rules and the dimensions. Confirm each license and that the project is still maintained before a ticket depends on it.

| Need | Candidate | Use |
| --- | --- | --- |
| 3D view and linework | three.js | Scene, orbit controls, edge lines, picking |
| Vector 3D line drawings | An edge-projection add-on for three.js, such as three-edge-projection | Project model edges to 2D with hidden lines removed, for sheets |
| Model export to the render worker | three.js GLTFExporter | glTF file for each render job |
| Photoreal rendering | Blender (Cycles), run as a separate program | Render worker only; GPL, so it stays a separate program and is never bundled into the app |
| PDF export | jsPDF with svg2pdf.js, or an equivalent | Vector sheets |
| Polygon math | Clipper2, polygon-clipping or an equivalent | Room areas, wall offsets, zone areas, flooring less cabinets |
| Wall detection on imported layouts | To be chosen during the audit | Suggest walls from a scan or sketch for the user to confirm |

The prototype draws plan and elevation linework directly as SVG from the model. That stays custom because it is the drafting rules themselves.

## UI requirements

The approved UI in the repo governs fonts, colors, spacing, components and layout. Where the prototype differs from it, the repo wins.

### Screen layout

- Header: project name and status, view tabs (Plan, Elevation, 3D, Sheets, Render, Takeoff), undo and redo.
- Left tool rail with tools for the current view.
- Left panel: layers in Plan and 3D; walls and layers in Elevation; sheet list in Sheets; cameras in Render.
- Main canvas, with zoom controls and a hint bar showing the active tool and what to do next.
- Right inspector for the selection, or the active tool's options when nothing is selected.
- Status bar: snap, cursor position in feet and inches, model counts.

### Behavior

- One click from any selected item to its elevation.
- While a wall is being drawn, the hint bar shows the typed or measured length live.
- Placing an item shows a short message when a rule changed what the user clicked, such as "Over the counter: set to 42" and changed to GFCI".
- Every field accepts feet and inches in the common forms (12'6, 12' 6", 150, 34 1/2) and rejects anything else with a message.
- Touch: tap to select, drag to move, pinch to zoom. On a phone the panels stack below the canvas.

### Accessibility

- Every tool and toggle is a real button with a label and a visible focus ring.
- Text contrast at least 4.5:1.
- Every action has a keyboard path.

## Storage, versions and performance

The database stores the model and its versions. Everything else is regenerated from them or tied to a version id.

### Storage

- One model document per project version, as JSON with its schemaVersion.
- Autosave after each change, with a short debounce; the save status shows in the header.
- Undo history lives in the editing session. Versions are the lasting history.
- Stored with a version id: renders, exported PDF sets, and issued sheet sets.
- Never stored: sheets, takeoff, code results, 3D meshes.

### Versions

- Issuing a sheet set freezes a version. Later edits go to a new working version.
- Two versions can be compared: added, removed and moved items are listed and highlighted in Plan.

### Performance targets for one floor of a house (about 40 walls and 300 items)

| Action | Target |
| --- | --- |
| Plan or elevation redraw after an edit | Under 50 ms |
| Drag feedback | 60 frames per second |
| 3D rebuild after an edit | Under 200 ms |
| Full sheet set regenerated | Under 2 s |
| PDF export of the full set | Under 10 s |
| Takeoff and code check update | Under 100 ms |

## Acceptance tests

The sample kitchen in the prototype is the fixed test model. Its numbers below were checked by hand against the prototype's output.

### Sample model

- Walls on a centerline rectangle 150" × 174", thickness 4 1/2", height 96". The south wall's west 90" is marked demo.
- Door 32" × 80" on the west wall. Window 36" × 42", sill 44", centered over the sink.
- North wall run: B18, RNG30, B18, DW24, SB36, B18, with wall cabinets W1830, W1830, W2430, W1830.
- East wall: REF36 with W3615 over it, and T2484.
- Island: B24, DB24, B24.

### Expected results

| Check | Expected |
| --- | --- |
| Inside dimensions | 12' 1 1/2" × 14' 1 1/2" |
| Floor area | 171.3 SF |
| Flooring less cabinets | 123.4 SF |
| Wall area, gross (demo excluded) | 360.0 SF |
| Openings | 28.3 SF |
| Drywall and paint, net | 331.7 SF |
| Countertop length | 15.5 LF |
| Base trim | 25.3 LF |

### Behavior tests

1. Change one north-wall base cabinet's height to 36" without an override. Every north-wall base cabinet becomes 36" and the counter moves to 37 1/2". The island stays at 34 1/2".
2. Tick "Custom height" on one base cabinet and set 30". Only that cabinet changes, and the wall's height stays 36".
3. Change the north wall's wall-cabinet top to 90". Every wall cabinet on that wall moves so its top is at 90".
4. In the north elevation, place a receptacle over the B18 counter. It lands at 42" AFF as GFCI, with a message.
5. Place a receptacle on the west wall away from counters. It lands at 16" AFF as a standard receptacle.
6. The west wall's switch and receptacle at the same offset show offset with a leader on E1, and at true positions in the elevation.
7. On E1 and P1, walls, doors and windows print gray. On A1 they print dark.
8. The dishwasher shows as a box on A1, a dedicated circuit on E1 and a supply-and-drain tag on P1.
9. No mounting height prints on any plan sheet. Every device height prints on its elevation.
10. Draw a closed room with typed lengths 10', 8', 10' and 8'. The room closes and shows 73.4 SF inside (115 1/2" × 91 1/2" at 4 1/2" walls).
11. Undo after a drag restores the item's position in one step.
12. A render records the model version. Editing the model afterward marks that render Out of date.
13. A 3D line drawing placed on a sheet exports to PDF as vector lines with no hidden edges.

## Out of scope and open questions

### Out of scope

- Reflected ceiling plan and mechanical sheets
- Free-form 3D modeling
- Structural design and calculations
- AI-generated images in client renders

### Open questions

1. Default paper size: 11x17 and 24x36 are assumed here.
2. Wire takeoff needs circuit routing: estimate by device-to-panel distance, or leave it out?
3. Layout import: tracing over the image only, or automatic wall detection too, and which tool for detection?
4. Which edge-projection add-on to use for vector 3D line drawings, after a license and maintenance check.
5. Cloud render provider and its real cost per image, after testing on the Mac.
6. Multiple levels: the structure allows it, but is it in the first release?
7. Exterior elevations: in scope or not?
8. Appliance catalog: which appliances, and which create items on other sheets.
9. Islands and peninsula receptacles: placement tool and default heights.
