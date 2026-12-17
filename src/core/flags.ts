// The address's switches for the game's look. The look is on by default: smooth ground, water with
// depth, the post pipeline, trails worn into the ground with their relief, the day following the
// system's light or dark mode, dust and headlights.
//
//   ?classic          the look before the graphics pass: faceted ground, flat water, fixed daylight,
//                     no post. For slow machines, and to compare
//   ?ground=0 …       leave one part out (ground, look, relief, trail, dust, time); ?ground and so
//                     on put one back under ?classic
//   ?ao               contact shadows (GTAO), off by default: the most expensive effect

const params = new URLSearchParams(location.search)

/** ?classic: the look before the graphics pass. */
export const CLASSIC = params.has('classic')

/** Is a part of the look on? `?name` turns it on, `?name=0` off; otherwise it's on unless ?classic. */
export function lookPart(name: string): boolean {
    if (params.has(name)) return params.get(name) !== '0'
    return !CLASSIC
}

/** An extra that's off unless the address asks for it (`?name`, not `?name=0`). */
export function optIn(name: string): boolean {
    return params.has(name) && params.get(name) !== '0'
}
