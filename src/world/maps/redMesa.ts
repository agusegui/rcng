// Red Mesa Loop: the first lap of RCNG. A ~0.8 km desert circuit that runs over every
// surface a tire choice has to answer for: a tarmac start straight and banked sweeper,
// a dirt climb over a crest with a kicker, a whooped mesa-top, dirt esses, a soft sand
// wash and a muddy creek ford.
//
//                  N (−z)
//        ┌───── top: whoops ◄──── crest (kicker) ┐
//        │ esses                                 │ dirt climb
//        ▼                 ▲ mesa                │
//  sand wash ◄──┘                                 │
//  │ creek ford (mud)          oasis             │
//  └► banked sweeper ─► START ═══ main straight ═╝
//                  S (+z)

import type { MapDef } from '../map/types'

export const redMesa: MapDef = {
    id: 'redMesa',
    name: 'Red Mesa Loop',
    tagline: 'Tarmac, hard-pan, sand wash and a creek ford — pick the tire that loses least.',
    blurb: 'Tarmac, a sand wash and a creek ford.',
    seed: 1987,
    terrain: {
        size: 400,
        cells: 160,
        hills: { amplitude: 2.2, scale: 85 },
        rim: { start: 150, height: 16 },
        mesas: [
            { x: 30, z: -18, radius: 26, height: 15 }, // the infield landmark
            { x: -150, z: -140, radius: 34, height: 22 },
            { x: 150, z: 140, radius: 28, height: 18 },
            { x: 165, z: -110, radius: 22, height: 26 },
            { x: -40, z: 158, radius: 26, height: 13 },
        ],
        mounds: [
            { x: 118, z: -62, radius: 70, height: 7 }, // the crest sits on its flank
            { x: 20, z: -120, radius: 50, height: 4 },
        ],
        creek: {
            points: [
                [-215, -70],
                [-178, -42],
                [-150, -24],
                [-128, -10],
                [-110, 6],
                [-88, 18],
            ],
            width: 7,
            depth: 3.6,
            level: -2.3,
            pond: { x: -72, z: 24, radius: 12, depth: 3.4 },
        },
        ground: { base: 'sand', patches: 'dirt', patchAmount: 0.4 },
    },
    track: {
        points: [
            { x: -70, z: 72, y: 0, width: 12, surface: 'asphalt' },
            { x: 0, z: 74, y: 0 },
            { x: 55, z: 68, y: 0.2 },
            { x: 92, z: 44, y: 0.8, width: 10, surface: 'dirt' },
            { x: 105, z: -2, y: 2.8 },
            { x: 99, z: -44, y: 7.2 },
            { x: 80, z: -72, y: 8.6 },
            { x: 42, z: -90, y: 6.2, whoops: 0.32 },
            { x: 2, z: -88, y: 4.4, whoops: 0 },
            { x: -30, z: -68, y: 3 },
            { x: -26, z: -42, y: 1.8 },
            { x: -52, z: -24, y: 0.4, width: 14, surface: 'sand' },
            { x: -92, z: -30, y: -1.1 },
            { x: -128, z: -12, y: -2.4, width: 9, surface: 'mud' },
            { x: -142, z: 22, y: -1.6, width: 10, surface: 'dirt' },
            { x: -122, z: 60, y: -0.6, width: 12, surface: 'asphalt', bank: 4 },
            { x: -96, z: 73, y: 0, bank: 0 },
        ],
        startOffset: 30,
        bankGain: 170,
        maxBank: 9,
        sectors: [
            { name: 'Straight & climb', fromPoint: 0 },
            { name: 'Mesa top & esses', fromPoint: 6 },
            { name: 'Wash & creek', fromPoint: 11 },
        ],
        // Tabletop on the crest: launch over the brow, land on its back ramp
        kickers: [{ point: 6, offset: -8, length: 8, height: 1.6, table: 2, landing: 11 }],
        // ?trail: nature standing in the trail. A saguaro on the mesa top, an outcrop splitting the
        // sand wash (a lane either side), a barrel cactus on the climb out of the creek
        islands: [
            { distance: 372, lateral: -3.1, radius: 0.7, kind: 'saguaro' },
            { distance: 486, lateral: 1.2, radius: 1.8, kind: 'outcrop' },
            { distance: 590, lateral: 3.7, radius: 0.5, kind: 'barrel' },
        ],
    },
    environment: {
        skyTop: '#5d8fc4',
        skyHorizon: '#f2cfa0',
        fog: { color: '#f0cfa4', near: 140, far: 560 },
        sun: { color: '#ffe2b8', intensity: 2.8, direction: [-0.55, 0.62, 0.42] },
        hemisphere: { sky: '#bcd4ff', ground: '#b4794f', intensity: 1.25 },
    },
    scenery: {
        // ?trail: art/worlds/build_desert.py → /models/worlds/desert.glb (from the NB3 prop sheet).
        // Close to the trail and solid where big: nature right up to the edge
        trailKit: {
            url: '/models/worlds/desert.glb',
            scatter: [
                // Lining the trail
                { prop: 'saguaro', count: 22, clearance: 4, along: 16, scale: [0.85, 1.25], collide: true },
                { prop: 'barrel', count: 36, clearance: 1.6, along: 8, scale: [0.7, 1.3] },
                { prop: 'pricklypear', count: 40, clearance: 1.8, along: 10, scale: [0.8, 1.4] },
                { prop: 'creosote', count: 70, clearance: 1.6, along: 12, scale: [0.7, 1.4] },
                { prop: 'mesquite', count: 8, clearance: 4, along: 14, scale: [0.9, 1.3], collide: true },
                { prop: 'slab', count: 8, clearance: 4.5, along: 14, scale: [0.7, 1.4], collide: true },
                { prop: 'boulders', count: 12, clearance: 3.5, along: 12, scale: [0.6, 1.2], collide: true },
                // And out in the desert
                { prop: 'saguaro', count: 26, clearance: 8, scale: [0.9, 1.4], collide: true },
                { prop: 'creosote', count: 50, clearance: 6, scale: [0.8, 1.5] },
                { prop: 'mesquite', count: 8, clearance: 8, scale: [1, 1.4], collide: true },
                { prop: 'slab', count: 10, clearance: 8, scale: [1, 2.2], collide: true },
                { prop: 'boulders', count: 10, clearance: 8, scale: [0.8, 1.6], collide: true },
            ],
        },
        rocks: 260,
        cacti: 70,
        shrubs: 420,
        palms: 11,
        backdropMesas: 18,
    },
    // In the infield just past the start line, across the straight from the grandstand
    paddock: { distance: 14, side: -1, offset: 19 },
    // A gate of two containers stood on end, and a rally bivouac round the turntable
    sets: { url: '/models/sets/redMesa.glb' },
}
