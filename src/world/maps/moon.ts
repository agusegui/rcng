// Moon Rift Run: the third lap, laid out straight from the Nano Banana 3 Moon concept
// (art/worlds/refs/concept_moon.jpg, the same performance-first brief as Mars) with no plan or
// prop sheet of its own: one concept image, read as a lap. 931 m:
//   base straight ................ start and finish beside the domes and the lander
//   west loop and S .............. the technical bit, kerbs and tyre walls
//   rift jump .................... a full-width kicker off the rift's raised near lip, 7 m of
//                                  open rift, then a landing deck lower down. Short of speed
//                                  (under ~55-65 km/h off the lip, by car), you drop in: drive
//                                  out the rift's south end (4L from a standstill), or R
//   ice field .................... a fast left sweeper round a frozen basin, bare ice outside
//                                  the exit: run wide and you skate
//   ridge climb .................. a steep dirt climb up the ridge's shoulder, then a crest
//                                  that floats you down onto the straight
// Gravity is normal with wheels down and 0.35 g in the air (Mars: 0.55), so every crest floats.
//
//                           N (−z)
//      ┌◄─ START  base straight ◄──── crest ◄── ridge climb ◄─┐
//      │                                                      │
//   west loop        (ridge)        ice field (basin)    east sweeper
//      │                                                      │
//      └► S ─► hairpin ─► south run-up ═ rift jump ═► landing ┘
//                           S (+z)

import type { MapDef } from '../map/types'

export const moon: MapDef = {
    id: 'moon',
    name: 'Moon Rift Run',
    tagline: 'Grey dust, a rift to jump, an ice field and a ridge to climb. Earth overhead, a third of a g in the air.',
    blurb: 'Jump the rift in a third of a g.',
    seed: 1969,
    airGravity: 0.35,
    // The rift floor sits ~11 m down: deep enough to keep a car that drops in, so it can drive out
    floor: -16,
    terrain: {
        size: 460,
        cells: 184,
        hills: { amplitude: 1.6, scale: 70 },
        rim: { start: 190, height: 22 },
        mesas: [],
        mounds: [
            { x: 20, z: -52, radius: 60, height: 30 }, // the central ridge
            { x: 40, z: -95, radius: 30, height: 10 }, // its north shoulder, under the crest
            { x: -22, z: -26, radius: 42, height: 13 }, // its long south-west tail, down to the rift
        ],
        craters: [
            { x: -40, z: 42, radius: 22, depth: 6, rim: 3 },
            { x: 100, z: 152, radius: 18, depth: 5, rim: 2.5 },
            { x: -172, z: 84, radius: 16, depth: 4, rim: 2 },
            { x: 150, z: 92, radius: 20, depth: 5, rim: 2.4 },
            { x: 30, z: -168, radius: 12, depth: 3, rim: 1.5 },
            { x: 100, z: -150, radius: 22, depth: 6, rim: 3 },
            { x: 132, z: 92, radius: 11, depth: 3, rim: 1.4 },
            { x: -124, z: -134, radius: 9, depth: 2.5, rim: 1.2 },
            { x: 2, z: 152, radius: 10, depth: 2.5, rim: 1.2 },
        ],
        // The rift: north–south under the south run, where the road jumps it heading east. It runs
        // along the terrain grid on purpose: a steep wall across the grid's cell diagonals draws as
        // a comb of teeth, one along the grid draws clean
        canyons: [
            {
                points: [
                    [50, 22],
                    [53, 58],
                    [52, 90],
                    [54, 136],
                ],
                width: 7,
                depth: 11,
                wall: 6,
                // Short, steep ends: a crack, not a valley. Out of the south end (toward the road ahead)
                // takes 4L from a standstill, or a run-up along the floor in 2H
                taper: 0.13,
            },
        ],
        lakes: [{ x: 112, z: -30, radius: 28, level: -0.6, surface: 'ice' }],
        // Bare ice on the outside of the east sweeper's exit
        zones: [
            { x: 182, z: -32, radius: 20, surface: 'ice' },
            { x: 170, z: -4, radius: 14, surface: 'ice' },
        ],
        ground: { base: 'dirt', patches: 'sand', patchAmount: 0.3 },
        palette: {
            sand: '#b2afa9',
            sandShade: '#a7a49e',
            hardpan: '#9b9892',
            // Near-equal: banded strata read as a comb on the rift's diagonal walls
            rock: '#74726e',
            rockBand: '#7a7874',
            mesaTop: '#b5b2ac',
            mud: '#55534f',
            ice: '#bcdff0',
            snow: '#eef3f6',
            basalt: '#3c3c3e',
        },
    },
    track: {
        points: [
            { x: -40, z: -102, y: 1, width: 13, surface: 'asphalt' },
            { x: -80, z: -94, y: 0.6 },
            { x: -118, z: -80, y: 0.3 },
            { x: -146, z: -58, y: 0.2 },
            { x: -158, z: -30, y: 0.2, bank: 4 },
            { x: -148, z: -6, y: 0.3, bank: 0 },
            { x: -124, z: 0, y: 0.4 },
            { x: -100, z: -8, y: 0.5 },
            { x: -86, z: 8, y: 0.6 },
            { x: -96, z: 32, y: 0.6 },
            { x: -118, z: 55, y: 0.5 },
            { x: -122, z: 84, y: 0.4 },
            { x: -104, z: 108, y: 0.3 },
            { x: -72, z: 118, y: 0.3 },
            { x: -38, z: 112, y: 0.5 },
            { x: -10, z: 100, y: 1.2 },
            { x: 14, z: 92, y: 2.6 }, // up onto the rift's raised near lip, square to the rift
            { x: 36, z: 90, y: 3.2 },
            { x: 66, z: 88, y: 0.6 }, // the far side sits lower: a step-down jump
            { x: 96, z: 72, y: 0.6 },
            { x: 124, z: 42, y: 0.6 },
            { x: 146, z: -8, y: 0.5 },
            { x: 158, z: -40, y: 0.5 },
            { x: 140, z: -68, y: 0.7 },
            { x: 108, z: -80, y: 1, width: 12, surface: 'dirt' },
            { x: 80, z: -88, y: 3.5 },
            { x: 58, z: -98, y: 8 },
            { x: 36, z: -104, y: 12 },
            { x: 12, z: -106, y: 6.5, width: 13, surface: 'asphalt' },
        ],
        startOffset: 60,
        bankGain: 170,
        maxBank: 9,
        sectors: [
            { name: 'Base & west loop', fromPoint: 0 },
            { name: 'Rift jump', fromPoint: 12 },
            { name: 'Ice & ridge', fromPoint: 20 },
        ],
        // The whole road wide, right up to the rift's near edge: 7 m of open rift, then the landing
        // deck (a bridge over the rift's far half), lower than the lip and falling away. At a third
        // of a g that's a long float; arrive slow and you drop in
        kickers: [{ point: 17, offset: 7, length: 12, height: 2.2, table: 0, landing: 0 }],
        gaps: [{ point: 17, offset: 7, length: 7 }],
        bridges: [{ point: 17, offset: 14, length: 17 }],
        colors: {
            asphalt: '#3b3c40',
            dirt: '#8f8b84',
            sand: '#c4c0b8',
            ice: '#bfe0f0',
        },
    },
    environment: {
        skyTop: '#020306',
        skyHorizon: '#15171d',
        fog: { color: '#121419', near: 220, far: 700 },
        sun: { color: '#ffffff', intensity: 3.0, direction: [0.45, 0.55, 0.5] },
        hemisphere: { sky: '#8c95a8', ground: '#3a3a3c', intensity: 0.95 },
        bodies: [
            { direction: [0.45, 0.55, 0.5], size: 16, color: '#ffffff' }, // the sun
            { direction: [-0.55, 0.35, -0.75], size: 46, color: '#4f86d9' }, // Earth
        ],
        cycle: false, // the sun and the Earth are painted on the sky: no day turning under them
    },
    scenery: {
        rocks: 260,
        cacti: 0,
        shrubs: 0,
        palms: 0,
        backdropMesas: 0, // the crater rim is the horizon
        rockColors: ['#8a8782', '#9b9893', '#77756f', '#a8a59f', '#6b6964'],
        backdropColors: ['#6f6d69', '#7d7b76', '#62605c'],
        tireColors: ['#ef6a24', '#f2eee6', '#f2eee6', '#ef6a24'],
        grandstand: false,
        // art/worlds/build_moon.py → /models/worlds/moon.glb (one instanced draw call per prop)
        kit: {
            url: '/models/worlds/moon.glb',
            // The base, north of the start straight: the lander on its pad facing the road, three
            // domes (two linked by a tunnel), the dish, solar arrays and fuel tanks behind
            at: [
                { prop: 'moon_pad', x: -18, z: -140, yaw: 0, collide: false },
                { prop: 'moon_lander', x: -18, z: -140, yaw: -120 },
                { prop: 'moon_dome', x: -55, z: -134, yaw: -90 },
                { prop: 'moon_dome', x: -66, z: -143, yaw: -150, scale: 0.8 },
                { prop: 'moon_tunnel', x: -60.8, z: -138.8, yaw: 141, scale: 0.95 },
                { prop: 'moon_dome', x: -40, z: -154, yaw: -60, scale: 0.7 },
                { prop: 'moon_dish', x: -90, z: -140, yaw: 30 },
                { prop: 'moon_solar', x: -28, z: -170, yaw: 160 },
                { prop: 'moon_solar', x: -41, z: -173, yaw: 160 },
                { prop: 'moon_solar', x: -54, z: -176, yaw: 160 },
                { prop: 'moon_tank', x: -82, z: -121, yaw: 20 },
                { prop: 'moon_tank', x: -88, z: -127, yaw: 25, scale: 0.85 },
            ],
            scatter: [
                { prop: 'moon_boulder', count: 80, clearance: 4, scale: [0.6, 2.2], collide: true },
                { prop: 'moon_ice', count: 18, clearance: 3, scale: [0.6, 1.2], near: { x: 112, z: -30, radius: 30 }, collide: true },
            ],
        },
    },
    // Among the base's domes, north of the start straight
    paddock: { distance: 14, side: 1, offset: 19 },
    // A truss across two landers, and a service pad walled with sandbags under floodlights
    sets: { url: '/models/sets/moon.glb', glow: 2 },
}
