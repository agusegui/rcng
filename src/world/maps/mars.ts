// Mars Crater Run: the second lap, worked up from Nano Banana 3 concepts (art/worlds/refs:
// concept_mars, mars_plan, mars_kit) with a performance-first brief. ~1.06 km, built to use
// what the cars can do now:
//   basalt start straight ........ 2H and turbo, a combat straight
//   canyon jump .................. half-width kicker before a railed bridge; low g in the air
//   frozen lake .................. a frosted road (snow grip) through an S and a tight hairpin
//                                  on bare ice: slide it (brake + steer), or cut it and skate
//   crater rim climb ............. a steep dirt climb (4L for the slow and heavy) and a wrap
//                                  round the rim with the bowl on the inside
//   dune rollers ................. soft ochre sand over rollers, back onto basalt
// Gravity is normal with wheels down (grip, 2H/4L and handling stay as tuned) and 0.55 g while
// airborne, so jumps and crests float. Fall into the crater or the canyon and you're put back.
//
//                         N (−z)
//            ┌◄ dune rollers ◄── descent ◄─ crater rim wrap ┐
//            │                                 ▲ climb      │
//   basalt   │                ┌ hairpin ► lake ┘            │
//   START    │     base       └─► ice S ◄──────────────┐     │
//   straight ▼                                         │ east side
//            └─► sweeper ─► south straight ═ canyon jump ┘
//                         S (+z)

import type { MapDef } from '../map/types'

export const mars: MapDef = {
    id: 'mars',
    name: 'Mars Crater Run',
    tagline: 'Basalt, a canyon jump, a frozen lake and a crater rim. Heavy on the ground, light in the air.',
    blurb: 'A canyon jump and a frozen lake.',
    seed: 2033,
    airGravity: 0.55,
    floor: -5,
    terrain: {
        size: 420,
        cells: 168,
        hills: { amplitude: 2.0, scale: 90 },
        rim: { start: 165, height: 18 },
        mesas: [
            { x: -40, z: 42, radius: 20, height: 13 }, // the infield butte
            { x: -165, z: 160, radius: 30, height: 20 },
            { x: 168, z: 150, radius: 24, height: 16 },
            { x: -170, z: -165, radius: 28, height: 24 },
        ],
        mounds: [],
        craters: [
            { x: 92, z: -108, radius: 30, depth: 9, rim: 9.5 }, // the road wraps its rim
            { x: -60, z: 125, radius: 12, depth: 3, rim: 2 },
            { x: 150, z: -10, radius: 10, depth: 2.5, rim: 1.6 },
        ],
        canyons: [
            {
                points: [
                    [30, 40],
                    [48, 95],
                    [55, 125],
                    [70, 175],
                ],
                width: 8,
                depth: 9,
            },
        ],
        dunes: [{ x: -45, z: -130, radius: 55, height: 4.5, wavelength: 24, direction: 10 }],
        lakes: [{ x: 46, z: -36, radius: 42, level: -1.2, surface: 'ice' }],
        zones: [
            { x: -45, z: -128, radius: 48, surface: 'sand' }, // the dune field
        ],
        ground: { base: 'dirt', patches: 'sand', patchAmount: 0.3 },
        palette: {
            sand: '#d68d4c',
            sandShade: '#c47a42',
            hardpan: '#b0502d',
            rock: '#7c3421',
            rockBand: '#924029',
            mesaTop: '#a84b2b',
            mud: '#5b2e22',
            ice: '#8fc6e6',
            snow: '#f4f7f8',
            basalt: '#3d3331',
        },
    },
    track: {
        points: [
            { x: -128, z: -60, y: 0, width: 13, surface: 'asphalt' },
            { x: -130, z: 0, y: 0 },
            { x: -126, z: 55, y: 0, bank: 4 },
            { x: -104, z: 92, y: 0.3, bank: 4 },
            { x: -62, z: 110, y: 0.6, bank: 0 },
            { x: -10, z: 114, y: 0.8 },
            { x: 30, z: 112, y: 1, width: 12, surface: 'dirt' },
            { x: 80, z: 110, y: 1 },
            { x: 118, z: 100, y: 0.8 },
            { x: 138, z: 70, y: 0.5 },
            { x: 140, z: 30, y: 0.2 },
            { x: 124, z: 2, y: -0.4 },
            { x: 96, z: -10, y: -0.9 },
            { x: 66, z: -12, y: -1, surface: 'snow' },
            { x: 40, z: -26, y: -1 },
            { x: 20, z: -32, y: -1 },
            { x: 12, z: -46, y: -1 },
            { x: 28, z: -56, y: -1 },
            { x: 58, z: -60, y: -0.9 },
            { x: 84, z: -70, y: 2.5, width: 10, surface: 'dirt' },
            { x: 110, z: -82, y: 8.5 },
            { x: 124, z: -106, y: 9.5 },
            { x: 114, z: -132, y: 9.5 },
            { x: 90, z: -141, y: 9.2 },
            { x: 64, z: -138, y: 6 },
            { x: 34, z: -133, y: 1.5 },
            { x: 0, z: -124, y: 0.8, width: 13, surface: 'sand', whoops: 0.45 },
            { x: -40, z: -114, y: 0.5 },
            { x: -80, z: -106, y: 0.3 },
            { x: -114, z: -92, y: 0, width: 13, surface: 'asphalt', whoops: 0 },
        ],
        startOffset: 40,
        bankGain: 170,
        maxBank: 9,
        sectors: [
            { name: 'Basalt & canyon', fromPoint: 0 },
            { name: 'Frozen lake', fromPoint: 11 },
            { name: 'Crater rim & dunes', fromPoint: 19 },
        ],
        // Across the road just before the canyon: fly it, or roll over it onto the bridge
        kickers: [{ point: 6, offset: 8, length: 9, height: 1.8, table: 1, landing: 12 }],
        bridges: [{ point: 6, offset: 10, length: 24 }],
        colors: {
            asphalt: '#34302f',
            dirt: '#8e4427',
            sand: '#dc9a5c',
            snow: '#f1f5f6',
            ice: '#9fd0ec',
        },
    },
    environment: {
        skyTop: '#d79a7c',
        skyHorizon: '#f1c9a2',
        fog: { color: '#e9bb97', near: 150, far: 580 },
        sun: { color: '#fff0dc', intensity: 2.7, direction: [-0.5, 0.62, 0.45] },
        hemisphere: { sky: '#f3c9aa', ground: '#9f4a2b', intensity: 1.2 },
        bodies: [
            { direction: [-0.5, 0.62, 0.45], size: 20, color: '#fff7ea' }, // a small, far sun
            { direction: [0.55, 0.32, -0.75], size: 30, color: '#d9cdc0' },
            { direction: [0.12, 0.45, -0.88], size: 14, color: '#e8ded2' },
        ],
        cycle: false, // the sun and both moons are painted on the sky: no day turning under them
    },
    scenery: {
        rocks: 300,
        cacti: 0,
        shrubs: 0,
        palms: 0,
        backdropMesas: 16,
        rockColors: ['#8f3d24', '#a5492b', '#7a3420', '#b35a36', '#6e3a2c'],
        backdropColors: ['#9a4128', '#ab4d2f', '#8a3923'],
        tireColors: ['#ef6a24', '#f2eee6', '#f2eee6', '#ef6a24'],
        grandstand: false,
        // art/worlds/build_mars.py → /models/worlds/mars.glb (one instanced draw call per prop)
        kit: {
            url: '/models/worlds/mars.glb',
            // The base, in the infield behind the paddock tent (−105, −7): two linked domes, a
            // small one, the landing pad, solar arrays, a dish and a few containers
            at: [
                { prop: 'dome', x: -78, z: -16, yaw: 180 },
                { prop: 'dome', x: -76, z: 4, yaw: 180, scale: 1.2 },
                { prop: 'tunnel', x: -77, z: -6.5, yaw: 90, scale: 1.4 },
                { prop: 'dome', x: -60, z: -12, yaw: 160, scale: 0.8 },
                { prop: 'pad', x: -80, z: 32, yaw: 0 },
                { prop: 'solar', x: -100, z: 24, yaw: 0 },
                { prop: 'solar', x: -100, z: 37, yaw: 0 },
                { prop: 'dish', x: -60, z: 20, yaw: 200 },
                { prop: 'container', x: -92, z: -30, yaw: 15 },
                { prop: 'container', x: -88.5, z: -33.5, yaw: 22 },
                { prop: 'container', x: -58, z: 6, yaw: 80 },
            ],
            scatter: [
                { prop: 'boulder', count: 70, clearance: 4, scale: [0.6, 2.2], collide: true },
                { prop: 'spire', count: 8, clearance: 10, scale: [0.8, 1.4], collide: true },
                { prop: 'spire', count: 5, clearance: 8, scale: [0.9, 1.5], near: { x: 62, z: 140, radius: 40 }, collide: true },
                { prop: 'ice', count: 26, clearance: 3, scale: [0.6, 1.3], near: { x: 46, z: -36, radius: 46 }, collide: true },
            ],
        },
    },
    // In the infield beside the start straight, among the habitat domes
    paddock: { distance: 14, side: -1, offset: 19 },
    // A tube arch in base white and orange, and a rover bay under a half-tunnel hangar
    sets: { url: '/models/sets/mars.glb', glow: 1.2 },
}
