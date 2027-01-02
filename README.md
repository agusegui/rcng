# RCNG

A build-your-car racing game, grown one validated slice at a time. Tyres, turbos, engines and add-ons each change how a car handles different terrain.

**Today:** six cars and an open-air paddock where you build them: paint, tyres, an engine of the car's own you upgrade part by part, turbo and shocks, each a trade-off you can feel on the lap. Then you arm them and race three rivals who are armed too.

- **Slice 1:** the tyre garage on a proving grid with six surfaces.
- **Slice 2:** a timed lap, **Red Mesa Loop**, built by a small map engine. Over 696 m it runs on asphalt, dirt, sand and a mud creek ford. Laps, sectors, best lap, start lights and a minimap are included.
- **Suspension rig:** a visible linkage (A-arms, coilovers, CV axles, tie rods and a working steering wheel) keeps the wheels attached to the body through jumps.
- **Slice 3:** a second car, **Safari 02**, a lifted rear-engine rally coupe. It is an original design drawn from the Car 02 reference on the Paper board, with no badges or lettering.
  - It has its own palette, body and rig, built from the shared rig script.
  - Car switching works in the garage (‹ › or V); the tyre stays mounted.
  - Best laps are kept per car.
- **Slice 4:** the **paddock** and the **builder**. The game boots in the paddock beside the Red Mesa start straight. It began as a striped tent; on 2026-12-12 the roof came off. It's now an open pad: the car on a turntable, a backdrop with the team sign between two floodlight masts, and bunting down the sides. The showroom camera looks down on the car at about 32°.
  - Six categories: car, paint, tyres, engine, turbo, shocks. Every part is a set of multipliers on the car spec, and each stock part is the identity, so a stock build drives exactly as before.
  - Hovering a card previews its stat deltas; the build sheet scores the build against the lap's surface mix.
  - Each car keeps its own build. Prices and tiers are shown, and everything is unlocked until prizes and a shop arrive.
  - **Each lap has its own set** (since 2026-12-17): a start arch and a paddock, modelled in Blender from Nano Banana 3 boards drawn over frames of the game. Red Mesa has a gate of two containers stood on end and a rally bivouac. Mars has a white tube arch and a rover-bay hangar. The Moon has a truss on two gold-foil landers and a service pad ringed with sandbags. The turntable, the deck and its ramp are the same everywhere. The start lights and the signs sit on marks in the model (`src/world/sets.ts`, `public/models/sets/<lap>.glb`). `?sets=0` brings back the procedural tent and gantry.
- **Slice 5:** **an engine per car.** Each car has its own engine family, designed for its bay with a hood-open concept and an upgrade sheet from Nano Banana 3.
  - The family suits the car: an iron straight-four/six in the buggy, an air-cooled flat four/six in the rear of the Safari, a rotary in the Wedge, a truck V6/V8 in the Trail, a twin-cam sixteen-valve four laid sideways in the Hatch, and a long-stroke overland four, also sideways, in the Ridge.
  - You upgrade it by parts: the **block** (more cylinders or rotors), the **cams** (ports on the rotary; they also repaint the covers) and the **intake**. That makes 27 engines per car.
  - The turbo brings its plumbing: headers from every port, the feed, the downpipe, the charge pipe to the intake, and its own tail tips.
  - Nothing passes through the hood. Every part is built inside its bay's measured envelope, and `rcng.fitCheck()` re-checks all 216 assembled combinations, pipes included.
- **Slice 6:** **the arsenal**: racing little wars. Four new builder slots under an **Arsenal** heading:
  - **Gun.** A swivel gun on a post that tracks whoever is ahead inside its arc. Choose the **Rattler** (wood stock, curved magazine), the **Twin Rattler** behind a riveted shield, or the six-barrel **Buzzsaw**, which spins up before it fires.
  - **Rockets.** A pod on each side, fired left, right, left… Each tube rearms on its own, and the rounds sit visibly in the tubes. **Darts** fly straight, **Hornet Pods** lean toward a target, and **Seekers** lock on.
  - **Bombs.** Dropped from the back. They're red, about 0.6 m across, and glow red with a blink that quickens once they're live, so they show from the road camera. **Pucks** sit and wait, **Barrels** roll after you on a short fuse, and the **Cluster Can** pops open into four bomblets.
  - **Armor.** **Grille Kit**, **Riveted Plates** or **Juggernaut** (with a ram on the nose). Each tier adds hull and shrugs off part of every hit, but adds weight: launch and top end drop.
  - Every car has its own brackets, built off its structure to its hard points (`arms` in `vehicles.ts`), and its own armour pieces fitted to its panels. Hovering an armour card tries it on in the paddock.
  - **Blasts** are folio-2025's explosion: every car in the radius is thrown out and up, and its fireball is folio's, ported. Bombs caught in a blast go off in a chain.
  - At zero hull you are **wrecked**: the car burns dark for 3 s, then comes back on the road with a blinking shield. A hard **ram** hurts the car that was hit (double with a ram nose).
  - **Three rivals** race the lap from the grid with their own loadouts and fight each other as much as you. There are six regulars, one per car: Sidewinder (Buggy), Dune Baron (Safari), Neon Knife (Wedge), Big Iron (Trail), Lamplighter (Hatch) and Cold Front (Ridge). The three after your car in the line-up take the grid, wrapping round, so every car meets every other; `?rivals=hatch05,ridge06` (car ids or names) picks them outright. On the proving grid they are parked target dummies.
  - The HUD shows hull, the three weapons with ammo and rearm, a lock bracket, name tags with hull, hit markers, a kill feed and wrecks (see [The HUD](#the-hud)). All sounds are synthesised (M mutes).
- **Slice 7:** **drive modes.** Every car has a transfer case, and you shift it on the move with X, as in a real 4x4:
  - **2H, Normal.** High range, and only the car's own axle is driven: the rear, or the front on the transverse Hatch and Ridge. Tall gearing keeps the revs low, so the car is quick and smooth on firm ground.
  - **4L, 4x4 Low.** Low range, all four wheels driven, centre locked. It pulls from a crawl up steep climbs and through sand and mud. The limiter cuts in around 65 km/h, though (62 for a stock Buggy), and on grippy ground the locked centre binds in turns.
  - The mode works through the parts. The engine's character (Nm per hp) decides how badly 2H lugs on a climb, and its top end sets 4L's limiter. The tyres decide how long 2H holds on loose ground: Mud-Terrains stay in 2H through the ford, Sand Paddles stay in 2H on the wash, and Streets bog. They also decide how much 4L binds on tarmac. See [Drive modes](#drive-modes).
  - The HUD shows a 2H / 4L switch and a tach to the engine family's redline. When the ground asks for the other mode, that side of the switch blinks red. Rivals shift too.
- **Slice 8:** **drift**, kept simple. Brake while steering and the tail swings out; hold the throttle to keep it out; the car catches itself. There is no drift button, mode or score. Sliding is the quick way round a hairpin, at the cost of speed. A sliding tyre throws up dust (rubber smoke on tarmac), and hisses (it squeals on tarmac). See [Drift](#drift).
- **Slice 9:** **Mars Crater Run** (`?map=mars`), the second lap and the first world worked up from Nano Banana 3. A performance-first brief (flat colours, few cheap pieces, no realism) produced a concept, a top-down track plan and a prop sheet; the lap, the terrain and a nine-prop Blender kit were built from them. It is 1.06 km and built for the cars as they are now:
  - a **basalt start straight** for 2H, turbo and fighting;
  - a **canyon jump**: a half-width kicker before a railed bridge;
  - a **frozen lake**: a frosted road (snow grip) through an S and a tight hairpin, with bare ice off it, so slide it or skate;
  - a **24% climb onto a crater rim** (4L if you arrive slow) and a wrap round the rim with the bowl on the inside;
  - **ochre dune rollers** back to the line.
  - Gravity is normal with wheels down, so grip, 2H/4L and handling stay as tuned, and **0.55 g in the air**, so jumps and crests float. Fall into the crater or the canyon and you're put back on the road. See [docs/MAP_ENGINE.md](docs/MAP_ENGINE.md#mars-crater-run).
- **Slice 10:** **car sounds**, synthesised as you drive, with no recordings. The engine is a subtle bass hum, in a hall reverb, that glides through the gears of an automatic gearbox (sound and tach only). The tyres sound on each surface, there are whines and the turbo, and landings thump. Rivals are heard from where they are. See [Car sounds](#car-sounds).
- **Slice 11:** **Moon Rift Run** (`?map=moon`), the third lap, built straight from the Moon concept (the other half of the Mars NB3 pair) with no new generations; the base props, lander included, are modelled by hand. It is 931 m:
  - a **base straight** past the domes, the dish and a lander on its pad, with the Earth up in a black sky;
  - a **west loop and S**, then a hairpin;
  - the **rift jump**: a full-width kicker off the rift's raised lip, 7 m of open rift, and a landing deck lower down. Flat out, every car clears it; lift and you drop in, then crawl out the rift's south end in 4L (or take a run at it) or press R;
  - a **fast sweeper round a frozen basin**, with bare ice outside the exit;
  - a **dirt climb up the ridge** and a crest that floats you down onto the straight.
  - Normal gravity on the ground and **0.35 g in the air**. See [docs/MAP_ENGINE.md](docs/MAP_ENGINE.md#moon-rift-run).
- **Slice 12:** **the look**: the low-poly world made to feel lived in, without chasing realism and while staying cheap in a browser. It is on by default; `?classic` brings back the look before it. See [The look](#the-look).
  - **Ground:** the terrain is smooth and carries procedural detail (pebbles, grit, wind ripples on sand, cloud shadows), from noise baked once into a texture.
  - **Trails:** off the tarmac the road is a trail worn into the ground, not a ribbon laid on it. Its edges wander, its wheel lines are ruts, and its relief (washboard, holes) is felt by the wheels and in the pad. Every car leaves tyre marks that last the race. Nature stands in it: a cactus, an outcrop the road splits round. A kicker on natural ground is an earth mound. Tarmac keeps its precise shape.
  - **Water:** the creek has depth: it darkens as it deepens, waves run in to the shore, and the banks are wet. A car through the ford throws spray and leaves a foam wake.
  - **Day and night** follow the system's light or dark mode. H steps through the system, the local hour, day, dusk, night and dawn, and remembers the pick. At night every car has headlights. Mars and the Moon keep their own skies.
  - **Dust:** loose ground thrown up by the wheels hangs in the air and drifts, so behind a pack the road is hard to see.
  - **Post:** bloom, a tilt-shift in the isometric view and the paddock, a colour grade, FXAA.
  - **Quality:** the paddock's QUALITY dock picks Low, Medium, High or Ultra, or leaves it to Auto, which steps down on a slow machine. Every tier draws the same world.

- **Rendering:** Three.js WebGPU (falls back to WebGL2).
- **Physics:** Rapier raycast vehicle. The handling is ported from [folio-2025](https://github.com/brunosimon/folio-2025) by Bruno Simon (MIT, see `THIRD_PARTY_NOTICES.md`).

## Run

```bash
pnpm install
pnpm dev            # http://localhost:5173   (?debug tweak panel, ?map=mars|moon|redMesa a lap without saving it (the garage's LAP step picks and remembers one), ?map=proving surface grid,
                    #  ?rivals=0 drive alone, ?rivals=<car|name,…> pick them, ?peace weapons silent, ?mute,
                    #  ?view=chase|iso road camera, ?fps frame stats, ?ui=kit the HUD kit on a bench,
                    #  ?classic the look before slice 12, ?time=day|dusk|night|dawn|clock|cycle, ?ao contact shadows,
                    #  ?quality=auto|low|medium|high|ultra a quality tier without saving it,
                    #  ?ground=0 ?trail=0 ?dust=0 ?softshadow=0 ?look=0 one part of the look off, ?webgl the WebGL 2 fallback,
                    #  ?players=2|3|4 split screen: P2 on the arrows, P3 and P4 on pads 1 and 2,
                    #  ?meme meme mode: the voice notes on top of the game's voices, and Red Mesa's meme song)
pnpm build          # typecheck + production build
pnpm optimize       # art/export/**/*.glb → public/models/** (meshopt)
```

## Controls

| | Keyboard | Pad: PlayStation (Xbox) |
|---|---|---|
| Gas / brake, then reverse | W S / ↑ ↓ | R2 / L2, analog (RT / LT) |
| Rev on the grid (clutch in until the lights go green) | W | R2 (RT) |
| Steer | A D / ← → | left stick, on a curve (`data/pad.ts`) |
| Turbo charge (3 a lap, refilled at the line) | Shift | ○ (B) |
| Brake; while steering, a slide (handbrake) | B / Ctrl | □ (X) |
| Jump (all hydraulics); flips the car back over | Space | ✕ (A) |
| Fire the gun (hold) | F or J | L1 (LB) |
| Fire rockets (hold: tube after tube) | E or K | R1 (RB) |
| Drop a bomb | Q or L | △ (Y) |
| Drive mode: 2H ↔ 4L | X | d-pad ↑ |
| Respawn (at the last checkpoint on a lap; in the tent, back on the deck) | R | d-pad ↓ |
| Road camera: isometric (default) / chase | C (remembered) | R3 (click the right stick) |
| Look round / zoom camera | drag (eases back) / wheel (kept) | right stick (eases back when let go) |
| Pause: resume, controls, restart, paddock | P | Options (Menu) |
| Start the lights | Enter, or throttle at the grid | R2 (RT) |
| Restart from the grid | Enter | in the pause menu |
| Paddock ↔ race | G; Enter or the Race button leaves the tent | in the pause menu; Options (Menu) leaves the tent |
| In the paddock: previous / next part (on the MODE and LAP steps: load the other mode, the previous / next lap), previous / next category | ← → / ↑ ↓ (or A D / W S) | left stick or d-pad (repeats while held) |
| In the paddock: go on (buy the part in focus, else the next step: mode, lap, car, parts, race) | | ✕ (A) |
| In the paddock: back | | ○ (B) |
| In the paddock: previous / next step | | L1 / R1 (LB / RB) |
| In the paddock: buy the part in focus; on a fitted part, sell it (press twice) | B (P2 on the arrows: ,) | □ (X) |
| On the podium: the next cup lap / the paddock | Enter / G | ✕ (A) / ○ (B) |
| Camera panel: set the road camera by orbiting it (remembered) | Esc | |
| Single-corner hydraulics | 1 2 3 4 | |
| Next / previous tyre | T or ] / [ | |
| Mute | M | |
| Voices off / on (remembered; with `?meme`, meme mode) | N | |
| Radio: the next station (LOCAL → songs → ALL → OFF) | Y | |
| Time of day: system → local hour → day → dusk → night → dawn (remembered) | H | |
| Next car | V, or ‹ › in the paddock header | |

**The Controls screen** (CONTROLS in the paddock's dock, or in the pause menu) draws the pad or the keyboard with what every button does. It opens on what you're holding; ← → turn its pages (PlayStation, Xbox, keyboard, two on one keyboard). It's live: a pressed button lights up with its row, in that player's colour. What each pad button does is one table, `src/data/controls.ts`: the inputs, the key strip on the grid and this screen all read it. It has two layers, the road's and the menus', and a button held from one into the other does nothing until it's pressed again.

**Pads.** Any pad the browser maps to the standard layout works: the DualSense, the DualShock 4, Xbox pads and most Bluetooth pads, in Chrome, Edge or Safari. Pair it with the Mac first; the browser shows it to the game at the first button press. Firefox leaves some pads unmapped, and the pod then says `PAD: TRY CHROME`. The first pad touched is P1's and stays P1's (`src/core/Pads.ts`); alone on the road, another pad takes over once P1's has been still for 3 s. The key strip on the grid draws the pad's own buttons. If a pad drops out mid-race, the race pauses; the first button pressed on it again gives it back its seat. Rumble (Chrome, Edge, Safari) follows the camera's shake (shots, rockets, blasts, rams), plus hits taken, landings and the 2H / 4L clunk. It only runs while the pad is driving. A pad press can't start the browser's audio, so a pad-only player sees `CLICK FOR SOUND` until they click once. Tuning (deadzone, steering curve, look speed, rumble) is in `src/data/pad.ts` and live under **Pad** in `?debug`.

**Split screen.** Two to four players share one screen, with no server, and no keyboard needed: in the paddock, press ✕ (A) on another pad and it joins, with a buzz in the hands that joined. ○ (B) or Create (View) leaves. With one pad and a keyboard, Create (View) on the pad gives it a seat of its own and leaves P1 on the keys. P (or the `+ P2` chip, bottom left) adds a driver on the keyboard's right half instead, and P1 then drives from the left half. Each guest's chip has ‹ › to pick a car no one else has and × to leave, and shows their vault and their pad. The seats last the browser tab. The field is always four cars, so each player takes a rival's place on the grid. Each player has their own view, pod, key strip, camera (iso or chase), lap, sectors and respawn. The race ends once every player has the flag, or 30 s after the first one does. Enter, G, M, N, H, V and T stay with P1; any player's pad can pause, restart, start the race and go back to the paddock.

**The bench.** The paddock's builder and the car on its deck belong to one player at a time. Whoever touches the builder's keys (← → ↑ ↓, the stick, or buy) takes the bench. That first press only hands it over: their car rolls onto the deck with their build, the builder wears their car's skin, and the vault well shows their tag, credits and buy key. After that their keys work the builder exactly as P1's do: they pick their car on the car step and fit, try, buy and sell parts. Their chip is lit. ○ (B) hands the bench back to P1. It also goes back before every race, and when the player at it leaves.

| Split keyboard | P1, left half | P2, right half |
|---|---|---|
| Drive / steer | W A S D | ↑ ← ↓ → |
| Turbo · brake · 2H / 4L | Left Shift · B · X | Right Shift or I · , · O |
| Jump · respawn · camera | Space · R · C | U · / · . |
| Gun · rockets · bomb | F · E · Q | J · K · L |
| Hydraulics | 1 2 3 4 | |

Each view draws its own shadows and runs its own post at its own size, so four views cost about one full screen of pixels, plus a scene and shadow pass per view. Measured on an M4 Mac in Chrome, 4210×2644 canvas at device pixel ratio 2: about 72 fps alone, 64 with two players, 49 with four.

**The road camera is isometric**, in the spirit of the top-down arcade racers. It looks along a fixed compass diagonal, 45° round from straight behind the start, so the opening run goes diagonally up the screen. It sits about 40° down, about 54 m out, with a 22° lens, so it reads nearly flat. The track scrolls under the car and the camera never turns. It leans toward where the car is going and pulls back a little at speed. C switches to the chase camera and remembers the choice (`rcng.view`). Chase sits low and long: 22° down from 12.5 m through a 48° lens, with the car in the lower third, so the road runs out to the haze. It used to sit 29° down with the car mid-screen, which showed about 30 m of road ahead. Drag to look around (it eases back); the wheel moves the camera in or out and keeps it there. A farther view pushes the fog back and grows the shadow area to match (`Stage.setViewDistance`). In chase the shadow area leans ahead of the car, so the road coming up has its shadows before it's close. Weapon sounds are heard from the point the camera looks at, not from the camera.

**The camera panel** (Esc on the road) sets either view by hand, on the live picture. Drag to orbit (round the car, and up or down), scroll to move in or out, and right-drag (or ⌥-drag) to move the car up or down the screen. Its rows show each setting and set it too, the lens included, with a tick where the view ships. The tabs (or C) pick the view. Nothing stops while it's open, so a setting can be tried at speed. Every seat in a view shares its settings. The device keeps only what differs from the defaults (`rcng.camera`), so a better default still reaches every setting nobody changed, and Reset goes back to them. Defaults and ranges are in `src/render/cameraViews.ts`. The new chase shows more of the world for a little more work: on the start grid at High, 9.2 ms a frame against the old chase's 8.7, and 345 draw calls against 333.

**Jump** is an upward kick through the car's centre of mass, a quarter of `wheels.jumpVelocity` for each wheel in contact. The car leaves without its spin and flies without drag, so every car hops level and lands the way it was going, at the speed it had. Apex ≈ 1.8 m, matching folio's hop. Folio extends the suspension 1.6 m instead, which no visible linkage can follow.

`?car=safari02` picks the starting car. Otherwise the game loads the last car you chose, which is stored as `rcng.car`. Swapping cars on a lap puts the new car back on the grid.

## The cars

| | Buggy 01 | Safari 02 | Wedge 03 | Trail 04 | Hatch 05 | Ridge 06 |
|---|---|---|---|---|---|---|
| Body | open-top buggy, roll cage, visible steering wheel | closed coupe, fastback, roof rack with a spare | closed wedge coupe, two-tone, black canopy and hatch | open-top 4x4 pickup, roll bar, snorkel, visible steering wheel | lifted 3-door hatch, box flares, four-lamp bar, roof basket with a spare | lifted 5-door crossover, black arch cladding, light bar in the lower grille, roof box on bars |
| Wheelbase / track | 2.13 m / 1.66 m | 2.30 m / 1.60 m | 2.25 m / 1.78 m | 2.30 m / 1.60 m | 2.42 m / 1.70 m | 2.66 m / 1.70 m |
| Engine | front, under a rear-hinged hood with a scoop | rear, under a lid hinged at the roof | front, under a hood hinged at the cowl | front, under a hood hinged at the cowl, with a raised dome | front, under a hood hinged at the cowl | front, under a hood hinged at the cowl |
| Centre of mass | mid-wheelbase | 0.15 m behind it (rear engine, ~57% rear) | 0.13 m ahead of it (rotary over the front axle) | 0.07 m ahead of it (empty bed) | 0.06 m ahead of it (engine over the front axle) | 0.06 m ahead of it (engine over the front axle) |
| Drive | engine 377, top speed 12, steering 0.50 | engine 402, top speed 13, steering 0.46 | engine 415, top speed 13.8, steering 0.44 | engine 428, top speed 12.5, steering 0.48 | engine 409, top speed 13.3, steering 0.50 | engine 418, top speed 13, steering 0.48 |
| Stock, tarmac, no turbo: 0–100 / top km/h | 0.90 s / 122 | 0.73 s / 129 | 0.70 s / 135 | 0.72 s / 129 | 0.88 s / 135 | 0.85 s / 128 |
| Biggest engine, no turbo: top km/h | 149 | 168 | 180 | 159 | 170 | 155 |
| Autopilot lap (Red Mesa, all-terrain; before the cars were made quicker) | 44.90 s | 43.52 s | not timed yet | not timed yet | not timed yet | not timed yet |

All six cars use the same suspension geometry and rest height, so every tyre fits every car; the Wedge, the Hatch and the Ridge only set their wheels wider. Specs are in `src/data/vehicles.ts`.

## The builder

Parts live in `src/data/parts.ts`, builds and the build sheet in `src/data/build.ts`, liveries in `src/data/paint.ts`. Each part has a trade-off you can measure in the sim:

**Turbo is rationed.** A press of Shift lights one charge: about 2 s of boost once the turbo has spooled, then it bleeds off at the turbo's rate. Holding the key doesn't add more, and a press while a charge burns is ignored. A lap holds three charges, refilled when you complete it at the line (a cut lap doesn't count). On the proving grid, where there is no lap, one charge comes back every 10 s. Rivals get the same three, spread over their lap. The numbers are `turboCharges` in `src/data/parts.ts`. Off boost a stock Buggy runs at about 120 km/h; a charge takes it to about 195 for a couple of seconds.

| Slot | What it changes | The trade |
|---|---|---|
| **Engine** (block × cams × intake, `src/data/engines.ts`) | force multiplier blends from `torque` (off the line, and on boggy wheels) to `power` (at speed); the band between them; top speed; steering weight; how deep 2H lugs (Nm per hp) and where 4L's limiter sits | Bigger blocks add both but weigh on the nose (the Trail's big-block steers at 0.86). Rally cams trade top end for low-down pull; race cams the reverse, with a wider band. Stacks rev; the twin intakes add a little of everything. |
| **Turbo** | boost gain × the car's `boostMultiplier` while a charge burns; spool and bleed times shape each charge | Big Single is huge once lit but takes a second to wake (its charge lasts that much longer, so ask early). Anti-Lag's charge lingers after it ends. |
| **Shocks** | spring rate, damping, side friction (body roll), rest length (ride height, calibrated in-sim) and coil colour | Coilovers sit 8 cm lower and are flat on tarmac but bounce on whoops. Long-travel bypass sits 8 cm higher and soaks whoops but rolls. |
| **Tyres** | grip, flow and traction per surface (below) | how long 2H holds on loose ground, and how much 4L binds on tarmac ([Drive modes](#drive-modes)) |
| **Paint** | 5 palette cells (body, accent, stripe), repainted at runtime | five liveries per car, plus custom swatches |
| **Arsenal** (gun, rockets, bombs, armour; `src/data/arsenal.ts`) | Firepower and Hull on the build sheet; armour's `load` divides engine force | Firepower costs nothing on the lap, but armour does: Juggernaut nearly doubles a bare car's staying power (+85 hull, −22% per hit) and divides engine force by 1.15 (the sheet shows about −8 launch and −9 top end). |

The stock engine (first block, street cams, first intake) is the identity, so a stock build drives exactly as before. The launch figures measured for the old shared engines no longer apply; the families still need their launch runs.

**You can see what's fitted.** Each car's engines are low-poly models (`public/models/engines/<car>.glb`) bolted into its bay, with the turbo's plumbing generated between the parts' ports (`src/vehicle/Plumbing.ts`). The Block, Cams, Intake and Turbo tabs open the hood and move the camera in close, looking down into the bay. A rear-engined car (Safari 02) turns round on the deck to show its lid. Hovering a card tries that part on in the bay without fitting it. The engine idles on its mounts and rocks under throttle. Bays, fit envelopes, mounts and exhaust tips are specified in [`docs/ASSET_CONTRACT.md`](docs/ASSET_CONTRACT.md#engine-bay).

**Picking the mode.** The builder's steps are 01 MODE, 02 LAP, 03 CAR, 04 PARTS, 05 RACE, and a first visit opens on MODE. **Free Range** has every part open, no money and any lap; after a race, ↵ runs the same lap again, so you can work on a setup. **Tournament** is [the cup](#the-cup): lap by lap, buying parts with what you win. The pick is remembered (`rcng.mode`; Tournament until you choose). Each mode keeps its own builds, and switching reloads the paddock as a lap switch does: Tournament goes to the lap the cup is on, Free Range stays where it is.

**Picking the lap.** The LAP step's cards are the laps. Each shows its outline from above (with a break where the Moon's rift leaves no road), how the current build fits it against stock, and this car's best lap there. The loaded lap wears the red ring. Hovering a lap scores the build against it on the sheet. Picking one (click, or ← →) remembers it (`rcng.map`) and reloads into that world's paddock under a short dark curtain with the lap's name, then reopens on the LAP step with the same car. A world isn't swapped in place, because its terrain, colliders, race and the HUD's map are all built for one lap; a fresh page builds the next one in under a second. `?map=` still picks a lap for one visit without saving it, and a pick made from such an address keeps the address in step.

The build sheet's **lap fit** is a heuristic, not a simulation. It weighs each terrain rating by how much of the lap is tarmac, dirt, whoops, sand and mud (`Track.mix()`), relative to the stock build. On Red Mesa, which is a third tarmac, the diesel nets about ±0% and the coilovers about +7%. On a muddier map the ranking would change.

## The cup

This is the **Tournament** mode. Free Range skips all of it.

Each car is bought, so every race is worth something. Money and the cup's rules live in `src/data/economy.ts`, which is the schema the rest reads.

**The cup is four rounds:** the Desk, then Red Mesa, Mars and the Moon, one race each. Every racer, rivals included, starts with a vault of 2,500 cr. After a race each racer is paid on their own:

| Prize | Credits |
|---|---|
| Purse, by place (1st to 4th) | 3,000 · 2,000 · 1,400 · 1,000 |
| Each wreck dealt | 300 |
| First blood (the race's first wreck) | 500 |
| Fastest lap | 600 |
| Clean race (never wrecked) | 400 |

Places also score cup points (10 · 6 · 4 · 2). After the Moon, the cup's top three take a bonus (5,000 · 3,000 · 2,000) and a trophy, and the next cup starts with the vaults as they are. Only the lap the cup is on pays. Any other lap is practice: the slip shows what everyone did, and nothing is paid.

**Parts are owned per car.** The stock part in each slot is free and always fitted when nothing else is. In the paddock, a card you don't own shows its price. Stepping onto it (← → or a click) puts it in focus and tries it on, and its readout offers `B BUY` in the car's lamp colour, or `NEED` and how much is missing. B (or a second click) buys and fits it. A part you own is fitted at no cost. B on a fitted part arms `B SELL +N?` (half the price back), and a second B sells it and puts the stock part back. The vault, the cup and the round sit at the top of the build sheet.

**Rivals earn and buy too.** At the start and after each race, each rival works down its own list (`rivalPlan`): its signature weapons and armour, cheapest first, then engine, turbo and shocks. It buys for as long as its vault covers the next part. When it can't, it saves for that part instead of skipping to a cheaper one. What it owns is what it races next.

**The podium.** When the race ends, the top three are set on a pallet podium 18 m past the line, the rest on the grid, and confetti fires from its tyre stacks. After the Moon, the steps go to the cup's top three, not the race's. The camera holds on it above the result slip: your place, the ladder (gap, what each racer did, what they were paid), and your vault's receipt counting up from what it was. On the cup's last round the ladder shows each racer's places by round, their points and their cup bonus, and the corner keeps your trophies. Enter takes you to the next cup lap's paddock, opened on the parts. G goes to this lap's paddock.

The podium is a Blender set like the start arches (`art/podium/build_podium.py`, `public/models/sets/podium.glb`, 3,084 tris). Markers give each step's deck, the step and tyre colliders, and the confetti spouts.

Every player at the screen has a vault of their own (`p1` to `p4`). Each is paid like anyone, shops at the bench, and races what their vault owns, so a cup compounds for everyone. With more than one player, the slip's hero is the best-placed player's place, with their stamp, and the receipt becomes one line per player: their car, what they were paid, where they stand in the cup, and their credits counting up. A vault belongs to the player, not the seat number. When a player leaves, the seats behind move up with their vaults, cup points and places, and the leaver's record waits in the back seat for whoever joins next. The career is kept in `rcng.cup`. Free Range turns the economy off: every part is open, its own builds (`rcng.build.<car>`) apply, and races pay nothing. `?free` opens it for one visit without changing the saved mode.

## The HUD

The UI is a skeuomorphic dash kit: every car's HUD is the cluster it would have from the factory. It has its own housing moulding, bezel metal, gauge ink, lamp and LCD colour (`src/ui/kit/skins.ts`). It's designed in Paper (file RCNG, page "UI — Dash v3 · Grid"), on a 4 / 8 px grid at 1:1:

- **Spacing:** housings, gaps and padding are multiples of 8 px; lamps, windows and insets are multiples of 4.
- **Radii:** they nest from glass 4 to bezel 8 to housing 16.
- **Type:** labels are Archivo Narrow at 10 px, gauge numerals Archivo Narrow 600. LCD digits are Doto (10 / 20 / 30 px on the console; the race pod follows its own board, 6 to 16 px). Baselines come from measured cap heights.
- **State:** shown by colour only, on one shape. Lit means "this one"; red means trouble.

On the lap the HUD is compact for now. It has three parts:

- **The pod** (420 × 112, top-left; Paper board "Kit — Pods with nav · all skins") is ringed by a bevel in the player's colour. It has two round eyes with the same bezel:
  - **The tach** shows the engine's scale, the speed on a drum and the seat number. Its ring is the three boost charges: lit ones are ready, a draining arc is the charge burning, and a dim one is coming back.
  - **The nav** is heading-up and short-range, with your car as the arrow low in the middle. The next 140 m of road is lit, the 140 m after that is dimmed, and the rest of the lap is a ghost. The next corner's pace note (for example **2R**, a 2-rated right on the rally scale, 1 = tightest) sits as a tag on its apex. A faint "THEN 4R" shows the corner after, and the distance to the apex is under the car. Its ring counts the race's laps.
  - **The Wedge** has two pixel screens instead: rev columns, boost and lap pixels, and the route rasterised to dots.
  - **Between the eyes** are the DRIVE switch (2H | 4L) and the LCD. The LCD shows your place and a 20-character message line: start lights, GO, wrong way, missed CP, sector splits, lap times, wrecks. Otherwise it shows the gap in seconds to the car ahead ("+1.20 TO 3RD") or, when you lead, to the car behind ("LEADING +2.4").
  - **Below and beside** are ten hull cells, and four arm slots (icon, count, magazine bar): the gun shows RLD while reloading, empty is a red 0, and a homing lock brackets the rockets. The fourth slot is drawn but nothing fills it yet.
- **The console** (336 × 128, top-right) is the race's own hardware, in neutral graphite. It shows the track map turning with the camera, the lap clock, the running order of all four cars, and the kill feed.
- **The world layer** holds rival tags, the rockets' lock bracket, hit markers and the red edge when you're hit. Tags never draw under the pod or the console: a blocked tag moves to the car's side, and a blocked lock moves its LOCK chip below the box.

The garage uses the same kit, in the selected car's skin. The category rail is a column of preset buttons with lamps, each part card is a faceplate with its stats as segment cells, and the build sheet is an LCD.

How it's put together (`src/ui/hud`):

- **Contract:** each frame the game reads a driver's car, fight and lap into one plain `DriverSignals` object (`signals.ts`). Instruments only see that, never `VehiclePhysics` or `Combatant`.
- **Kit:** `src/ui/kit` holds the parts: `Eye` (bezel and arc ring), `Tach`, `Pixels` (the Wedge's screens), `ModeSwitch`, `Cells`, `CountWindow`, `icons`, housings and wells. Each draws once into an SVG `Sheet` and keeps only its moving nodes. An update writes to the DOM only when a value changes. Each car's pod colours are `skin.pod`.
- **Modules:** the pod and the race console are housings with named slots, and each job on them is a module (`modules.ts`). The pod has two eyes and a middle (`Pod.ts`): `tach`, `switch`, `lcd`, `hull`, `arms` and `nav` (`podModules.ts`). The console has the map's round end and the screen's glass (`Console.ts`): `map`, `clock`, `order` and `feed` (`consoleModules.ts`). A layout fills the slots. A slot takes one module, or columns of stacked ones: `middle: ['switch', 'lcd', 'hull', '|', 'arms']`. Every mode uses `raceLayout` and `raceUnitLayout` today, so a new dash is a new layout, not a new drawing. A module draws once from its place's top-left and is fed its slice of the signals.
- **Nav:** `Nav.ts` reads the road ahead from the track samples and the pace notes, and draws it two ways (`NavEye` in perspective, `NavScreen` in pixels). `src/race/PaceNotes.ts` turns a track's curvature into calls once per map, grading each bend by its tightest radius and splitting long sweepers where they open up. Red Mesa reads 4L, 5L, 2L, 2R, 4L, 3L, 4L.
- **Assembly:** `Hud.ts` is the only file that knows the game. It routes race and combat events to each pod's message line and to the console feed. `layout.ts` places one to four seats: 2P stacks the views with the console on the seam, and 4P uses quarters with a centre pod at the cross. Only one seat is driven today.
- **Running order and gaps:** `src/race/Standings.ts` tracks every car's progress round the lap, because `Race` follows only the player. It logs when each car first reached every metre, so a gap is how long ago the car ahead was where you are now. `Race.laps` (3) is the race length the nav counts. Closing the last lap is the flag: the race goes to `finished`, finished cars keep their place, and `race.classification` holds the result (see [the race](docs/MAP_ENGINE.md#race)).
- **Bench:** `?ui=kit` shows all six skins with fake signals and no game, for checking every skin at 1:1.

## How tyres change handling

Every wheel raycasts the ground. The collider it hits reports a **surface** (`src/data/surfaces.ts`), and three numbers come out of each contact:

- **Grip.** `frictionSlip = base × surface.grip × tire.grip[surface]`. This decides how hard you can accelerate, brake and corner before sliding.
- **Flow.** `surface.flow × tire.flow[surface]`. This scales engine force and top speed: flotation and rolling resistance. Low flow also adds coasting drag, so sand and mud bog you down.
- **Traction.** A driven tyre can carry `traction.capacity × surface.grip × tire.grip[surface] × its share of the load` of the pull (`src/data/drivetrain.ts`). Beyond that it spins, and a spinning tyre loses side grip too. That is why the drive mode matters: 2H asks its two tyres for double.

The tyre's `lateral` value scales side-friction stiffness, and its radius changes ride height and gearing. Each tyre's grip per surface is on its builder card.

## Drive modes

Folio's car drives all four wheels alike, and nothing limits its pull: in that physics a 2WD car would drive exactly like the 4WD one, and with folio's speed governor even a 20° climb barely slows it. So the transfer case (`src/data/drivetrain.ts`, applied in `VehiclePhysics`) brings in three effects:

- **Traction** (above). 2H's two tyres carry double, so they spin on sand and mud. In 2H the wheels that aren't driven also get shoved through soft ground and drag (`traction.plough`, only where flow is below `traction.soft`, so not on hard-pack).
- **Lugging.** Tall gearing means that at a crawl the engine sits below its torque. From a standstill, 2H gives about half its pull (less for a peaky engine, more for a torquey one, by Nm per hp), so a steep climb taken slowly in 2H bogs down. 4L spins the engine 2.4× faster and pulls fully from walking pace. Carry speed at a hill in 2H, or crawl it in 4L.
- **Low range.** 4L multiplies the pull by 1.6 and spins the engine 2.4× faster, so it cuts out at the redline speed ÷ 2.4. Shifting into 4L at speed over-revs the engine, which brakes the car down to the limiter. Lifting off in 4L brings engine braking, which grows with the block's torque, and down a hill the limiter holds the car: hill descent. On grippy ground the locked centre binds: in tight turns the fronts scrub wide and the car slows, more with Streets and not at all with Sand Paddles.

A shift cuts the drive for 0.3 s (into 2H) or 0.5 s (into 4L). The grid, a restart and a new car all start in 2H. Mid-lap respawns keep the mode. The hint never reads the surface alone: in 2H it lights when the driven pair spins while slow, or when the car is slow facing up a climb; in 4L it lights when the car sits on the limiter on ground two tyres could hold. Rivals read the road about 30 m ahead, carry their speed into the soft stuff on 2H, shift once they've slowed into 4L's range, and shift back once firm road lies ahead.

The stock cars were made quicker on 2026-12-29 (about 45% more force, 60% more speed off boost, 30% on it, 40% more grip and brakes), so that a car with no parts is already lively and parts add to that. Measured on 1.2 km strips in the sim since then (stock Buggy, All-Terrains, full throttle from rest, km/h after 7 s):

| | 2H | 4L |
|---|---|---|
| Tarmac | **122** (0–60 in 0.47 s) | 62 (limiter) |
| Dirt | **110** | 62 |
| Sand | 55 | **61** |
| Mud | 40 | **60** |
| Mud, Mud-Terrains | **77** | 62 |
| Sand, Sand Paddles | **110** | 62 |
| Mud, Streets | stuck | **59** |
| 25° dirt from rest | **81** | 61 |
| 10° / 18° sand from rest | 46 / stuck | **58** / **51** |

The figures in this paragraph are from before the cars were made quicker (2026-12-12). Launches stayed close to the old all-wheel times: 0–60 in 0.65–0.77 s across the six cars, 0.03–0.15 s slower than before. The front-drive Hatch loses the most (0.77 s against 0.62 s), because weight comes off its driven wheels. A turbo charge is not traction-limited (it stays the burst it was tuned as): 0–120 in 1.32 s against 1.37 s before (charge lit at 1 s). On Red Mesa (sand 448–528 m, mud 529–565 m, the steepest climb 12%), three rivals that shift lapped in 27.9, 28.3 and 28.0 s, against 25.5, 25.2 and 28.6 s with the old physics: about 1.6 s slower on average, mostly in the wash, where 4L tops out below the old 53 km/h. Laps vary ±2 s from run to run as the rivals bump each other. The climb is gentle enough for 2H, so on this lap 4L pays off in the wash and the ford. A steeper map would make the hill call too. Tuning is live under **Drive modes** in the `?debug` panel.

## Drift

Folio's tyres (Rapier's ray-cast vehicle, unchanged) keep their full grip past the limit, so a slide never feeds itself. A locked rear wheel only brakes: 70 km/h drops to 27 in half a second, and the car turns no more than 9°. At full lock under power, the fronts run out of grip first and the car pushes wide. `src/data/drift.ts` adds four things, applied in `VehiclePhysics`:

- **Breakaway.** Past 6° of slip, the rear tyres let go, down to 70% of their grip at 20°. Ordinary cornering never gets there, so grip driving is unchanged.
- **Handbrake.** The brake held with the steering past half, above about 18 km/h, rolls the fronts and drags the rears lightly at half their grip. Below that speed, or braking straight, the brake is a brake.
- **Self-steer.** In a slide the front wheels turn toward the way the car is going, as caster turns a real car's, and you can see them do it. This is what makes a slide catchable on keys. Without it every flick spun the car.

On a rear-driven car in 2H (Buggy, Safari, Wedge, Trail), full throttle takes up to 25% more rear grip in a slide, so the throttle holds it and lifting tightens it. In 4L the throttle doesn't help and the limiter keeps the car slow: a flick barely turns it (10°). The front-drive Hatch and Ridge hold a slide on the steering instead.

- **The catch.** A slide still opening past 30° has its spin damped, fully by 60°. The faster the flick, the more it spun: from about 90 km/h, now an ordinary speed, every car came round to a stop. Now a 0.3 s flick on dirt from 65, 90 or 110 km/h slides all six cars 29–46° and they drive out of it (2026-12-29).

Measured on a flat pad before the cars were made quicker (stock Buggy, All-Terrains, 2026-12-12): a 0.3 s flick at 65 km/h on dirt, then 30% steering on full throttle, gives β (the body's angle to its travel) of 44°. It stays over 20° for about a second and comes back by itself (lifting off: 38°, half as long). At full lock under power, cornering is the same as before: β −3°, 68 km/h on tarmac and 62 on dirt. Turning 162° from 65 km/h on dirt takes 2.3 s and 27 m of width on grip. A flick pivots the car in 4–6 m and drives out of it. Hold the handbrake at full lock and the car spins to a stop. Tuning is live under **Drift** in the `?debug` panel.

## Car sounds

Everything is synthesised as it runs (`src/audio/car.worklet.ts`, an AudioWorklet), voiced by `src/data/voices.ts` and fed once a frame by `src/audio/CarAudio.ts`.

- **Engine: a deep, steady hum, kept far under everything else.**
  - Two attempts at imitating an exhaust came out wrong. Sharp firing pulses with rasp were harsh. Engine orders with a lope and a burble sounded flatulent.
  - What's left is the revs as a pitch, in the bass.
  - Each family has a note at idle and climbs about an octave and a quarter to the redline: about 36→80 Hz for the Truck V8, up to 50→135 Hz for the rotary. Bigger blocks sit a little lower.
  - Six soft harmonics sit under a low cutoff that opens a little with the throttle. A faint rumble runs underneath. Nothing changes from one firing to the next.
  - Loudness follows throttle and revs smoothly. Wilder cams and bigger intakes add a little warmth.
  - Every engine feeds one shared hall: a 2 s convolution reverb, kept between 90 and 900 Hz.
- **Gears.** The tach runs through an automatic gearbox (`gearbox` in `src/data/drivetrain.ts`): five gears in 2H, three in 4L.
  - Under full throttle it shifts up at about 0.88 of the redline; once the car stops gaining speed, it shifts up as soon as the next gear keeps the engine turning. It shifts down as you slow, and kicks down for a corner exit.
  - The hum glides down through each upshift as the throttle dips for 0.16 s.
  - It's for the tach and the sound only. The car's pull is one smooth curve over road speed, as tuned and raced.
- **Whines.** Narrow bands of noise, not pure tones:
  - 4L's straight-cut gears with road speed.
  - The blower with the revs.
  - A turbo's hiss with its boost; it sighs when you lift, unless it has the anti-lag.
- **Driving.**
  - On the grid the clutch is in, so holding W revs the engine without moving the car.
  - In the air, the engine flares on the throttle (the tach shows it too).
  - The tyres rumble on whatever is under them, with grit on gravel and snow.
  - A long jump lands with a thump.
  - The slide squeals softly on tarmac.
- **Rivals** are heard from where they are: half volume at 14 m, panned to their side, and bent in pitch as they pass.
- **Paddock.** The car idles on the deck. It blips when you fit an engine part or a turbo, or change cars.

Checked by rendering each engine offline and through a scripted launch:
- At full throttle the hum sits at −28 dB, 12 dB under the first engine. Cruising is −35 dB, idle −42 dB.
- Its brightness centre is 45–150 Hz, with under 1% of the energy above 400 Hz.
- It makes no clicks through shifts or lifts.
- Each voice costs under 1% of the audio thread, and nothing at an engine level of 0. A voice fades out when the frames stop (a hidden tab).

M mutes everything. **Sound** in `?debug` tunes these live:
- **engine:** 1 is the default; 0 turns it off.
- **reverb:** the hall's level.
- The rivals' range, Doppler, the whines and the road.

## Voices

Two voices call the race (`src/data/reactions.ts`): a raspy rock MC and a cyborg metal alien, mixed line by line. Their lines fall in three groups:

- **The lap announcer**, told to everyone (`src/race/RaceCalls.ts`). "Are you ready?" once the cars sit on the grid. Then three, two, one, a word with each red light, and a shout with the green, all in the voice that asked. "Lap two" and "Final lap" as the first player starts each. Every announcer line has a slapback, like a public address off the stands.
- **Battle shoutouts.** The kill callouts (`src/data/callouts.ts`, decided by `src/combat/Announcer.ts`), on the pod's message line for 2.6 s and shouted:
  - **First blood**: the race's first wreck, whoever caused it. Everyone hears it.
  - **Double kill, triple kill**: your wrecks within 12 s of each other.
  - **Killing spree**: your third wreck without being wrecked yourself.

  Rivals' runs aren't called. The other shoutouts are your weapons (`src/combat/Reactions.ts`): a bomb dropping, your homing pods locking on, homing rockets leaving, and a seeker leaving locked on you.
- **Commentary** on your moments: a big hit, a car you hit going low, your own hull going low, a wreck, a seeker locked on you that misses, a pass and the lead (each once the new place has held for 1.2 s).

One line plays at a time. A more important line cuts a lesser one short. Under an equal or more important line, a line is dropped, unless it's an announcer line or a kill callout: those wait their turn for up to 2.5 s. A kill callout says it for its wreck, so "wrecked them" stays quiet. Each moment waits out its own cooldown per player. A restart, or going back to the paddock, starts it all over.

The clips are in `src/audio/voice/<pack>/<group>/<moment>/<voice>-<n>.mp3`. One plays at random, never the same twice running. They come dry: the room and an echo are added each time one plays (`src/audio/VoiceSpace.ts`). `scripts/voice-lines.mjs` cuts them from recordings. A sheet lists where to cut studio takes; voice notes are split at their pauses and cleaned up. In **meme mode** (`?meme`), the home-made voice notes are a layer on top: they say half the lines of the moments they have clips for. They keep their turntable wobble of pitch. Without `?meme` their files aren't fetched. N turns the voices off and on; M mutes everything.

## Music

Each lap has its own song (`src/data/music.ts`; the files are in `src/audio/music/`), its LOCAL station on the radio:

| Lap | Song |
|---|---|
| Red Mesa Loop | "Dust and Dynamite"; in meme mode, "La Concha de Tu Madrea" |
| Mars Crater Run | "Martian Shuffle" |
| Moon Rift Run | "Siren in the Void" |

Meme mode is opt-in, for a link that asks: `?meme` (it stays through lap switches). It adds the voice notes on top of the game's voices ([Voices](#voices)), and Red Mesa plays its meme song. N turns it off and on, swapping Red Mesa's song mid-race. Without `?meme`, nobody hears the meme clips or the meme song, and their files aren't fetched. The proving grid plays Red Mesa's song.

**The radio.** In the paddock, RADIO in the dock (under QUALITY) opens the stations as cards: each song (its card inks the song's loudness over its length), ALL (the songs shuffled, one after another) and OFF. The pick is remembered per lap (`rcng.radio`); LOCAL is the default. The sheet shows the picked (or hovered) station's song and every lap's pick. On the road, Y seeks the next station: LOCAL, the other songs in card order, ALL, OFF. The song's name shows on the race console's feed line for 5 s at the green light, on a seek and when ALL moves on (on the proving grid, on the pod's message line); a wreck's line keeps the feed. In meme mode the meme song is a sixth card, and Red Mesa's LOCAL.

The station starts from the top at the green light: the grid is silent, the song comes in with GO. A song loops until a restart or the paddock fades it out. On the proving grid it starts as you drive out. It streams through an `<audio>` element into the mix's master, so M mutes it with everything else. Each song is trimmed to the same loudness (its LUFS is in `music.songs`). `scripts/music-data.mjs` measures a new song's length, loudness and shapes. They sit about 7 dB under the voices and dip another 8 dB while one speaks. Songs go in without tags or cover art: the repo is public, and a song's tags can carry an account name.

## The look

Slice 12 keeps the low-poly shapes and works on the ground, the light and the air, so the world reads as one place. Each part has its own switch in the address (`src/core/flags.ts`). All are on by default; `?classic` turns them all off, `?ground=0` (or `trail`, `relief`, `dust`, `softshadow`, `look`, `time`) turns one off, and under `?classic` a bare `?trail` (and so on) turns one back on.

- **Ground** (`groundLook.ts`, `groundNoise.ts`): the terrain is a smooth mesh with procedural detail. A noise texture baked once at load is 14–21× cheaper than computing noise per pixel. Sand gets wind ripples, dirt pebbles and grit, and cloud shadows drift over everything. Banks near water darken and shine where the waves reach.
- **Trails** (`trail.ts`, `relief.ts`, `TrackMarks.ts`): off the tarmac the road is drawn as a mark on the terrain. Its colour blends into the ground's under it, its edges wander, and its wheel lines sit on ruts. The relief is physics too. Each wheel's mount drops by the height under it, the slope pushes the wheel, and the road's rise is added to the damper (Rapier's damper only sees the chassis). Tyre marks go into one texture laid along the lap. Islands (`TrackDef.islands`) put a cactus or an outcrop in the trail, and rivals pass them on the roomier side. Kickers on natural ground are earth mounds; tarmac keeps the built ramp.
- **Water** (`waterLook.ts`): each vertex knows the depth under it. The water darkens and clears with depth, and waves travel in toward the shore where the bed shelves gently, each broken by its own noise.
- **Day and night** (`DayCycle.ts`): keyframed palettes for the sun, the sky's fill, the fog and the sky dome, blended as the day turns. With no `?time` it follows the system's light or dark mode and turns through dusk or dawn when that flips. `?time=clock` follows the local hour, and `?time=day|dusk|night|dawn`, a number (0–1) or `cycle[:seconds]` hold or run it. The light never goes out: at night a high blue moon, stars, the fog pulled in, and glowing marker caps. A world whose sky paints its own sun and moons keeps its light (`environment.cycle: false`: Mars, the Moon).
- **Headlights** (`CarLamps.ts`): every car gets a spot lamp, lenses and a soft beam that the air shows only as much as it is thick.
- **Dust** (`Dust.ts`): one pool of instanced puffs is thrown up by wheels on loose ground, lit by the sun, the sky and the lamps, with soft edges against the depth. Dust, lamp beams and lenses are drawn in a half-size pass of their own, laid over the scene (`render/AirPass.ts`). Each puff adds to a haze grid that drifts with the wind and settles over about 30 s. The fog reads that haze along the view ray, so a pack ahead hides the road. Its cap of 0.8 keeps the ground showing. The same pool throws spray and foam in the ford and mud flecks.
- **Shadows** (`Stage.ts`): the sun's shadow has a soft edge, a hazy day rather than a hard noon. PCF's five samples spread three texels of a 2K map wide, scaled with the map so every tier's edge is as soft. Against the old one-texel edge it costs nothing measurable. The shadow itself costs about 0.1 ms per MP, and every caster is drawn a second time into it: about 220 more draw calls at the start grid.
- **Post** (`Look.ts`): one scene pass, the air over it (`AirPass.ts`), then bloom (only what's brighter than white), a tilt-shift in the isometric view and the paddock, a colour grade and FXAA. Contact shadows (GTAO) cost the most, so only Ultra (or `?ao`) has them. From the console: `rcng.stage.look.set({ bloom: false })`.

**Cost.** Timed on the development Mac at the start grid with four cars: frame times at 37 MP, where the GPU is the limit, divided per megapixel.

| | ms per MP | 1080p | 5K (8.9 MP) |
|---|---|---|---|
| `?classic` | 0.37 | 0.8 ms | 3.3 ms |
| the look, by day | 1.04 | 2.1 ms | 9.2 ms |
| the look, at night | about 1.4 | 2.9 ms | 12.5 ms |

The parts, in ms per MP: the lamps, while lit, about 0.3; ground and trails 0.19; tilt-shift 0.19; bloom 0.05; dust about 0.04 where it hangs. On the CPU the dust takes 0.1–0.3 ms a frame. A lamp is one of the scene's lights only while it is lit, because a light at zero still costs every lit pixel. Joining or leaving rebuilds the lit materials, one frame of about 80 ms at dusk and dawn.

`?look=0` alone costs more, not less, about 2.5 ms per MP: without the post, the scene draws with 4× MSAA under the dust's haze and the lamps. `?classic` is the light fallback.

**Quality.** The paddock's QUALITY dock (under the rail) picks what each frame may cost (`src/render/quality.ts`). Every tier draws the same world: the trails, mounds, islands and the dust's haze are the lap, so they stay. Lower tiers draw fewer pixels and leave out the effects that cost the most. The pick is remembered (`rcng.quality`); `?quality=low` (and so on) picks one for a visit without saving it. Tiers switch at once, with no reload.

| Tier | Pixels drawn | Post | Lamps that light the road | Sun shadow | Dust puffs | ms per MP, night |
|---|---|---|---|---|---|---|
| Low | about 1 MP | grade, FXAA | none (lenses and beams stay) | 1K | half | 0.96 |
| Medium | about 2.1 MP (1080p) | + bloom | yours | 2K | ¾ | 1.11 |
| High | the screen's own, up to 2× | + tilt-shift | every car's | 2K | all | 1.45 |
| Ultra | as High | + contact shadows | every car's | 4K | all | 2.70 |

Timed like the table above, with the race paused, at 34 MP. Ultra's extra cost is all contact shadows; the 4K sun shadow costs nothing measurable here. The shadow's edge is as soft on every tier: a bigger map keeps smaller shapes in it. The cards' meters are these costs times the pixels each tier draws on your screen, and the sheet shows the frame rate while QUALITY is open. A canvas is never drawn wider or taller than 8192 px, the largest texture every GPU takes.

**Auto** is the default. It starts at High (or where it last settled), drawn at 4K (8.3 MP) at most. When most frames take longer than 21 ms for 2 s it draws fewer pixels, 5.5 MP and then 3.7, with every effect kept. Only then does it step down a tier, when most frames take longer than 27 ms (about 30 fps or less) for 4 s running; the pod says so. It acts early because under 30 fps the game's own clock slows, so a heavy stretch plays in slow motion. A single hitch never moves it. It never steps up by itself and never picks Ultra: picking Auto again starts it over from High.

The day cycle, the tyre marks and the shore waves follow ideas from [folio-2025](https://github.com/brunosimon/folio-2025) (credited in `THIRD_PARTY_NOTICES.md`); the code is our own.

## Asset pipeline

The `art/` folder (Blender sources and references) is kept locally and isn't in the repo. The game only needs what it builds into `public/`.

1. **Paper.** The RCNG board holds the references.
   - Nano Banana 3, used image-to-image from the chosen concept, generates a consistent turnaround (side, front, rear, top) and a tyre lineup.
   - Exports go to `art/<vehicle>/refs/`.
   - Part lineups (engines, turbos, shocks) and the paddock tent concept are generated the same way, using the tyre lineup and the Safari concept as references. They go to `art/garage/refs/`.
   - Each car's engine family has a hood-open view and an upgrade sheet (`art/engines/refs/`). Those are the design reference for the game meshes in `art/engines/build_engines.py`, which builds every part inside the car's bay and reports its clearance. The card thumbnails are renders of those meshes (`art/engines/render_thumbs.py`), so a card shows what gets bolted in. `art/garage/build_thumbs.sh` writes all the thumbnails to `public/ui/parts/`. (The first shared engines in `art/parts/` are retired.)
2. **Blender** (via MCP for Blender).
   - The turnaround goes on reference planes, scaled from the measured wheelbase so that 1 BU = 1 m.
   - The models come from build scripts in `art/`. They are parametric and safe-mode compatible, so re-running one rebuilds the model.
   - One palette material per model. Each car has its own 8×8 palette with the same cell order, so a livery is just a palette swap.
   - The suspension rig is one shared script, `art/rig/build_rig.py`; set `CAR` to pick the car's hard points.
3. **Export** to `art/export/`, then run `pnpm optimize` into `public/models/`.
4. **Three.js** loads the GLBs. If one is missing, it uses a procedural stand-in, so physics work never waits on art.

The binding rules are in [`docs/ASSET_CONTRACT.md`](docs/ASSET_CONTRACT.md): axes, origins, rest height, palette cell order, suspension-rig pivots and budgets.

## Map engine

Maps are data (`MapDef`). `World` builds the track spline and road, a heightfield terrain with a surface map, instanced scenery and the sky. `Race` runs gates, laps and sectors on top. Architecture, the folio-2025 comparison, measurements and the roadmap are in [`docs/MAP_ENGINE.md`](docs/MAP_ENGINE.md).

## Layout

```
src/core       ticker (folio timing), inputs (keys + pads), rumble, emitter, maths, flags (the look's switches)
src/physics    Rapier world + surfaces, VehiclePhysics (folio PhysicsVehicle port)
src/vehicle    Player (input → controls), rigCar (a split-screen guest's car, whole from its build), VehicleVisual (+ hood), CarLamps (headlights), SuspensionRig, PartsVisual (engine + turbo in the bay), Plumbing (headers, pipes, tips), fitCheck (dev), Livery (runtime repaint), asset loading, placeholders
src/world      World (map engine entry), Tent (the paddock), sets (each lap's start arch and paddock, from its set kit), Podium (the cup's podium and its confetti), Dust (puffs, spray, foam and the haze they leave), noise, TestTrack (?map=proving)
src/world/map  types (MapDef), Track, Terrain, Scenery; the look: groundLook + groundNoise (terrain detail, wet banks), trail, relief, TrackMarks (tyre marks), waterLook
src/world/maps index (the lap registry), laps (each lap's outline, length and mix for the garage, without building it), desk — The Desk, the first lap (built by src/world/desk), redMesa — Red Mesa Loop, mars — Mars Crater Run, moon — Moon Rift Run
src/race       Race — the start, the clock, the flag; LapRun — one player's laps, gates, sectors and best lap; Standings — every car's progress, the running order, time gaps, lap times; Tally — the race's wrecks, first blood and fastest lap for the purse; RaceCalls — the lap announcer and the running order's calls; PaceNotes — the lap as rally calls
src/render     Stage (WebGPU renderer, lights, shadows, sky), FollowCamera (isometric, chase, showroom, shake), cameraViews (the road views' settings), Look (post), quality (the tiers and Auto), DayCycle (day and night), air (lamps and dust, shared), soft (soft particle edges)
src/combat     Combat (weapons, rounds, bombs, blasts, damage, wrecks), Combatant, ArmsVisual (the arsenal on a car), Rivals (AI cars), Fx (tracers, smoke, sparks, folio fireballs), Sfx (WebAudio, and the voices' lines), Announcer (kill callouts), Reactions (the fight's moments for the voices)
src/audio      CarAudio (a voice per car, fed once a frame), car.worklet (the engine hum, whine and tyre synth, on the audio thread), hall (the reverb), VoiceSpace (the room and echoes the voices play in; the clips in voice/), Music (the radio: each lap's station; the files in music/)
src/ui/kit     the dash kit: tokens.css (grid, radii, type, depth), skins (per car, with its pod palette), Sheet (SVG at 1:1), Eye, Tach, Pixels, ModeSwitch, Cells, CountWindow, icons, housings
src/ui/hud     Hud (assembly), signals (engine → HUD contract), modules (housings, slots, layouts), Pod + podModules, Nav (pace-note route), Console + consoleModules, TrackMap, WorldLayer (tags, lock, marker), messages, layout (1–4 seats), KeyStrip, Gallery (?ui=kit)
src/ui         Builder (paddock, in the car's skin; its MODE and LAP steps, QUALITY dock and the shop), ResultSlip (the podium's result: ladder, prizes, vault), CameraPanel (Esc on the road), SeatsPanel (split screen's players), Curtain (the lap switch's), Debug
src/data       economy (the cup: vaults, prices, prizes, points, rivals' shopping), vehicles, tires, surfaces, engines, drivetrain (2H / 4L), drift, voices (engine sounds), callouts (kill callouts), reactions (what the voices say, and when), music (each lap's song, the radio's songs and their shapes, the mix), pad (sticks, rumble), parts, arsenal, paint, build — the game's tuning lives here
art/           refs, palette, Blender build scripts (cars, rig, tyres, engines, arsenal), raw exports, .blend
```

## Roadmap

- **Credits and the shop.** Race results pay credits (lap time, best-lap beats, sector bests). Parts start locked at their shown price. Prizes unlock tiers.
- **Multiplayer.** Split screen is in (2–4 players, keyboard halves and pads). Next is online play: the fight is already per car (`Combatant`) and each seat is its own input source (`InputSource`), so a networked car is one more seat. It needs an authoritative host for hits and wrecks.
- **The fight, deeper.** Pickups on the lap (ammo, a hull patch), a results screen with wrecks and laps, and rivals that pick their weapons by the lap's mix and use the racing line. Rams currently use a contact-force threshold (`RAM_FORCE` in `Combat.ts`) that still needs tuning on the lap.
- **Add-ons.** Snorkel (deeper mud before stalling), skid plates, roof rack (mass and centre of mass), winch.
- **Engine weight.** A big-block's mass is only a steering factor today. Moving the centre of mass needs per-part chassis mass.
- **Parts you can hear.** Each engine already has a model and an idle shake, and the weapons have synthesised sounds. Next: a sound per family that changes with the block and cams (a rotary should sound nothing like the V8), plus pops and flames from the anti-lag tips.
- **Engine launch runs.** Re-measure standing starts per family, and tune the block, cam and intake multipliers against them.
- **More cars,** each one through the same Paper → NB3 → Blender → glTF loop. Safari 02 took one concept and four turnaround generations.
- **Liveries.** Done as runtime palette repaints. Next: rim colour (the shared tyre material) and decals.
- **Maps.** Blender- and Paper-authored tracks, trails on Mars and the Moon, more biomes, ghosts (see `docs/MAP_ENGINE.md`).
- **Lore.** Track and car cards on the Paper board, which becomes the in-game codex.
