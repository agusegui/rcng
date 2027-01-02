# Third-party notices

## folio-2025 — Bruno Simon (MIT)

The vehicle physics, player-input mapping, ticker timing and math helpers in
`src/core/`, `src/physics/` and `src/vehicle/` are adapted from
<https://github.com/brunosimon/folio-2025> (files `Physics/PhysicsVehicle.js`,
`Physics/Physics.js`, `Player.js`, `Ticker.js`, `World/VisualVehicle.js`,
`utilities/maths.js`). They were ported to TypeScript, decoupled from the
folio `Game` singleton, and extended with surface- and tire-aware grip.

The combat blasts in `src/combat/` adapt folio's explosions and fireballs
(`Explosions.js`, `World/Fireballs.js`): the impulse rule (out at half
weight plus straight up, normalised, with a linear fall-off to the radius,
scaled by the car's mass) and the fireball's swell, turn and noise-threshold
burn with its hot-to-goo colour ramp. They are rewritten in TypeScript/TSL,
using three's 3D noise in place of folio's noise texture.

Three ideas in the graphics exploration come from folio too, written anew:
`src/render/DayCycle.ts` follows folio's day cycle (`Cycles/DayCycles.js`): keyframed
palettes for the light, the fill light, the fog and the sky, blended with
smoothstep; a light that never sets; fog the colour of the sky's horizon; and
glowing materials under bloom in place of extra lights at night. The tyre
marks in `src/world/map/TrackMarks.ts` keep their trails in a texture, as
folio's `Tracks.js` does, laid out along the track instead of around the car.
The shore waves in `src/world/map/waterLook.ts` follow folio's water: bands
along the water's depth that travel in toward the shore, each broken up by its
own noise.

No folio art, models, sounds or textures are used.

```
MIT License

Copyright (c) 2025 Bruno Simon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Paper Shaders — Paper (Apache License 2.0)

`src/world/desk/liquidMetal.ts` is the Liquid Metal shader of Paper Shaders
(<https://github.com/paper-design/shaders>, `@paper-design/shaders` 0.0.84,
`src/shaders/liquid-metal.ts`), modified: rewritten from GLSL to TSL, image mode
only, without the tint, the small-canvas blur or the upper contour range, and
with its colour converted to linear light. The masks it reads,
`public/models/worlds/desk-metal.webp` and `desk-metal-car.webp`, were made with
the package's `toProcessedLiquidMetal`. Its NOTICE reads:

> Paper Shaders
> Copyright 2026 Paper
>
> Powered by Paper Shaders:
> https://shaders.paper.design

Licensed under the Apache License, Version 2.0; a copy is in
[LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).
