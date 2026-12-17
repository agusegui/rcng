// Trails (on unless ?trail=0 or ?classic): off the tarmac the road stops being a ribbon laid on the
// ground and becomes marks worn into it. Asphalt keeps its exact shape, edge lines and kerbs; dirt,
// sand, mud and snow become trails.
//
//   the ground runs through   the trail's mesh carries two colours and two covers, its own and the
//                             natural ground's under it (sampled off the terrain), and mixes them
//                             per pixel, so past its edge the trail IS the terrain
//   an uneven edge            the visible edge wanders ±0.9 m about the road's, each side on its own,
//                             and the ground drifts in across it in tongues
//   wheel lines               drawn on the relief's own ruts (relief.ts rutLines): what you see is
//                             what the wheels drop into; a lighter, looser strip between each pair
//   stones pushed out         a band of gravel along each edge, fewer pebbles on the driven line
//   tyre marks                TrackMarks: every car's real tracks, packed, scrubbed, muddy
//
// The physics doesn't change: the road's colliders and surfaces are the same. Past the collider the
// apron eases down onto the terrain and tucks under it, colour-matched, so no seam shows.

import * as THREE from 'three/webgpu'
import type { SurfaceId } from '../../data/surfaces'
import { bumped, cloudShade, detail, MUD, type Cover, type FloatNode } from './groundLook'
import { groundNoise } from './groundNoise'
import { lookPart } from '../../core/flags'
import { reliefNode } from './relief'
import type { TrackMarks } from './TrackMarks'
import type { IslandDef } from './types'

const { Fn, attribute, texture, vec2, vec3, vec4, float, mix, smoothstep, abs, max, clamp, exp, step, color } = THREE.TSL

/** Trails worn into the ground (on by default; ?trail=0 or ?classic leave them out). */
export const TRAIL = lookPart('trail')

/** How far past the road's edge the trail's mesh reaches, easing onto the terrain (m). */
export const APRON = 2.8

/** Tarmac keeps its formal shape; everything else becomes a trail. */
export function natural(surface: SurfaceId): boolean {
    return surface !== 'asphalt'
}


/**
 * The trail's material. Attributes: `color` (the trail's own colour), `ground` (the natural ground's
 * colour there), `cover` / `groundCover` (their covers, groundLook.coverOf), `track` (s, l), `edge`
 * (half the road's width there), and the relief's `relief` / `shape` (zeros where it has none).
 */
export function trailMaterial(marks: TrackMarks | null, islands: readonly IslandDef[] = []): THREE.MeshStandardNodeMaterial {
    const noise = texture(groundNoise())
    const n = (u: Parameters<typeof vec2>[0], v: Parameters<typeof vec2>[1]) => noise.sample(vec2(u, v))
    const track = attribute<'vec2'>('track', 'vec2')
    const s = track.x
    const l = track.y
    const half = attribute<'float'>('edge', 'float')
    const al = abs(l)

    // The visible edge wanders about the road's, each side on its own
    const right = step(0, l)
    const wobble = mix(n(s.div(17), 0.27).r, n(s.div(17), 0.77).r, right)
        .sub(0.5)
        .mul(1.8)
        .add(mix(n(s.div(4.5), 0.41).a, n(s.div(4.5), 0.93).a, right).sub(0.5).mul(0.7))
    const edge = half.add(wobble)
    // 0 on the trail, 1 on the natural ground; the ground drifts in across the edge in tongues
    const outside = smoothstep(edge.sub(0.35), edge.add(0.55), al)
    const tongue = smoothstep(0.6, 0.8, n(s.div(7.5), l.div(7.5).add(0.19)).a).mul(smoothstep(half.sub(3), half.sub(0.4), al))
    // Round an island (a rock outcrop, a cactus) the ground is its own: nobody drives there
    let kept = max(float(0), float(0))
    for (const island of islands) {
        const d = vec2(s.sub(island.distance), l.sub(island.lateral)).length()
        kept = max(kept, smoothstep(island.radius + 1.8, island.radius * 0.7, d))
    }
    const ground = max(max(outside, tongue.mul(0.85)), kept)
    const on = float(1).sub(ground)

    // Wheel lines on the relief's ruts (relief.ts rutLines), a loose strip between each pair
    const a = n(s.div(29), 0.29).a.sub(0.5).mul(1.4).sub(1.45)
    const b = n(s.div(41), 0.61).a.sub(0.5).mul(1.4).add(1.35)
    const groove = (x: typeof l) => exp(x.div(0.3).pow(2).negate())
    const lines = clamp(groove(l.sub(a).add(0.85)).add(groove(l.sub(a).sub(0.85))).add(groove(l.sub(b).add(0.85))).add(groove(l.sub(b).sub(0.85))), 0, 1).mul(on)
    const median = clamp(smoothstep(0.62, 0.2, abs(l.sub(a))).add(smoothstep(0.62, 0.2, abs(l.sub(b)))), 0, 1).mul(on)
    // The stones the traffic pushed out, in a band along each edge
    const band = smoothstep(1.3, 0.15, abs(al.sub(edge)))

    // The cars' own marks
    const mark = marks ? marks.sample(track) : vec4(0, 0, 0, 0)
    const packed = mark.r
    const scrub = mark.g
    const mud = clamp(mark.b, 0, 1)

    const cover = mix(attribute<'vec4'>('cover', 'vec4'), attribute<'vec4'>('groundCover', 'vec4'), ground) as unknown as Cover
    const d = detail(cover, {
        gravelScale: float(ground.mul(ground)),
        chips: float(band.mul(float(1).sub(lines)).mul(float(1).sub(packed.mul(2)).clamp(0, 1))),
        ripples: float(float(1).sub(clamp(lines.mul(0.75).add(on.mul(0.5)).add(packed.mul(1.6)).add(scrub), 0, 1))),
    })
    const relief = reliefNode(track, attribute<'vec4'>('relief', 'vec4'), attribute<'vec2'>('shape', 'vec2'))

    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide })
    material.colorNode = Fn(() => {
        let base = mix(attribute<'vec3'>('color', 'vec3'), attribute<'vec3'>('ground', 'vec3'), ground)
        base = base.mul(float(1).sub(lines.mul(0.16))).mul(float(1).add(median.mul(0.07)))
        // Tyres: packed darker and flatter, a slide's furrow darker still, mud printed out of the ford
        base = base.mul(float(1).sub(packed.mul(0.2))).mul(float(1).sub(scrub.mul(0.16)))
        base = mix(base, color(MUD), mud.mul(0.7))
        // The relief: hollows a little darker, dust on the washboard's crests, water in deep ruts
        const hollow = smoothstep(0, -0.08, relief.height)
        const dust = float(relief.crest).mul(0.07).add(1)
        return base.mul(vec3(d.albedo)).mul(dust).mul(float(1).sub(hollow.mul(0.18))).mul(mix(float(1), float(0.62), relief.puddle))
    })()
    material.normalNode = bumped(float(d.height.add(relief.fine).sub(packed.mul(0.012)).sub(scrub.mul(0.01))))
    // Churned mud is matt (wet-looking gloss on every rut's crest read as glossy tubes); only standing water shines
    material.roughnessNode = mix(mix(max(float(0.66), d.roughness), float(0.12), relief.puddle), float(0.5), mud.mul(0.6))
    const shade = cloudShade()
    material.receivedShadowNode = Fn(([shadow]: [FloatNode]) => shadow.mul(shade)) as unknown as typeof material.receivedShadowNode
    return material
}
