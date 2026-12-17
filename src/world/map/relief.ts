// Track relief (on unless ?relief=0 or ?classic): the road's small shape, felt by the wheels and drawn
// by the road from one formula over one noise tile, so what you see is what you drive over.
//
//   dirt     washboard: ridges across the road every 0.75 m, in stretches; potholes; shallow ruts
//   sand     swells every 4.5 m or so that set the car wallowing near its own pitch; soft ruts
//   mud      deep ruts along two driving lines that grab the wheels; potholes that hold water
//   snow     soft drifts, shallow ruts
//   asphalt and ice stay smooth: the reference
//
// (The track's own "whoops", on its control points, are a different thing: big rollers built into
// the road's centre line. The relief rides on top of them.)
//
// Coordinates are the track's own: s metres along the lap, l metres right of the centre line. The
// surface weights (dirt, sand, mud, snow) blend along the road as its colours do, and fade out over
// the last metre before each berm so the edges meet the flat shoulders.
//
// Drawing: the road mesh is finer where there is relief and carries the coarse shape (everything but
// the washboard), with each vertex's height and sunk depth for the shader, which darkens hollows,
// puddles the deep ones and adds the washboard as a bump: the only part it computes per pixel.
// Physics (VehiclePhysics): each wheel on the road looks up the relief under its contact point. Its
// suspension mount drops by that height, so the spring and the damper both work as if the ground
// were raised there, and the slope under it pushes the wheel.
//
// The washboard is written twice, once for the CPU (reliefParts) and once as a TSL node
// (reliefNode). Keep the two in step: same samples of the tile, same constants.

import * as THREE from 'three/webgpu'
import type { SurfaceId } from '../../data/surfaces'
import { groundNoise } from './groundNoise'

const { texture, vec2, vec4, sin, smoothstep, dot, attribute } = THREE.TSL

/** Per surface: dirt, sand, mud, snow (asphalt and ice: none). */
export type ReliefWeights = [number, number, number, number]

export function reliefWeights(surface: SurfaceId): ReliefWeights {
    switch (surface) {
        case 'dirt':
            return [1, 0, 0, 0]
        case 'sand':
            return [0, 1, 0, 0]
        case 'mud':
            return [0, 0, 1, 0]
        case 'snow':
            return [0, 0, 0, 1]
        default:
            return [0, 0, 0, 0]
    }
}

/** Amplitudes (m) of each feature, per surface weight (dirt, sand, mud, snow). */
const AMP = {
    washboard: [0.012, 0, 0, 0], // ± (2.4 cm ridge to trough)
    swells: [0, 0.06, 0, 0], // ±, times 0.3..1 along the stretch
    ruts: [0.03, 0.04, 0.1, 0.05], // depth
    holes: [0.08, 0, 0.06, 0], // depth
    lumps: [0.015, 0.02, 0.03, 0.07], // ±
} as const

/** The relief fades out over this last stretch before each berm (m), at full strength inside it. */
const EDGE = { berm: 0.32, fade: 1.1 }

const TAU = Math.PI * 2
const SIZE = 256

const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
}
const weigh = (w: ReliefWeights, amp: readonly number[]) => w[0] * amp[0] + w[1] * amp[1] + w[2] * amp[2] + w[3] * amp[3]

/** 1 across the driven road, easing to 0 at the berms (half: half the road's width). */
export function reliefFade(l: number, half: number): number {
    return smooth(half - EDGE.berm, half - EDGE.fade, Math.abs(l))
}

let data: Uint8Array | null = null

/** The tile's channel (0 r … 3 a) at (u, v), bilinear and wrapping, as the GPU samples it at mip 0. */
export function tap(u: number, v: number, channel: number): number {
    data ??= groundNoise().image.data as Uint8Array
    const x = u * SIZE - 0.5
    const y = v * SIZE - 0.5
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const at = (i: number, j: number) => data![((((j % SIZE) + SIZE) % SIZE) * SIZE + (((i % SIZE) + SIZE) % SIZE)) * 4 + channel] / 255
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx
    return top + (bottom - top) * fy
}

/**
 * The relief's height (m, + up) at (s, l) on the road. `fine` false leaves out the washboard, which
 * the mesh is too coarse to carry (the shader draws it).
 */
export function reliefHeight(s: number, l: number, w: ReliefWeights, fine = true): number {
    if (!w[0] && !w[1] && !w[2] && !w[3]) return 0
    const parts = reliefParts(s, l)
    return (
        (fine ? weigh(w, AMP.washboard) * parts.washboard : 0) +
        weigh(w, AMP.swells) * parts.swells +
        weigh(w, AMP.ruts) * parts.rut +
        weigh(w, AMP.holes) * parts.holes +
        weigh(w, AMP.lumps) * parts.lumps
    )
}

/** For the mesh: the coarse height (all but the washboard) and the part of it sunk in ruts and holes (m). */
export function reliefShape(s: number, l: number, w: ReliefWeights): { height: number; sunk: number } {
    if (!w[0] && !w[1] && !w[2] && !w[3]) return { height: 0, sunk: 0 }
    const parts = reliefParts(s, l)
    const sunk = weigh(w, AMP.ruts) * parts.rut + weigh(w, AMP.holes) * parts.holes
    return { height: sunk + weigh(w, AMP.swells) * parts.swells + weigh(w, AMP.lumps) * parts.lumps, sunk }
}

/** The two driving lines' centres across the road (m) at `s`: each carries a pair of grooves 1.7 m apart. */
export function rutLines(s: number): { a: number; b: number } {
    return { a: -1.45 + (tap(s / 29, 0.29, 3) - 0.5) * 1.4, b: 1.35 + (tap(s / 41, 0.61, 3) - 0.5) * 1.4 }
}

/** Each feature's shape at (s, l), unscaled (−1..1 or −1..0). */
function reliefParts(s: number, l: number) {
    // Washboard: ridges across the road every 0.75 m, wandering a little, in stretches
    const patch = smooth(0.36, 0.6, tap(s / 90, 0.13, 0))
    const washboard = Math.sin((s / 0.75 + (tap(s / 11, l / 11 + 0.5, 3) - 0.5) * 1.2) * TAU) * patch
    // Swells: every 4.5 m or so, uneven in length and height
    const swell = smooth(0.3, 0.7, tap(s / 23, 0.47, 0)) * 0.7 + 0.3
    const swells = Math.sin((s / 4.5 + (tap(s / 37, 0.71, 0) - 0.5) * 3) * TAU) * swell
    // Ruts: two driving lines, each a pair of grooves a car's track apart, meandering (trail.ts draws
    // its wheel lines on the same two)
    const { a, b } = rutLines(s)
    const groove = (x: number) => Math.exp(-((x / 0.22) ** 2))
    const rut = -Math.min(1, groove(l - a + 0.85) + groove(l - a - 0.85) + groove(l - b + 0.85) + groove(l - b - 0.85))
    // Potholes: a few of the pebble cells (1.4 m apart), thinned by a second noise so they come
    // one here, two there, in the stretches that have them
    const holes =
        -smooth(0.5, 0.85, tap(s / 22.4, l / 22.4 + 0.37, 1)) *
        smooth(0.56, 0.68, tap(s / 8.3, l / 8.3 + 0.61, 3)) *
        smooth(0.45, 0.62, tap(s / 53, l / 53 + 0.21, 0))
    // Lumps: soft drifts
    const lumps = (tap(s / 5.2, l / 5.2 + 0.83, 0) - 0.5) * 2
    return { washboard, swells, rut, holes, lumps }
}

type Vec2Node = ReturnType<typeof attribute<'vec2'>>
type Vec4Node = ReturnType<typeof attribute<'vec4'>>

/**
 * The relief as TSL nodes, from the relief grid's attributes: `track` (s, l), `relief` (weights, faded
 * at the berms) and `shape` (the vertex's coarse height and sunk depth, from reliefShape). Only the
 * washboard is computed here.
 */
export function reliefNode(track: Vec2Node, w: Vec4Node, shape: Vec2Node) {
    const noise = texture(groundNoise())
    const n = (u: Parameters<typeof vec2>[0], v: Parameters<typeof vec2>[1]) => noise.sample(vec2(u, v))
    const s = track.x
    const l = track.y
    const patch = smoothstep(0.36, 0.6, n(s.div(90), 0.13).r)
    const washboard = sin(s.div(0.75).add(n(s.div(11), l.div(11).add(0.5)).a.sub(0.5).mul(1.2)).mul(TAU)).mul(patch)
    const fine = dot(w, vec4(...AMP.washboard)).mul(washboard)
    return {
        /** The washboard alone: the mesh carries the rest, so the shader bumps by this. */
        fine,
        /** All of it (m): for shading hollows. */
        height: fine.add(shape.x),
        /** −1..1 on the washboard's crests and troughs (dirt only), for dusty crests. */
        crest: washboard.mul(w.x),
        /** 0..1: where water stands (deep mud ruts and holes). */
        puddle: smoothstep(0.06, 0.085, shape.y.negate()).mul(w.z),
    }
}

/** What a wheel gets: the height under it and its slope in world space (m per m). */
export interface ReliefSample {
    height: number
    slopeX: number
    slopeZ: number
}
