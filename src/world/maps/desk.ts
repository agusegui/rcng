// The Desk: the first lap of RCNG, for miniatures across two desks pushed nearly together, at 1.5 m to
// the centimetre. Easy to drive (two wide sweepers and long straights), with plenty to look at: the road
// is the things themselves, bare, between two lines of black tape (direction D on the Paper page
// "World 04 — The Desk"). Nothing closes it in: the desks end, and a car over an edge is gone.
//
//                            N (−z), the back of the desks
//   ┌─ mat ◄─ START ◄── hop ◄── laptop ◄══ suspension bridge ══╪══◄ open book ◄── pencils ─┐
//   │                                                          │                           │
//   │   (rule)   (film camera)   (paddock)                 gap │     (drawn on the paper)  │ coffee
//   │                                                          │                           │
//   └─ mat ───────► foam ramp ─► RCNG book ─► kicker ═ jump ═══╪═► a book ─► packing foam ►┘
//                            S (+z), where you'd sit
//
// The second desk is the off-road half, and it's all still desk: brown paper for a dirt road, its edges
// in marker, ridged foam for whoops, pencils for a log crossing, an open book for a hill. The bridge back
// is three steel rules on two stacks of books, hung on string lights between four ink bottles.

import type { MapDef } from '../map/types'

/** Just over a surface: the wheels' road lies on it, and the tape on that. */
const ON = 0.02
const MAT = 0.45
const BOOK = 4.8
/** The notebook and the laptop beside it are as thick as each other. */
const PAD = 2.4
/** The kicker's lip, over the book it stands on, and the book you land on. */
const LIP = BOOK + 2.8
const LANDING = 2.4
/** The stacks the bridge hangs between: the far desk's, and the lower one on this side. */
const HIGH = 6.4
const LOW = 4.4
const STEEL = 0.15
const TABLET = 0.6
/** Brown paper, all but flat. */
const KRAFT = 0.03
/** A pencil lying flat; the road runs a little under their tops, so the wheels find each one. */
const PENCIL = 1.05

/** The foam's ridges from a control point: heights every 1.5 m. */
function ridges(point: number, offset: number, count: number, length: number, height: number): { point: number; offset: number; y: number }[] {
    const steps = Math.round((count * length) / 1.5)
    return Array.from({ length: steps + 1 }, (_, i) => ({ point, offset: offset + i * 1.5, y: KRAFT + 0.35 + ON + (height * (1 - Math.cos((i * 1.5 * Math.PI * 2) / length))) / 2 }))
}

/** The bridge's own heights, `from` m past a control point: a straight fall from one stack to the other, and the steel's sag. */
function deck(point: number, from: number, length: number): { point: number; offset: number; y: number }[] {
    return Array.from({ length: 9 }, (_, i) => ({ point, offset: from + (i / 8) * length, y: HIGH + ((LOW - HIGH) * i) / 8 - SAG * 4 * (i / 8) * (1 - i / 8) + STEEL + ON }))
}
const SAG = 0.45
/** Where the steel leaves the first stack (m past the bridge's point), and how far it hangs free. */
const FREE = [3, 36.6] as const

export const desk: MapDef = {
    id: 'desk',
    name: 'The Desk',
    tagline: 'The first lap, for miniatures: a cutting mat, a jump to the next desk, a dirt road of brown paper, and a bridge hung on string lights.',
    blurb: 'Jump to the next desk. Mind the edge.',
    seed: 4,
    floor: -12,
    deadly: true,
    terrain: {
        size: 560,
        cells: 10,
        hills: { amplitude: 0, scale: 100 },
        rim: { start: 560, height: 0 },
        mesas: [],
        mounds: [],
        ground: { base: 'dirt', patches: 'dirt', patchAmount: 0 },
        none: true,
    },
    track: {
        points: [
            { x: -100, z: -30, y: 0, width: 12, surface: 'asphalt' },
            { x: -139, z: -30, y: 0 },
            { x: -163, z: -20, y: 0 }, // the home sweeper: 34 m round (−139, 4)
            { x: -173, z: 4, y: 0 },
            { x: -163, z: 28, y: 0 },
            { x: -139, z: 38, y: 0 },
            { x: -100, z: 38, y: 0 },
            { x: -53, z: 38, y: 0 }, // off the mat
            { x: -49, z: 38, y: 0 }, // the foam-board ramp
            { x: -21, z: 38, y: 0 }, // the book
            { x: 5, z: 38, y: 0 },
            { x: 34, z: 38, y: 0 }, // the kicker's lip, and the desk's edge
            { x: 50, z: 38, y: 0, width: 14 }, // the other desk: the book to land on
            { x: 86, z: 38, y: 0, surface: 'dirt' }, // down to the brown paper
            { x: 112, z: 38, y: 0 }, // the packing foam
            { x: 150, z: 38, y: 0 },
            { x: 193, z: 38, y: 0 },
            { x: 217, z: 28, y: 0 }, // the far sweeper: 34 m round (193, 4)
            { x: 227, z: 4, y: 0 },
            { x: 217, z: -20, y: 0 },
            { x: 193, z: -30, y: 0 },
            { x: 185, z: -30, y: 0 }, // up, over the pencils, and down
            { x: 162, z: -30, y: 0, width: 12, surface: 'asphalt' }, // the open book
            { x: 119, z: -30, y: 0 }, // the climb
            { x: 73, z: -30, y: 0, width: 11 }, // the bridge
            { x: 33, z: -30, y: 0 },
            { x: 17.5, z: -30, y: 0 }, // the palm rest
            { x: -8, z: -30, y: 0 },
            { x: -35.5, z: -30, y: 0 }, // off its side
            { x: -53, z: -30, y: 0, width: 12 }, // the mat again
        ],
        tape: '#18191b',
        sunk: 1.9,
        profile: [
            { point: 0, offset: 0, y: MAT + ON },
            // Over the tablet on the mat
            { point: 6, offset: 1, y: MAT + ON },
            { point: 6, offset: 4, y: MAT + TABLET + ON },
            { point: 6, offset: 33, y: MAT + TABLET + ON },
            { point: 6, offset: 36, y: MAT + ON },
            { point: 7, offset: -1.5, y: MAT + ON },
            { point: 7, offset: 1, y: ON },
            { point: 8, offset: 0, y: ON },
            { point: 9, offset: 0, y: BOOK + ON },
            // The kicker on it, steeper all the way to its lip
            { point: 11, offset: -17, y: BOOK + ON },
            { point: 11, offset: -12.5, y: BOOK + 0.4 },
            { point: 11, offset: -8, y: BOOK + 1.05 },
            { point: 11, offset: -4, y: BOOK + 1.85 },
            { point: 11, offset: 0, y: LIP },
            { point: 11, offset: 2, y: LIP + 0.4 },
            { point: 12, offset: -2, y: LANDING + ON },
            { point: 13, offset: 0, y: LANDING + ON },
            { point: 13, offset: 13, y: KRAFT + ON },
            { point: 14, offset: -1.5, y: KRAFT + ON },
            ...ridges(14, 0, 3, 12, 0.9),
            { point: 14, offset: 37.5, y: KRAFT + ON },
            { point: 21, offset: 0, y: KRAFT + ON },
            { point: 21, offset: 4.5, y: KRAFT + PENCIL },
            { point: 21, offset: 5.5, y: KRAFT + PENCIL - 0.1 },
            { point: 21, offset: 15.5, y: KRAFT + PENCIL - 0.1 },
            { point: 21, offset: 16.5, y: KRAFT + PENCIL },
            { point: 21, offset: 21, y: KRAFT + ON },
            // The book: its fanned edge, the page rising, the roll into the gutter, and the same again
            { point: 22, offset: 0, y: KRAFT + ON },
            { point: 22, offset: 4.5, y: 1.4 },
            { point: 22, offset: 13.5, y: 2.5 },
            { point: 22, offset: 17, y: 2.45 },
            { point: 22, offset: 21, y: 1.3 },
            { point: 22, offset: 25, y: 2.45 },
            { point: 22, offset: 28.5, y: 2.5 },
            { point: 22, offset: 37.5, y: 1.4 },
            { point: 22, offset: 42, y: KRAFT + ON },
            // Up to the first stack, easing off before the top
            { point: 23, offset: 1, y: KRAFT + ON },
            { point: 23, offset: 7, y: 0.9 },
            { point: 23, offset: 20, y: 4.5 },
            { point: 23, offset: 26.5, y: 5.85 },
            { point: 23, offset: 33, y: HIGH + ON },
            { point: 24, offset: -1.5, y: HIGH + ON },
            ...deck(24, FREE[0], FREE[1]),
            { point: 25, offset: 1.5, y: LOW + ON },
            // Down a step onto the laptop, and off its far side
            { point: 26, offset: -2, y: LOW + ON },
            { point: 26, offset: 1.5, y: PAD + ON },
            { point: 28, offset: 1, y: PAD + ON },
            { point: 28, offset: 3, y: ON },
            { point: 29, offset: -1, y: ON },
            { point: 29, offset: 1.5, y: MAT + ON },
        ],
        startOffset: 2,
        // Everything on a desk is flat
        bankGain: 0,
        maxBank: 0,
        sectors: [
            { name: 'Mat & book', fromPoint: 0 },
            { name: 'Brown paper', fromPoint: 13 },
            { name: 'Bridge & laptop', fromPoint: 23 },
        ],
        kickers: [],
        gaps: [
            { point: 11, offset: 0.5, length: 14.5 },
            { point: 28, offset: 0, length: 4 },
        ],
    },
    environment: {
        // Behind the studio (desk/room.ts) there's nothing to see; its air is the fog's
        skyTop: '#c9c5bd',
        skyHorizon: '#dcd8cf',
        fog: { color: '#dcd8cf', near: 420, far: 1900 },
        sun: { color: '#fff3e2', intensity: 3, direction: [-0.7, 0.68, 0.2], distance: 90 },
        hemisphere: { sky: '#f3efe6', ground: '#a98d6c', intensity: 0.75 },
        indoor: { reflection: 0.9 },
    },
    scenery: { rocks: 0, cacti: 0, shrubs: 0, palms: 0, backdropMesas: 0, grandstand: false },
    // In front of the laptop, turned so its screen stands behind the car
    paddock: { distance: -93, side: -1, offset: 30, y: 0, turn: 171, view: { pitch: 5.5, distance: 13 } },
    desk: {
        // 150 × 90 cm
        x: -77.5,
        z: 0,
        width: 225,
        depth: 135,
        // A1
        mat: { x: -120.5, z: 4, width: 135, depth: 90, height: MAT, color: '#257a5c', print: '#a9dcc4' },
        books: [
            { x: 7, z: 39, width: 54, depth: 42, height: BOOK, cover: '#c02a1e', ink: '#e2ddd0', title: 'RCNG', surface: 'asphalt' },
            // The notebook and the paperback that hold the bridge's low end
            { x: 25.9, z: -30, width: 15.7, depth: 35, height: PAD, cover: '#2b2c30', surface: 'asphalt' },
            { x: 26, z: -30, y: PAD, width: 14.6, depth: 33.5, height: LOW - PAD, cover: '#ece5d6', surface: 'asphalt' },
            // and the stack at its other end
            { x: 78, z: -30, width: 16.6, depth: 35, height: 3.5, cover: '#27406b', ink: '#f4f1ea', title: 'Red Mesa Loop', surface: 'asphalt' },
            { x: 78, z: -30, y: 3.5, width: 16, depth: 34, height: HIGH - 3.5, cover: '#c8763a', surface: 'asphalt' },
            // What the jump lands on
            { x: 68, z: 38.5, width: 36, depth: 44, height: LANDING, cover: '#e5a92a', ink: '#1d1e21', title: 'Sketchbook', surface: 'asphalt' },
            // A pile of them in the corner
            { x: -168, z: -50, yaw: 92, width: 30, depth: 24, height: 5.2, cover: '#2f3f63', ink: '#f4f1ea', title: 'Mars Crater Run' },
            { x: -168, z: -51, y: 5.2, yaw: 86, width: 28, depth: 22, height: 3.9, cover: '#ece5d6', ink: '#1d1e21', title: 'Moon Rift Run' },
            { x: -167, z: -50, y: 9.1, yaw: 97, width: 26, depth: 20, height: 4.6, cover: '#c8763a', ink: '#f0eee7', title: 'Red Mesa Rally' },
        ],
        ramps: [
            { from: [8, 0], to: [9, 0] },
            // Either side of the pencils
            { from: [21, 0], to: [21, 4.5] },
            { from: [21, 16.5], to: [21, 21] },
            // The kicker, chevrons of red tape on it; down from the landing; up to the bridge
            { from: [11, -17], to: [11, 0], base: BOOK, chevrons: 3 },
            { from: [13, 0], to: [13, 13] },
            { from: [23, 1], to: [23, 33] },
        ],
        ruler: { from: [-162, MAT, -3], to: [-117, MAT, 3], width: 9 },
        laptop: { x: -9, z: -42, width: 53, depth: 37, height: PAD },
        tablet: { x: -81.5, z: 38, width: 30, depth: 21, height: TABLET },
        lamps: [
            { x: -58, z: -55, elbow: [-45, 46, -61], head: [-78, 54, -24], aim: [-100, 4] },
            // Reaching over the gap, for whoever jumps it at night
            { x: 104, z: 2, elbow: [112, 48, 2], head: [66, 62, 16], aim: [56, 38] },
        ],
        // 30 cm rules, end to end on the stacks
        span: { from: 75.5, to: 30.5, z: -30, rules: 3, width: 4.8, sag: SAG, free: [[73 - FREE[0], HIGH], [73 - FREE[0] - FREE[1], LOW]], pylons: [[78, HIGH], [26, LOW]], out: 12.2 },
        cameras: [{ x: -66, z: 4, yaw: -14 }],
        rolls: [
            { x: -47.5, z: 11, color: '#e9b824' },
            { x: -42.5, z: 7.5, color: '#c8281d' },
            { x: -106, z: 20, yaw: 64, color: '#e9b824', film: 47 },
            { x: -33, z: 50, yaw: -24, color: '#2c6e57', lying: true },
            { x: -126, z: -7, color: '#2c6e57' },
        ],
        photos: [
            { x: -83, z: 15.5, yaw: 12, shot: 0 },
            { x: -93, z: 2, yaw: -9, shot: 1 },
            { x: -106, z: 11, yaw: 24, shot: 2 },
        ],
        sheets: [
            { x: -32, z: 13, yaw: 7, size: 'A4', print: 'dots' },
            { x: -133, z: 20, yaw: -12, size: 'A5', print: 'plan' },
            { x: -45, z: -9, yaw: 11, size: 'A5', color: '#e9c64b' },
        ],
        pencils: [
            { x: -36, z: 60.5, yaw: -3, color: '#1f2023' },
            { x: -137, z: 9, yaw: -24, color: '#c8281d', length: 0.8 },
            { x: -80, z: 56, yaw: 4, color: '#e8b42c', length: 0.7 },
            { x: 126, z: 10, yaw: 33, color: '#1f2023', length: 0.6 },
            { x: 206, z: 54, yaw: -12, color: '#c8281d' },
        ],
        pens: [
            { x: 14, z: 1, yaw: 74, color: '#1a1b1e' },
            { x: -96, z: -54, yaw: 3, color: '#c8281d' },
            // The marker that drew the road
            { x: 160, z: 15, yaw: -21, color: '#1a1b1e' },
        ],
        glue: [{ x: -152, z: 58, yaw: 8, radius: [6, 2.6] }],
        acetate: [],
        bottles: [{ x: -169, z: 56, yaw: 9 }],
        erasers: [
            { x: 20, z: 12, yaw: -30, color: '#c8281d' },
            { x: -118, z: 54, yaw: 14, color: '#f2efe8' },
        ],
        tapes: [
            { x: -148, z: 19, color: '#18191b' },
            { x: -48, z: 25, color: '#e0241b' },
            { x: 62, z: 3, color: '#e3d6b4' },
        ],
        clips: [
            { x: -27, z: 1, yaw: 30, color: '#1a1b1e' },
            { x: 92, z: -4, yaw: -40, color: '#1a1b1e' },
        ],
        table: {
            desk: { x: 149, z: 0, width: 200, depth: 135 },
            kraft: { from: 80, to: 241, z: 0, depth: 112, roll: 4.2 },
            foam: { from: [14, -0.75], to: [14, 36.75], width: 19 },
            raft: { from: [21, 4.5], count: 10 },
            spread: { from: [22, 0], to: [22, 42], depth: 31, edge: 4.5, cover: '#27406b' },
            mug: { x: 201, z: 3, yaw: 205 },
            spill: { x: 215.5, z: 3, radius: [8.5, 5] },
            sharpener: { x: 180, z: 25, yaw: 28 },
            doodles: [
                { kind: 'mesa', x: 144, z: 0, size: 4.6 },
                { kind: 'cactus', x: 166, z: 3, size: 3.6 },
                { kind: 'cactus', x: 174, z: 6, size: 2.4 },
                { kind: 'sun', x: 158, z: -7, size: 2.3 },
                { kind: 'cactus', x: 224, z: 51, size: 3 },
                { kind: 'mesa', x: 216, z: -49, size: 2.6 },
            ],
            balls: [
                { x: 101, z: 52, radius: 3.3, color: '#f1eee6' },
                { x: 104, z: 24, radius: 2.7, color: '#f1eee6' },
                { x: 132, z: 23, radius: 3.6, color: '#e9c64b' },
                { x: 168, z: 52, radius: 3.4, color: '#f1eee6' },
                { x: 192, z: 25, radius: 2.6, color: '#c9a071' },
                { x: 203, z: 20, radius: 3.5, color: '#f1eee6' },
                { x: 231, z: 38, radius: 3.8, color: '#f1eee6' },
                { x: 224, z: -40, radius: 3.2, color: '#c9a071' },
                { x: 204, z: -17, radius: 3.1, color: '#f1eee6' },
                { x: 192, z: -43, radius: 3.7, color: '#f1eee6' },
                { x: 182, z: -12, radius: 2.5, color: '#d8281c' },
            ],
            shavings: [
                { x: 182, z: 30, radius: [6, 5], count: 60 },
                { x: 178, z: 39, radius: [9, 5.5], count: 90 },
                { x: 207, z: -25, radius: [8, 6], count: 70 },
            ],
        },
    },
}
