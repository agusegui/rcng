# Map engine

A map is **data** (`MapDef` in `src/world/map/types.ts`). `World` turns it into a playable lap: road, terrain, props, physics, sky and race gates. There are four maps, listed by id in `src/world/maps/index.ts`: **The Desk** (`desk`, the first lap and the default), **Red Mesa Loop** (`redMesa`), **Mars Crater Run** (`mars`) and **Moon Rift Run** (`moon`). The player picks one on the garage's LAP step, which remembers it as `rcng.map`; `?map=<id>` picks one for a visit without saving it.

- **Lap previews** (`src/world/maps/laps.ts`): the garage draws every lap's card from its `MapDef` without building the world. `sampleTrack(def)` (the pure half of `Track`: centre line, widths, banking, surfaces, whoops) gives the outline and length, and `trackMix(samples)` gives the same mix the loaded lap's `Track.mix()` does, so a hovered lap scores the build exactly as racing it would. A gap shorter than 4% of the lap's extent is drawn that wide, so the Moon's 7 m rift shows on a card. `MapDef.blurb` is the card's line (the longer `tagline` is the HUD's).
- **Switching** reloads the page (see `switchLap` in `main.ts`): a `World` has no teardown, and the race, rivals and HUD map are built for one lap.

```
MapDef ─► Track    closed spline → samples every ~1.5 m → road mesh, kerbs, start line,
       │           tabletop kickers, railed bridges, trimesh colliders (one per surface run),
       │           progress queries
       ├► Terrain  heightfield grid shared by Rapier and the render mesh; corridor-blended
       │           under the road; craters, dunes, lakes, canyons; per-vertex surface map
       ├► Scenery  instanced rocks, cacti, shrubs, palms; tire walls, stakes, flags,
       │           start gantry with lights, grandstand; horizon mesas; the map's prop kit
       └► Stage    sky dome (+ sun / moon discs), fog, sun, hemisphere (EnvironmentDef)
World.airborne      per car per step: the map's airGravity while no wheel touches
Race   ◄── Track   gates by distance, only the next one counts; laps, sectors, best lap
RaceHud ◄── Race   timer, sector deltas, start lights, banner, rotating minimap
```

## What we took from folio-2025

Bruno Simon's world is authored in Blender and read by naming convention:

- `*Physical*` objects carry `cuboid` / `trimesh` child colliders.
- `ref*` empties mark gameplay points.
- A 512² data texture paints the terrain (R = slabs, G = grass, B = water depth) for one TSL node.
- A 129² heightfield gives the collision ground.
- The circuit uses ordered checkpoints, start lights, a respawn at the last checkpoint, and road cuboids swapped in during races.

RCNG keeps the parts that serve a lap, and changes two things:

| | folio-2025 | RCNG today |
|---|---|---|
| Authoring | Blender scene + naming conventions | `MapDef` in TypeScript: edit, save, reload |
| Road | cuboids swapped in during a race | trimesh ribbon from the spline, always on |
| Ground grip | one friction everywhere | **surfaces**: road runs are tagged; terrain is sampled per wheel contact (`Physics.surfaceAt`) |
| Checkpoints | segments vs. car circle | distances along the spline (`Race`), same "only the next one counts" rule |

Surfaces are the reason for the second change. Tires only matter if the ground under each wheel is known. For road colliders the surface is a tag; for the terrain it's a lookup into the surface grid at the contact point.

## Track

- **Control points** carry `y` (road height). The optional fields `width`, `surface`, `bank` and `whoops` carry forward to later points until changed.
- **Spline:** a centripetal Catmull-Rom, closed. It's arc-length resampled from the start line (`startOffset` metres after point 0).
- **Banking:** automatic, `bankGain × curvature` clamped to `maxBank` degrees, plus each point's own `bank`. Positive banking lifts the right edge, i.e. the outside of a left turn.
- **Road mesh:** an 8-vertex cross-section with skirts. Asphalt gets white edge lines; off-road surfaces get darker berms. Colours blend over about 7 m at surface changes.
- **Kerbs:** on asphalt where the radius is under 45 m.
- **Kickers are tabletops:** up-ramp, then a deck, then a landing ramp.
  - In testing, a bare wedge with a vertical back made the buggy seesaw nose-first off the lip at climbing speed.
  - Now normal speed rolls over the tabletop. Boost launches about 0.5 s of air at roughly 150 km/h.
  - The track lists each kicker's stretch in `kickerSpans`. Rivals line up on its centre and take it: half on, half off, a car high-centres on the 1.6 m side.
- **Bridges** (`bridges`): a stretch of road carried over the ground, for a canyon.
  - The terrain under the span may drop away but never rises into the deck.
  - A box girder hangs under the deck, with a 0.75 m rail each side. The rails are solid, so a car off the jump line still crosses.
  - The track lists each span in `bridgeSpans`.
- **Gaps** (`gaps`): a stretch with no road at all: no deck, no road surface, no kerbs, no collider, and the ground below keeps its own shape (the Moon's rift). Put a full-width kicker before it (`table: 0, landing: 0`, so the ramp ends at the gap's edge) and, if the landing should be a deck, a bridge after it.
  - The track lists each gap in `gapSpans`.
  - `safeDistance(d, runUp, beyond)` moves a distance that's over a gap, or within `runUp` m short of one, to `beyond` m past it. Rival recoveries use 8 / 6 (just past the hole). Race gates, which are also respawn points, use 80 / 60: a whole run-up behind, and far enough past for a car that drove out of the rift to cross the gate on the road.
  - `flightSpeeds(gravity)`: how fast each stretch can be taken and still land on the road, for a car thrown up by a kicker or a crest. Rivals keep under it.
  - `nearGap(d)`: within 90 m before a gap. The after-the-flag cruise (player and rivals, `COOL_DOWN_SPEED`) leaves the throttle alone there, so a car carries its speed over it.
  - A rival 4 m or more below the road (down the rift) counts as lost and is put back past the gap after 2.5 s.
- **Colours:** `colors` overrides the desert road colours per surface. Mars has a basalt "asphalt", rust packed dust and a frosted white "snow".
- **Queries:** a spatial hash on 12 m cells, `nearest(x, z)`, `nearestLocal(x, z, hint)` (race progress) and `poseAt(distance, lateral)` (grid, respawns).

## Terrain

- **Grid:** 400 m at 2.5 m cells (161² heights). It's a Rapier heightfield and the render mesh at once.
- **Triangle split:** Rapier cuts each cell along the **(x+1, z) → (x, z+1)** diagonal. The render mesh and `heightAt()` use the same split.
  - Verified in-browser by raycasting 600 random points: max error 0.00005 m.
  - With the other diagonal, the error reached 0.8 m.
- **Height sources:**
  - fbm hills, `mounds` (cosine bumps) and `mesas` (wobbly cliffs, banded rock, debris skirt);
  - `craters`: a flat floor, an inner wall up to a raised rim, and an apron out to 1.8 × the radius;
  - `dunes`: parallel ridges, each a long windward slope and a short lee face, faded out at the field's edge;
  - `lakes`: levelled to `level` inside a wobbly shore and eased back over 10 m. Their cover is the lake's `surface` (ice on Mars);
  - `canyons`: carved along a polyline with steep walls. The floor ramps back up at both open ends, over `taper` of the length (default 0.22); each wall falls across `wall` m (default 3).
    - A steep wall drawn across the grid on the cells' other diagonal, (x, z) → (x+1, z+1), comes out as a comb of tall triangles. One running along an axis (or along the split diagonal) draws clean, so the Moon's rift runs north–south and the road was bent to cross it heading east;
  - a raised `rim` that closes the play area;
  - an optional `creek` carve with a pond.
- **Corridor:** within 1.6 m of the road edge, the terrain sits 0.14 m under the road, so no facet pokes through. Beyond that it eases back to natural ground over 6–28 m, depending on the height gap.
- **Surface map:** road shoulders take the road's surface. The creek, its banks and low ground are mud. `lakes` and `zones` (circles with a surface, such as the Mars dune field) come next. The rest is the base surface with fbm patches (Red Mesa: sand with dirt; Mars: dirt with sand).
  - Colours blend per triangle, so patch and zone edges are soft (a zone fades over about 10 m; a lake shore is crisp). That holds for ice, mud and snow zones too: their flat colour stops at the zone's fading edge instead of filling whole cells.
  - `palette` overrides the ground colours (sand, hardpan, rock bands, mesa tops, mud, ice, snow, basalt).
- **Skirt:** a flat apron from the edge vertices out to 3 km at the mean edge height. The world has no visible border; horizon mesas stand on the apron (`backdropMesas`; the Moon has none, its crater rim is the horizon).
- **Pads:** `FlatPad` circles are levelled to one height and eased back over `blend` m. Scenery keeps clear of them.

## Prop kits

A map can bring its own props, modelled in Blender: `scenery.kit`.
- **The glb:** each top-level node is a prop, an empty with its mesh as a child at the empty's origin (base centre on the ground). The empties are there because the optimizer's quantization bakes a scale into each mesh node.
- **Colours:** flat, one material per colour, no textures.
- **Loading** (`Scenery.addKit`):
  - reads the positions out of their quantized form;
  - bakes each material's colour into vertex colours;
  - merges each prop into one geometry, so a prop is **one instanced draw call** however often it's placed.
- **Placing:**
  - `at` puts a prop at an exact spot (yaw in degrees, optional scale);
  - `scatter` spreads `count` of a prop over free ground (clear of the road by `clearance`), or within `near` of a point.
  - `collide` adds a fixed cylinder sized from the prop's bounds.
- **The Mars kit:** `art/worlds/build_mars.py` → scene **Worlds** → `art/export/worlds/mars.glb` → `pnpm optimize worlds/mars`.
  - Nine props, 1,764 triangles, 56 KB: dome, tunnel, landing pad with lander, solar array, dish, boulder, spire, ice cluster and container.
  - The lap places 11 at the base and scatters 109.
- **The Moon kit:** `art/worlds/build_moon.py` → collection **MoonKit** in scene **Worlds** (props `moon_<name>`, materials `mn_<colour>`, apart from the Mars kit's names in the same .blend) → only that collection exported to `art/export/worlds/moon.glb` → `pnpm optimize worlds/moon`.
  - Nine props, 2,132 triangles, 68 KB: dome, tunnel, landing pad, lander (the hero, ~800 triangles, modelled by hand: gold descent stage on four splayed legs, white cabin, ladder, thrusters, dish), dish, solar array, fuel tank, boulder and ice cluster.
  - The lap places 12 at the base and scatters 98.

## Low gravity in the air

`MapDef.airGravity` (Mars: 0.55, Moon: 0.35) is applied by `World.airborne`, which `main.ts` runs on the player and each rival after every physics step.
- **Only in the air:** while a car has no wheel on the ground, its chassis gravity scale is `airGravity`; otherwise it is 1. Grip, traction, 2H/4L and handling stay as tuned, and only jumps and crests float. VehiclePhysics is untouched.
- **Spin damping:** in the air the chassis' angular damping also rises from 0.1 to 3. Without it, a kicker's nose-down spin (the front leaves the lip while the rear still climbs) had the whole flight to grow: one Ridge rival and the test Trail went 35–43° nose-down and landed on the nose. Now pitch stays within a few degrees of take-off.
- **Measured** (game time; the world runs at 2× real time): with `airGravity` at 0.6 a free fall measured 0.6 g. A Wedge leaves the canyon kicker at about 115 km/h, flies 17 m level over the gap and lands on all four, keeping its speed.
- **Moon, measured:** at 0.35 g a car leaves the rift kicker's lip about 6 m up and floats 1 s (game time) onto the deck. Every car clears flat out (60–99 km/h off the lip); the thresholds are about 66 km/h off the lip for the Hatch, 58 for the Ridge and 50–60 for the Wedge.
- **Falling out:** `MapDef.floor` (Mars: −5 m): a player below it, in the crater bowl or on the canyon floor, goes back on the road. Rivals use their own lost / stuck recovery. The Moon's floor is −16 m, under the 11 m rift, so a car that drops in stays there. Its ends rise 11 m over about 15 m (`taper: 0.13`): out of the south end, toward the road ahead, takes 4L from a standstill (about 3 s; 2H stalls) or a run-up along the floor in 2H. Or press R: back to the last gate, about 100 m before the kicker. The race doesn't count WRONG WAY while a car is 4 m or more under the road.

## Worlds from Nano Banana 3

Mars was the first world worked up from NB3 boards (Paper page 1: "World 02 — Concepts", "World 02 — Mars · Plan & Kit"; exports in `art/worlds/refs/`).
- **The brief** (one text node fed to every generation with an in-game screenshot as the style reference) puts performance first: stylized low-poly, about twelve flat colours, no textures or fine detail, one heightfield and one ribbon road, a handful of props repeated many times, plain horizon silhouettes, every ground type one flat colour so grip reads at a glance.
- **Four generations:**
  - two concepts (Mars and Moon) to choose a world;
  - a top-down plan of the chosen concept, giving the loop shape and the ground zones;
  - a prop sheet in a 4 × 3 grid, giving the kit.
- **From board to game:**
  - the plan becomes control points, roughed out in a top-down sketch with crater, lake, canyon and dune circles to check road spacing;
  - the sheet becomes `build_mars.py`, original simplified shapes;
  - the concept's palette becomes `palette`, `colors` and `environment`.

The Moon was the second concept from that same pair, built with no further generations: the concept image alone, read as a lap (base straight, west loop, rift jump, ice field, ridge climb), with the base props modelled by hand.

## Paddock

- `MapDef.paddock = { distance, side, offset }` places the garage tent beside the road: at `distance` from the start line, on `side` (−1 = left of travel), `offset` m out from the road edge, opening toward the road.
- `World` resolves that pose before building the terrain, so the tent's pad (radius 8 m, 9 m blend, at road height) is part of the heightfield. `Scenery` skips the pad.
- Red Mesa puts it in the infield 14 m past the start line, across the straight from the grandstand.
- On the proving grid the tent sits on the start tile at (−10, 0, 0).
- `Tent` (`src/world/Tent.ts`) is procedural: three merged meshes (frame and props, roof, canvas and bunting), a sign, two lamps and one warm point light without shadows. The roof casts no shadow, so the show car stays lit.
- Colliders cover the deck (tagged asphalt), the drive-off ramp, the back wall, the corner poles, the chest, the bench and the tyre stacks.

## Race

`grid → countdown → running → finished`, three laps (`Race.laps`).

- **Start:** throttle or Enter starts three red lights, 0.8 s apart, then green. The car is held (brake) until green.
- **Gates** sit at every sector boundary, plus evenly spaced ones every ~87 m. The finish line is the last gate.
  - A gate counts when the car crosses its distance, moving forward, within the road width + 8 m.
  - Passing a gate's distance by more than 25 m without crossing it shows *MISSED CHECKPOINT*.
- **R** respawns at the last gate passed. **Enter** returns to the grid. Falling below y = −20 respawns.
- **Wrong way:** moving against the track tangent for 1.2 s.
- **Best lap** and its sector times are saved in `localStorage` under `rcng.best.<mapId>.<car>`. Sector chips show the delta to the best (green = faster).
- **The flag:** closing the last lap ends the player's race (`finished`).
  - The lap clock stops. `race.clock`, the real seconds since the green, keeps running to time everyone else home.
  - Rivals are timed by their own progress round the track (`Standings`, passed to `race.classify` every frame). A rival takes the flag when its progress reaches three laps, so it can finish before the player.
  - Every car home, player or rival, is `Combatant.retired` for its cool-down lap: it holds fire, nothing targets or hurts it, and it cruises at `COOL_DOWN_SPEED` (shown as about 65 km/h) with no turbo, out of the way of the race. `Standings.finish` keeps it in its finishing place in the running order.
  - **Result:** `race.classification` closes once every car is home, or 30 s after the player's flag. Cars still out then are placed by progress, with a projected time and the whole laps they are down. Events: `finish` (the player's result), `finisher` (any car home), `results` (the closed classification).
  - **Enter** returns everyone to the grid and clears it all.

## Camera

On maps, `FollowCamera.chase` lazily swings the azimuth behind the direction of travel above 4 m/s, and looks up to 6 m ahead. Dragging pauses chase for 2.5 s; **C** toggles back to folio's fixed angle. The proving grid (`?map=proving`) keeps the fixed angle.

## Red Mesa Loop: measured

| | |
|---|---|
| Length | 696 m, 464 samples |
| Surfaces | asphalt straight + banked sweeper, dirt climb / crest / esses, sand wash, mud creek ford |
| Lap | 44.9 s by a test autopilot (all-terrain tires, no boost); sectors 17.9 / 10.1 / 16.9 s. Measured before two changes on 2026-12-12: drive force no longer halves above 60 Hz, and the base drive was retuned for rationed turbo. Now about 29.4 s (stock Buggy, two charges, crude autopilot) |
| Build | ≈ 60 ms on load (spline, 26k-vertex terrain, props) |
| Frame | 120 fps (display cap), ≈ 93 draw calls, ≈ 140k triangles incl. shadow pass |

## The Desk

The lap lies on things instead of ground (`src/world/maps/desk.ts`, 876 m, two wide sweepers). `MapDef.desk` lists what lies on the two desks at their real sizes, 1.5 m to the centimetre, and `src/world/desk/Desk.ts` builds them in code. `terrain.none` leaves the terrain out, `track.tape` draws the road as two strips of tape, and `track.profile` gives its exact heights, so the wheels ride the covers, ramps and pages themselves.

- **Desk one:** cutting mat, drawing tablet, foam-board ramp, the RCNG book and a kicker on it; back over two books and the laptop.
- **The jump:** a 14 m gap onto a flat sketchbook. Cars leave the lip at 14–27 m/s and land 17–49 m past it.
- **Desk two** (`worktable.ts`) is the off-road half, and everything on it is still desk: brown paper for dirt, ridged foam for whoops, pencils for logs, an open book for a hill, spilled coffee for mud. What's loose (`loose.ts`) moves: crumpled paper has real bodies, pencil sharpenings are only drawn.
- **The bridge** (`bridge.ts`, `MapDef.desk.span`): three steel rules between two stacks of books, hung on string lights from four ink bottles. The lights follow the hour.
- **The studio** (`room.ts`): built at true scale and lit once as the lap loads, photographed out of focus into two cube maps (daylight; lamps and city), then thrown away. They're mixed by the hour on a box the room's size, and are also what the desk's things reflect. `sunlight.ts` shapes the sun as it comes through the window's panes.
- **Edges:** `deadly` and `floor` make a fall a wreck; the studio's floor is solid.
- **Screens:** the laptop and the tablet run Paper's Liquid Metal (`liquidMetal.ts`).

## Mars Crater Run

| | |
|---|---|
| Length | 1,062 m, 708 samples; 420 m terrain at 2.5 m cells |
| Sections | basalt straight, sweeper, south straight and canyon jump (kicker at 257–279 m, bridge 268–292 m); frosted lake road through an S and a hairpin (≈ 520–635 m); 24% dirt climb onto the crater rim (≈ 670 m), rim wrap and descent; sand dune rollers (≈ 870–990 m) |
| Rivals (AI, `?peace`) | Clean laps of 92–98 s game time, about 46–49 s real (115–119 s with a tangle). They crawl the hairpin at 13–20 km/h, shift to 4L at the hairpin exit and through the dunes, and take the climb in 2H at 70–110 km/h on momentum. One that ran wide onto the bare ice stopped and crawled back in 4L in about 5 s |
| Build | ≈ 78 ms on load (Red Mesa ≈ 63 ms); the kit loads after, asynchronously |
| Frame | on par with Red Mesa: ≈ 1.3 ms CPU per frame, the same draw calls within 1% |

## Moon Rift Run

| | |
|---|---|
| Length | 931 m, 621 samples; 460 m terrain at 2.5 m cells |
| Sections | base straight past the domes and the lander; west loop and S (≈ 60–300 m), hairpin (≈ 340 m); south run-up onto the rift's raised lip (≈ 3 m), rift jump (kicker 448–460 m, open gap 460–467 m, landing deck 467–484 m); ice basin sweeper with bare ice outside its exit (≈ 560–700 m); dirt climb up the ridge's shoulder (718–819 m) to the crest at 12 m (≈ 793 m) and the drop onto the straight |
| Laps | from rest, by the test autopilot (no turbo): Safari 33 s, Buggy 36 s, Hatch 39 s, Trail 42 s, Ridge 43 s, Wedge 44 s, real time. Rivals (AI, `?peace`, turbo): three laps in 95–99 s, no falls into the rift; after the flag they still take the jump at 75–84 km/h |
| Frame | on par with Mars (≈ 0.5 ms CPU per frame), fewer draw calls |

## Roadmap

1. **Authoring from Blender.** Read `ref_track_*` empties (or a curve) and `ref_prop_*` instances from a glb with folio-style conventions, so a map can be blocked out visually. `MapDef` stays the runtime format; Blender becomes one way to produce it.
2. **Tracks drawn in Paper.** A track sketch on the RCNG board, exported as a path, becomes control points (x/z from the path; y, width and surface from labelled stops). The lore and the track card share one source.
3. **Surface splat texture.** Move the terrain surface map into a data texture (folio's approach), so the ground's look and the physics read one texture. (Slice 12 gave the terrain a TSL material with baked noise, the trails, tyre marks, dust, spray and wet banks; see the README's [The look](../README.md#the-look).)
4. **Trails on Mars and the Moon.** Their natural roads are still ribbons; islands and mounds need a pass per world, and their dust colours a tune.
5. **More maps.** Point-to-point stages that reuse `Track` without `closed`. (Night is done: the day cycle.) (The lap picker is done: the garage's LAP step.)
6. **Ghost and leaderboard.** Record `{t, position, quaternion}` at 10 Hz on best laps and replay a translucent buggy.
7. **Draw calls.** Merge the 31 suspension-rig parts into one `BatchedMesh` per car, and the race furniture into the scenery instancing.
