# Asset contract

Physics is the source of truth. Every model is built *around* the numbers in
`src/data/vehicles.ts` and `src/data/tires.ts`, never the other way round. If a
model and a spec disagree, the spec wins and the model is rebuilt.

## Units and axes

| | Blender | three.js (after glTF export, +Y up) |
|---|---|---|
| Forward | +X | +X |
| Up | +Z | +Y |
| Right | −Y | +Z |
| Unit | 1 m | 1 m |

The glTF exporter converts Blender's Z-up axes to three.js's Y-up axes (`export_yup=True`). Do not rotate anything by hand.

## Vehicle body (`public/models/<vehicle>.glb`)

- **Origin = the physics chassis centre.** That's the Rapier rigid-body origin, not the ground and not the bounding-box centre.
- **Rest height:** with the all-terrain tyre (r = 0.42), the chassis origin sits **1.085 m above the ground** (measured in Rapier; ≈1.10 while driving). In the Blender scripts this is `Z(h) = h - 1.085`, so you can model in "height above ground".
- **Wheel hard points** = `wheels.offset` mirrored to the four corners:
  - Buggy 01: x ±1.065, lateral ±0.83, wheel centre 0.665 m below the origin at rest.
  - Safari 02: x ±1.15, lateral ±0.80, wheel centre 0.665 m below the origin at rest.
  - Wedge 03: x ±1.125, lateral ±0.89, wheel centre 0.665 m below the origin at rest.
  - Trail 04: x ±1.15, lateral ±0.80 (Safari 02's hard points), wheel centre 0.665 m below the origin at rest.
  - Hatch 05: x ±1.21, lateral ±0.85, wheel centre 0.665 m below the origin at rest. The 2.42 m wheelbase is a real hatch's: its concept draws the tyres about 8 % smaller than the game's 0.42 m all-terrain, so the arches are opened up to fit.
  - Ridge 06: x ±1.33, lateral ±0.85, wheel centre 0.665 m below the origin at rest (a compact crossover's 2.66 m wheelbase).
  - The `wheel_FR/FL/RR/RL` empties in the .blend mark these points. The optimizer drops them, because the runtime reads positions from the spec.
- **Excluded from the body:** no wheels or tyres (they come from the tyre model), and no moving suspension or steering parts (they are the rig, below). Fixed mounts stay in the body: shock towers and tabs, pivot plates, diff housings, the steering rack and column.
- **Arch clearance:** leave room for the biggest tyre at full lock (steering ±0.5 rad) and at full suspension travel.
- **Collider:** the physics uses the boxes in `chassis.colliders`, not the mesh. Keep those boxes roughly inside the silhouette.

## Suspension rig (inside the body glb)

These are the parts that move with the wheels: the knuckle with hub, brake and caliper, the A-arms, the shock body and shaft, the spring, the CV axle, the tie rod and the steering wheel.

- **One script for every car:** `art/rig/build_rig.py`.
  - The `CARS` table holds each car's axle position, kingpin lateral, shock lateral and top-mount height, material, collection and object-name prefix.
  - `steer` is optional. Buggy 01 and Trail 04 have one, because their cabs are open (Trail 04's sits on the column end in `art/trail04/build_body.py`). Safari 02, Wedge 03, Hatch 05 and Ridge 06 have none, because their cabins are closed behind opaque glass; the runtime skips a missing steering wheel.
  - Each car's body script builds the fixed mounts at the same hard points: pivot plates, shock towers, rack and diffs.
  - The kingpin sits 0.09 m inside the wheel centre. The inner pivots sit 0.20 m from the centreline.

- **Pivot rule:**
  - Each part is an **empty pivot** with one `<name>_mesh` child at identity.
  - The optimizer quantizes mesh nodes (meshopt), which changes their TRS, so the runtime moves **only the pivots**.
- **Pivot placement:**
  - The pivot sits at the inboard mount: the arm bushing axis, the shock's top eye, the axle at the diff.
  - Its local +Z (three.js +Y) points along the member, toward the outboard end.
- **Extras** (`export_extras=True` → `userData`):
  - `rig` (part kind) and `corner` (`FR FL RR RL`);
  - `len` (rest length) for members that stretch;
  - `ratio` on `steer`: steering wheel turns per wheel turn (2.6).
- **Knuckle:** it's placed at the kingpin with identity rotation. `VehicleVisual` reparents it into each wheel container, so it steers and travels with the tyre.
- **Kinematics** (`src/vehicle/SuspensionRig.ts`):
  - Parallel equal-length wishbones: the lower ball joint moves on the arm's arc, and the upper arm follows it.
  - The shock and spring aim from the top mount to the lower-arm eye, the axle from the diff to the kingpin, and the tie rod from the rack to the steering arm.
- **Travel:** visual travel is clamped to `wheels.visual` (bump 0.20 m, droop 0.34 m for both cars). Suspension heights in `vehicles.ts` must keep the wheel inside that range, which is why the jump is an impulse and not a suspension extension.

## Tyres (`public/models/tires/<tireId>.glb`)

- **One tyre plus rim per file.** Wheel centre at the origin.
- **Rim:** open at the back. No back disc, so the brake shows through the spokes.
- **Axis and orientation:**
  - The axle runs along Blender Y (three.js Z).
  - **The rim face looks toward Blender −Y (three.js +Z).** That is the right-hand side of the car. `VehicleVisual` turns left-side wheels by π, so the rim always faces outward.
- **Size:** outer radius and width must equal `radius` and `width` in `tires.ts`, because the raycast wheel uses the same radius. With lugs, the outer radius is measured at the lug tops.
- **Clones:** each wheel gets a clone of the scene, so geometry is shared.
- **Material:** exported with the Buggy palette, but `VehicleVisual` mounts every tyre with the car's own palette material (the livery's copy). The rim's beadlock ring is its own `bead` cell: gold on Safari 02, silver on Hatch 05 (on grey alloys), plain rim colour on Buggy 01. A tyre costs no extra material or texture.

## Materials: palette texturing (stylized low-poly)

- **One material per model**, named after the car (`buggy01`, `safari02`, `wedge03`, `trail04`, `hatch05`, `ridge06`). The whole body is 1 draw call, and each wheel is 1 more.
- **One palette per car:** `art/palette/build_palette.py` writes `<car>_palette.png` and `<car>_emissive.png`.
  - Every palette uses the same cell order, so the same mesh takes any car's palette (liveries).
  - Buggy 01: `trim` is the cream cage, bumpers, sliders and lamp bezels. `trimDark` (suspension arms, skid ribs) and `metal` (shafts, shocks) are dark gunmetal, as on the ref, and stay out of the livery.
  - Safari 02 maps the roles to its own livery: `body` is sand gold, `flare`/`trim`/`trimDark` are olive, `stripe` is the pinstripe red, and `coil` and `bead` are gold.
  - Wedge 03 (`wedge_palette.png`): `body` is the white clips and hood, `flare` the black doors, canopy and hatch, `trim`/`trimDark` the bumpers, `stripe` the red rocker pods.
  - Trail 04 (`trail_palette.png`): `body` is the black tub, clip and hood, `flare` the gunmetal arch flares and lamp panels, `trim`/`trimDark` the roll cage, bumpers and rock sliders, `stripe` the orange waist pinstripe and tow shackles. `coil` is the same orange.
  - Hatch 05 (`hatch_palette.png`): `body` is the white shell, hood and roof, `flare` the black box flares, bumpers, rub strip, rock rails and mirrors, `trim` the lamp bar, grille slats and roof basket, `trimDark` the thin window frames, B-pillars, quarter-glass slants and mirror sails (the A- and C-pillars are body white), `stripe` the red pinstripe and tow shackles, `lens` the headlamps and their wrap round the nose corners.
  - Ridge 06 (`ridge_palette.png`): `body` is the silver shell, hood and spoiler, `flare` the black arch cladding, bumpers, rockers and rear pods, `trim` the mirrors, roof rails, crossbars and light-bar housing, `trimDark` the window frames, pillars, belt seals, windscreen frit, hatch-glass sides and spoiler underside, `stripe` the red tow hooks, `seat` the tinted rear-door, quarter and hatch glass (`glass` is the clear front glass and windscreen), `rim` also colours the roof box, `metal` the alloy skids, sills and exhaust, plus the clear tail-lamp lenses and headlamp trim, `grille` the smoked headlamp housings, `coil` the rear reflectors.
  - Tyres are shared between cars and wear the palette of the car they are mounted on (see Tyres).
- **Base colour** comes from the car's 8×8 palette PNG (e.g. `art/palette/buggy_palette.png`):
  - Every face's UVs sit at the centre of one palette cell.
  - Sampling is `Closest` in Blender and `NEAREST` in three.js; the optimizer enforces it.
- **Emission** comes from a matching 8×8 emissive palette with strength 2 (`KHR_materials_emissive_strength`). It lights the headlights and taillights.
- **Cell order is the UV contract** (index = row × 8 + column):

  `body, flare, trim, trimDark, stripe, seat, rubber, rim, metal, lens, tail, grille, coil, dark, glass, amber, bead`

  Only append new colours; never reorder, or every existing model shifts colour.
- **Runtime repaint (liveries, shock coils):** `src/vehicle/Livery.ts` clones the car's palette material and copies its base-colour texture into an 8×8 canvas.
  - Cell *i* is canvas pixel `(i % 8, 7 − ⌊i / 8⌋)`. Blender writes rows bottom-up and glTF keeps the PNG as is (`flipY = false`).
  - A livery rewrites `body`, `flare`, `trim`, `trimDark` and `stripe` (the buggy keeps its dark `trimDark`). Which channel drives which cell is set per car in `src/data/paint.ts`: the buggy's flares follow the body, the Safari's follow the accent. Shocks rewrite `coil`, so a gold part that must stay gold (the spare's beadlock ring) uses `bead`, not `coil`.
  - Any role a part should recolour must therefore be its own cell. For example, a future engine cover needs a new appended cell, not `body`.
- **Shading:** smooth shading with sharp edges marked above 35–40°. The result is crisp facets with soft bevel highlights.

## Checking a body against its refs

Eyeballing a perspective viewport hides 5–10 cm errors, so a rebuild is checked by laying an orthographic render over the reference. `art/refcheck/ref_overlay.py` does it (MCP safe mode compatible):

1. Set `CAR` and `TAG` at the top, then run it with the car's `.blend` open.
2. It renders side, front and top at each ref's own px/m, blends the render 60 % over the ref, and outlines the mesh silhouette in magenta. Output goes to `art/refcheck/out/<car>_<view>_<TAG>.png` (git-ignored).
3. It removes its temporary `RefCheck` scene and camera, so nothing leaks into an export.

How far to trust each view:

- **Side:** lengths and heights. The refs are close to orthographic here.
- **Top:** the planform (nose and tail rounding, cabin width, lamp spacing).
- **Front / rear:** perspective renders. Parts further from the camera shrink toward the horizon, so only lateral spacing near the front axle is reliable (lamps, flares, bumper ends). Never take heights from them.

The calibration (px/m, centre x, ground y) for each ref is in the script's `CARS` table and in each `build_body.py` header. A new car needs its own row, measured from the wheel centres and the ground line. If the render squashes its tyres (the Wedge 03 side view sits about 3 cm low), take the ground row from the wheel centres (centre row + 0.42 m × px/m), not from the contact patch.

## Engine bay

Every car has a bay that its engine, turbo and their plumbing sit in, under a hood (or engine lid) that opens in the builder's Block, Cams, Intake and Turbo tabs. Nothing passes through the closed hood: every engine is built for its own bay (see [Engines](#engines-publicmodelsenginescarglb)).

**The hood is a pivot, not a mesh.** `pnpm optimize` quantises each mesh into its node's translation and scale, so a mesh node's TRS is not yours to animate. The body glb therefore carries:

- `<car>_hood`: an **empty** on the hinge line, identity rotation. The runtime turns it about its local z (`VehicleVisual.setHoodOpen`).
- `<car>_hood_mesh`: the lid, a child of the pivot at identity (`matrix_parent_inverse` cleared), with its vertices built relative to the hinge.

Any other moving part follows the same rule: an empty pivot with the mesh as a child. Runtime code never writes the TRS of a mesh node.

**The opening.** Leave the lid's footprint out of the body shell (the loft `hole` argument in `art/safari02/build_body.py`). Build the bay as closed, single-colour walls and a floor, so nothing shows through from below, and close the gap under the lid with the lid's own underside.

| | Buggy 01 | Safari 02 | Wedge 03 | Trail 04 | Hatch 05 | Ridge 06 |
|---|---|---|---|---|---|---|
| Hinge (chassis x, height above ground) | 0.40, 1.30 m (behind the hood) | −1.30, 1.36 m (at the roof) | 1.25, 1.23 m (behind the hood) | 0.67, 1.32 m (at the cowl, behind the hood) | 0.70, 1.33 m (at the cowl, behind the hood) | 1.00, 1.32 m (at the cowl, behind the hood) |
| Bay floor | 0.80 m, x 0.40–1.20, ±0.47 | 0.60 m, x −1.30 to −1.96, ±0.44 | 0.60 m, x 1.13–1.795, ±0.40 | 0.80 m, x 0.64–1.64, ±0.44 | 0.60 m, x 0.666–1.80, ±0.42 | 0.62 m, x 0.765–2.062, ±0.52 |
| Bay walls | dark | painted body colour (a deep bay reads better light) | dark | dark | dark | dark |
| Engine mount (`spec.bay.engine`, three.js chassis) | x 0.78, y −0.285, yaw 0 | x −1.63, y −0.485, yaw π (faces the tail) | x 1.43, y −0.485, yaw 0 | x 1.10, y −0.285, yaw 0 | x 1.15, y −0.485, yaw π/2 (transverse, pulleys to the left) | x 1.40, y −0.465, yaw π/2 (transverse, pulleys to the left) |
| Fit envelope (`spec.bay.fit`) | x 0.40–1.16, ±0.458, hood underside y 0.129 → 0.080 | x −1.948 to −1.312, ±0.341 at the tail → ±0.438, lid underside y −0.054 → 0.027 | x 1.145–1.78, ±0.385, hood underside y 0.132 → −0.041 | x 0.655–1.62, ±0.425, hood underside y 0.211 → 0.151 | x 0.695–1.69 (the bumper valance's back face), ±0.395, hood underside y 0.225 → 0.043 | x 0.795–2.045, ±0.495, cowl y 0.146 → 0.125, then hood underside y 0.211 → 0.005 |
| `hoodOpen` (rotation.z, rad) | +1.05 | −0.80 | +0.90 | +0.90 | +0.90 | +0.90 |
| Closest any combination comes (cm: hood · sides · rear · front wall) | 2.1 · 2.7 · 1.5 · 4.3 | 3.0 · 9.8 · 5.2 · 0.5 (the front wall is the firewall) | 2.5 · 2.0 · 0.5 · 4.7 | 1.4 · 4.0 · 12.5 · 0.1 | 6.5 · 2.5 · 14.0 · 12.2 | 3.4 · 4.0 · 13.0 · 15.0 |
| Exhaust tips (`spec.exhaust`) | one, runtime tailpipe under the rear bar (x −1.70, y −0.465, z +0.45, 0.45 m long) | twin, the body's pipe ends (x −2.07, y −0.54, z ±0.52) | twin (x −1.86, y −0.42, z ±0.52) | one, left (x −1.86, y −0.465, z −0.60) | one, right, past a transverse silencer (x −1.87, y −0.455, z +0.42) | one, right, past a transverse silencer, out under the rear skid (x −2.16, y −0.655, z +0.45) |

Signs: three.js +z is the car's right, so a positive `rotation.z` lifts +x, which is the nose of a hood hinged at its rear. A lid hinged at its front (the Safari's) opens negative. In Blender (Y left) the sign flips.

The fit envelope is the bay's inside in chassis space: `x` is the rear and front walls, `half` the side walls' inner faces as [x, half-width] stations, and `ceiling` the closed hood's underside as [x, y] stations (y = height above ground − 1.085). `art/engines/build_engines.py` builds every part inside it with 1 cm to spare under the hood and off the walls. `rcng.fitCheck()` in the dev console assembles every block × intake × turbo exactly as the car does, plumbing included, and tests every vertex against it. Pipes may pass through the floor; nothing else may. Run it after touching a bay, an engine or `Plumbing.ts`. A new bay needs its envelope measured from the body script, its own engine family, and `bay.rear` if the engine is behind the cabin (the showroom turns the car round on the deck).

## Engines (`public/models/engines/<car>.glb`)

Each car has its own engine family (`src/data/engines.ts`), built for its bay by `art/engines/build_engines.py` in the `Engines` scene and exported one file per car. The player upgrades it part by part: the block (cylinders or rotors), the cams (ports on the rotary) and the intake. The turbo is a separate slot; every car has the same four, modelled to fit each bay.

- **Nodes**: `<car>_block_<b1|b2|b3>`, `<car>_block_<b>_paint` (valve covers, fan shroud or rotor housings), `<car>_intake_<carb|twin|stacks>_<b>` (each intake is made for each block) and `<car>_turbo_<blower|twin|single|antilag>`. All of them sit at the origin in engine space: base centre on the bay floor, +X (Blender) / +x (three.js) the engine's front. `PartsVisual` clones them under one mount and never moves them.
- **Cams repaint, they don't swap meshes.** Covers sample the parts palette's white `paint` cell, and the runtime tints a copy of the material with the grind's colour (`CamSpec.cover`).
- **A blower replaces the intake.** It sits where the intake was; the intake node is hidden. So it brings its own manifold to the intake ports (Hatch 05: a log on the back-face ports and a riser to the case on the cam cover; Ridge 06, with no room over the cover: a log on the front-face ports, the case hung ahead of it on a bracket).
- **Plumbing is generated** (`src/vehicle/Plumbing.ts`) from glTF extras on the nodes: `userData.rcng`, a JSON string in engine space, three.js axes.
  - Block: `ports` per bank, `dirs` (each bank's outward direction), `collectors`, `drops` (floor exits), `feed` (waypoints from bank 0's collector to the turbine), `down` and `downDrop` (the downpipe's route and floor exit), `via` (the charge pipe's route).
  - Intake: `inlet`. Turbo: `inlet` (turbine flange), `exhaust` (turbine outlet), `charge` (compressor outlet). Blower: `blower`.
  - The runtime runs a header from every port to its collector. Bank 0's collector feeds the turbine; every other bank drops through the floor (all banks do under a blower). The downpipe turns down through the floor, and the charge pipe curls over to the intake. Bores and finishes are per car (`plumbingStyles`); anti-lag wraps the headers in gold and swaps the charge pipe for silicone.
  - Waypoints are placed in free space measured from the meshes. The Safari's feed and downpipe squeeze down 4 cm pockets between the barrels and the firewall, hence its slim bores.
- **Tips**: each turbo brings its own tail tips, slid over the body's pipe ends (`spec.exhaust`): chrome sleeves (blower), twin-wall (twin scroll), an iron cannon (big single) and blued cones (anti-lag).
- **Palette**: one material, `parts`, sampling the 18-cell parts palette (`art/palette/parts_palette.png`, `PARTS_ORDER` in `build_palette.py`; cell 16 `paint` white, cell 17 `orange`). Liveries never touch the engine.
- **Transverse fours** (Hatch 05, Ridge 06) mount at yaw π/2: engine +X (timing end, pulleys) points to the car's left, engine −Y forward. The Hatch's exhaust faces the grille and its intake the firewall; the Ridge is the other way round, its turbo and downpipe tucked against the firewall under a heat shield.
- **Budget**: a fitted engine (block, covers, intake, turbo, plumbing) is 1.2k–3.3k tris, in 5 draws plus 1 for the tips. Each file holds 19 parts in 6.7k–9.1k tris and 112–146 KB.
- The NB3 boards in Paper (each car's "hood open" view and its upgrade sheet; copies in `art/engines/refs/`) are the design reference.

## Arsenal (`public/models/arsenal/`)

Weapons and armour, built by `art/arsenal/build_arsenal.py` in the `Arsenal` scene (collections `ArsenalWeapons` and `ArsenalCars`; `ArsenalGhosts` holds review copies of the bodies and is never exported). They are original designs simplified from the NB3 board "Arsenal — Weapons & Armor" (`art/arsenal/refs/`). There are no real brands, and nothing is modelled on a real weapon's markings.

- **`weapons.glb`** holds the units shared by every car. Each sits at its own origin with +X (Blender) / +x (three.js) forward.
  - **Guns.** `gun_<rattler|twin|buzzsaw>` is an EMPTY at the swivel seat (the car's `arms.gun` point). Under it: `gun_<id>_base`, and the `gun_<id>_head` EMPTY on the yaw axis holding `gun_<id>_head_mesh`. The head mesh's extras: `muzzles` (one per barrel, fired in turn) and `eject` (the casing port), both head-local.
    - The Buzzsaw adds `gun_buzzsaw_spin`, an EMPTY on the barrel axis holding `gun_buzzsaw_spin_mesh`, which rolls about x.
  - **Rocket pods.** `rockets_<darts|hornets|seekers>` is an EMPTY at the pod's clamp (bottom centre; each of `arms.rockets`). Under it: `rockets_<id>_pod`, whose `tubes` extra lists each tube's muzzle in load order, and `rockets_<id>_load_<n>`, the round in tube n (hidden when fired, shown when rearmed). A car fires tube k from pod k % 2, slot ⌊k / 2⌋.
  - **Flying rounds and bombs.** `round_<dart|hornet|seeker>` is centred with its nose to +x. `bomb_<puck|barrel|cluster|bomblet>` is centred too. Bombs are red and modelled at full size (a puck is 0.67 m across); the colliders in `Combat.ts` (`bombBody`) match them. Extras: `light` (the blinker on the puck, the can and the bomblet) and `fuse` (the barrel's sputtering end).
- **`<car>.glb`** holds that car's own pieces in chassis space (y = height above ground − 1.085).
  - `<car>_mount_gun`, `_mount_rockets` and `_mount_bombs` are brackets that run from the car's real structure (cage, rack, bed rails, deck) to the hard points in `vehicles.ts` `arms`.
  - `<car>_armor_1`, `_2` and `_3` are armour pieces, shown cumulatively: Grille Kit shows 1, Plates 1–2, Juggernaut 1–3. Tier 1 is mesh over the lamps and glass with a stouter front bar; tier 2 riveted plates on the doors and sills; tier 3 more plate and a ram on the nose. Each plate is cast onto the body (raycast-conformal, 1–2 cm proud) and kept clear of rig mounts, recovery points and lamps.
- **Hard points** (`arms` in `src/data/vehicles.ts`, three.js chassis space):

| | gun | rockets (left, right) | bombs (drop point) |
|---|---|---|---|
| Buggy 01 | cage top (−0.55, 0.72, 0) | rear flares (−0.92, 0.435, ±0.80) | under the rear bar (−1.82, 0.065, 0) |
| Safari 02 | roof rack (−0.36, 0.795, 0) | rack rails (−0.40, 0.581, ±0.53) | under the rear bumper (−2.20, −0.565, 0) |
| Wedge 03 | roof (−0.25, 0.525, 0) | rear deck (−1.46, 0.465, ±0.60) | the valance under the bumper (−1.95, −0.525, 0) |
| Trail 04 | bed post (−0.95, 0.905, 0) | roll bar (−0.25, 0.87, ±0.63) | under the tailgate (−1.98, 0.195, 0) |
| Hatch 05 | a crossbeam on the roof basket's front (0, 0.865, 0) | outriggers off the basket's rear posts (−0.925, 0.818, ±0.63) | a dropper under the rear valance (−1.90, −0.545, 0) |
| Ridge 06 | the roof box lid, strapped to the front crossbar (−0.25, 1.125, 0) | both crossbars, outboard of the box (−0.625, 0.805, ±0.52) | a dropper on the rear skid (−2.33, −0.615, 0) |

Hatch 05 armour: (1) guards on the four lamp-bar lamps and both headlamps (leaning back with the raked nose); (2) door plates between the rub strip and the belt, and rear bumper plates; (3) a wire guard over the hatch glass and two spikes on the front bumper. Ridge 06 armour: (1) a guard over the light bar and round guards on both fog lamps (the body's own skid plate stays visible); (2) one plate across both doors between the rocker cladding and the crease, clear of the arches, and rear bumper plates beside the dropper; (3) a tubular bull bar ahead of the light bar with three spikes.

- **Moving parts are EMPTY pivots.** The runtime yaws `_head`, spins `_spin` and toggles `_load_<n>`. It never moves a mesh node, because the optimiser quantises their TRS.
- **Palette.** One material, `parts`. The parts palette grew to 24 cells for this: cells 18–23 are wood, dark wood, hazard yellow, glass, steel and khaki (`PARTS_ORDER` in `art/palette/build_palette.py`). Liveries never touch the arsenal.
- **Budget.** `weapons.glb` is 5.9k tris and 106 KB, holding all units. A car's file is 1.9k–2.9k tris and 34–49 KB (brackets plus three armour tiers). An armed car adds one gun, two pods and up to three armour pieces: about 0.6k–1.6k tris and 6–8 draws.
- **Export:** scene `Arsenal` → `art/export/arsenal/{weapons,<car>}.glb` (export extras on, active scene only), then `pnpm optimize arsenal`.

## World prop kits (`public/models/worlds/<map>.glb`)

- **Build:** `art/worlds/build_<map>.py` (Blender, MCP safe mode) builds into scene **Worlds**, collection `<Map>Kit` (Mars: `MarsKit`, props by bare name, materials `mk_<colour>`; Moon: `MoonKit`, props `moon_<name>`, materials `mn_<colour>`). The kits share one .blend, so prop and material names must not collide.
- **Export:** that scene → `art/export/worlds/<map>.glb` (selection = the kit collection, `use_active_scene`), then `pnpm optimize worlds/<map>`.
- **One prop per top-level node:** an **empty** named after the prop, with the prop's mesh as its child at the empty's origin. The base centre sits on the ground, +Z up, metres. The empties stand in a row for viewing; only the child's offset from its empty matters.
- **Colours:** flat, one material per colour, no textures and no UVs. The runtime bakes each colour into vertex colours and merges the prop into one instanced mesh.
- **Budget:** about 40–400 triangles a prop; the Mars kit is 9 props, 1,764 triangles, 56 KB optimized. The Moon kit is 9 props, 2,132 triangles, 68 KB; its lander, the one hero prop, is ~800.
- **Placement** is data in the MapDef (`scenery.kit`: `at` and `scatter`). See docs/MAP_ENGINE.md → Prop kits.

## Builder thumbnails (`public/ui/parts/`)

- **Engine parts and turbos are renders of each car's game meshes**: `art/engines/render_thumbs.py` (Workbench, white, orthographic three-quarter view) writes `art/engines/thumbs/<car>-<block|cams|intake|turbo>-<id>.png`, so the card shows exactly what gets bolted in. A block card shows it with street covers and the stock intake, a cams card the middle block in that grind's colour, and intake and turbo cards the part alone.
- **The arsenal is rendered the same way**: `art/arsenal/render_thumbs.py` writes `art/arsenal/thumbs/arsenal-<id>.png` (a weapon unit alone) and `<car>-armor-<id>.png` (the car's body wearing that kit). The car materials carry two images (palette and emissive), and Workbench draws the active one, so the script renders copies of the car's body and hood (`ghost_<car>`, in `ArsenalGhosts`) on copies of their materials with the palette node active. The car's own objects and materials are never touched. `UNITS_TOO = False` renders only the armour cards, for when the weapons aren't built in the open file.
- **Shocks** are crops of the Nano Banana 3 lineup sheet. **Cars** come from each concept hero. **Tyres** come from their own sheet.
- `art/garage/build_thumbs.sh` (sips) resizes or crops everything into `public/ui/parts/`. The NB3 sheets are 1248×832 with four parts in even columns on white. A new lineup must keep that layout, or its crop boxes need re-measuring.
- Sizes: engine parts, turbos and the arsenal 263×240, shocks 120×280 (upright), tyres 240×240, cars 300×192.
- The old shared engines (`art/parts/`, boards "Parts — Engines · Low-poly" and "Parts — Turbos · Low-poly") are retired and kept as reference.

## Budgets (per vehicle, at runtime)

| | Target | Buggy 01 today | Safari 02 today | Wedge 03 today | Trail 04 today | Hatch 05 today | Ridge 06 today |
|---|---|---|---|---|---|---|---|
| Body | ≤ 5k tris, ≤ 2 draws | 4,804 tris + 128-tri hood, 2 draws | 4,780 tris + 240-tri lid, 2 draws | 2,856 tris + 68-tri hood, 2 draws | 4,632 tris + 108-tri hood, 2 draws | 4,940 tris + 128-tri hood, 2 draws | 4,934 tris + 202-tri hood, 2 draws |
| Suspension rig | ≤ 6k tris | 5,416 tris, 31 parts = 31 draws (merge into a `BatchedMesh` later) | 5,040 tris, 30 parts (no steering wheel) | 5,040 tris, 30 parts (no steering wheel) | 5,416 tris, 31 parts | 5,040 tris, 30 parts (no steering wheel) | 5,040 tris, 30 parts (no steering wheel) |
| Body + rig file | | 10,180 tris, 146 KB | 9,892 tris, 126 KB | 6,548 tris, 101 KB | 9,988 tris, 139 KB | 8,420 tris, 126 KB | 8,488 tris, 124 KB |
| Engine + turbo + plumbing | ≤ 3.5k tris, ≤ 6 draws | 1,436–2,728 tris | 1,860–3,288 tris | 1,240–2,612 tris | 1,652–2,692 tris | 1,760–2,872 tris | 1,768–2,944 tris |
| Tyre (each) | ≤ 3.5k tris, 1 draw | 1.3k–3.0k tris, 17–43 KB |
| Whole car on screen | ≤ 25k tris | ≈ 15k–25.5k tris: paddle tyres together with the biggest engine go just over, so the next tyre or engine detail has to pay for itself |

The file column is what `pnpm optimize` prints: unique meshes after `dedup`, so mirrored rig parts that come out identical count once. Trail 04's rear shocks mount lower than its front ones (under the bed floor), so front and rear shocks and springs differ and its file dedups less.

## Pipeline

```
Paper (reference + Nano Banana 3 turnaround)        art/<vehicle>/refs/*.{png,jpg}
  → Blender: ref planes at measured px/m; build scripts   art/<vehicle>/build_body.py, art/rig/build_rig.py
  → glTF export (selection, active scene only)         art/export/**/*.glb
  → pnpm optimize (dedup, prune, NEAREST, meshopt)     public/models/**/*.glb
  → three.js: GLTFLoader + MeshoptDecoder              src/vehicle/assets.ts
```

Safe mode also bans `global` statements (mutate accumulator lists in place, such as `del V[:]`, or swap the target through a holder like `OUT = [BODY]`). In a scene that isn't open in the window, `matrix_world` is stale, so compute bounds from `location` + `bound_box`, or switch `bpy.context.window.scene` inside the call and restore it before returning.

The build scripts are plain `bpy`/`bmesh` and run in MCP for Blender's safe mode. Safe mode allows no lambdas and no functions passed as arguments, so the loft helpers take a mode string instead. Re-running a script replaces the mesh in place.

Each car gets its own Blender scene (`Buggy01`, `Safari02`, `Wedge03`, `Trail04`, `Hatch05`, `Ridge06`), and the export runs with `use_active_scene=True`, so only that car's objects ship.

A missing `.glb` is not an error: `assets.ts` falls back to the procedural stand-ins in `src/vehicle/placeholders.ts`. Physics can therefore be tuned before any art exists.
