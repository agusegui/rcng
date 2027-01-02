// Ground look (on unless ?ground=0 or ?classic): procedural surface detail for the terrain and the
// road, in TSL. Nothing here changes a shape the wheels touch: it's all shading.
//
//   cover (vertex attribute)  x sand · y hard-pan/dirt · z mud (wet) · w snow/ice; rock comes from
//                             the slope, so a cliff in any cover reads as rock
//   height (m, procedural)    sand ripples across the wind, pebbles on hard-pan, strata on rock,
//                             soft drifts on snow → a bump on the shading normal
//   albedo                    macro and mid patches so no stretch of ground is one flat colour,
//                             ripple crests lighter, pebbles lighter/darker, mud dark
//   cloud shadows             big soft noise drifting with the wind, dimming only the sun
//
// The noise is baked once into a tileable texture (groundNoise.ts) and sampled at several sizes:
// per-pixel procedural noise looked the same but cost ~10x more. Mipmaps keep far ground calm.

import * as THREE from 'three/webgpu'
import { groundNoise } from './groundNoise'
import { reliefNode } from './relief'
import type { TrackMarks } from './TrackMarks'

const {
    Fn, attribute, positionWorld, positionView, normalView, normalWorld, vec2, vec3, float, sin, mix, smoothstep,
    dot, normalize, cross, abs, sign, time, uniform, faceDirection, max, pow, texture, fwidth, color,
} = THREE.TSL

const TAU = Math.PI * 2

/** Mud a tyre prints out of the ford (TrackMarks), and rubber off a slide on tarmac. */
export const MUD = new THREE.Color('#4a3426')
export const RUBBER = new THREE.Color('#1c1b1d')

/** Where the wind blows from (xz, unit): ripples lie across it, clouds drift along it. */
export const wind = uniform(new THREE.Vector2(0.82, 0.57))
/** 0..1: how much of the sun the clouds take where they pass. */
export const cloudDepth = uniform(0.38)

export type Cover = ReturnType<typeof attribute<'vec4'>>
export type FloatNode = ReturnType<typeof float>

/**
 * The detail for one point of ground: albedo multiplier, height (m) and roughness. A trail changes
 * three things: `gravelScale` how many of hard-pan's pebbles survive (none where the wheels run),
 * `chips` where small stones lie (the ones traffic pushed out to its edges, on any cover), and
 * `ripples` how much of the sand's wind ripples are left (tyres flatten them).
 */
export function detail(cover: Cover, options: { gravelScale?: FloatNode; chips?: FloatNode; ripples?: FloatNode } = {}) {
    const noise = texture(groundNoise())
    const p = positionWorld.xz
    // One tile, sampled at several world sizes (m per repeat); channels in groundNoise.ts
    const at = (size: number, offset = 0) => noise.sample(p.div(size).add(offset))
    const centred = (value: ReturnType<typeof at>['a']) => value.sub(0.5).mul(2)

    // Rock: steep ground, whatever its cover
    const rock = smoothstep(0.82, 0.62, normalWorld.y)
    const flat = float(1).sub(rock)
    const sand = cover.x.mul(flat)
    const dirt = cover.y.mul(flat)
    const mud = cover.z.mul(flat)
    const snow = cover.w.mul(flat)

    // Sand ripples: across the wind, wavelength ~0.55 m, warped so they wander and fork
    const wander = at(40, 0.37).a
    const warp = centred(wander).mul(2.2).add(centred(at(9, 0.11).a).mul(0.35))
    const phase = dot(p, wind).div(0.55).add(warp)
    const crest = pow(sin(phase.mul(TAU)).mul(0.5).add(0.5), 1.6)
    // Fade the ripples out before a pixel spans half a wavelength (they're analytic: no mipmaps)
    const rippleAmp = wander.mul(0.6).add(0.55).mul(smoothstep(0.45, 0.2, fwidth(phase)))
    const ripple = crest.mul(0.028).mul(rippleAmp).mul(options.ripples ?? float(1))

    // Hard-pan: pebbles (~0.2 m) in gravel patches, each with a dark contact rim so it sits on the
    // ground (without one they read as dents with the sun behind the camera), and grit
    // Only about a third of the cells hold one, in loose clusters: a pebble in every cell read as a
    // regular field of dimples
    const stones = at(5.6)
    const patches = smoothstep(0.4, 0.62, at(31, 0.2).r).mul(smoothstep(0.54, 0.62, at(7.3, 0.43).b))
    const gravel = patches.mul(options.gravelScale ?? float(1))
    const pebble = smoothstep(0.3, 0.7, stones.g).mul(gravel)
    const rim = smoothstep(0.03, 0.2, stones.g).mul(smoothstep(0.42, 0.26, stones.g)).mul(gravel)
    const grit = centred(at(3, 0.5).b)
    // Chips: stones about 0.1 m, in loose clusters, lighter than the ground they lie on
    // (only where a trail asks for them: three reads of the noise the open ground does without)
    const chipCells = options.chips ? at(2.7, 0.37).g : null
    const chip = chipCells
        ? smoothstep(0.5, 0.78, chipCells)
              .mul(smoothstep(0.5, 0.68, at(6.1, 0.71).r))
              .mul(smoothstep(0.3, 0.7, at(1.9, 0.13).b))
              .mul(options.chips!)
        : float(0)

    // Rock: strata in height, cracked (skewed sampling so vertical faces don't smear)
    const skew = vec2(positionWorld.x.add(positionWorld.y), positionWorld.z.sub(positionWorld.y))
    const crack = centred(noise.sample(skew.div(7)).r)
    const strataPhase = positionWorld.y.div(0.75).add(crack.mul(0.35))
    const strata = sin(strataPhase.mul(TAU)).mul(smoothstep(0.45, 0.2, fwidth(strataPhase)))

    const height = ripple
        .mul(sand)
        .add(pebble.mul(0.03).add(grit.mul(0.005)).mul(dirt))
        .add(strata.mul(0.04).add(crack.mul(0.05)).mul(rock))
        .add(centred(at(2.5, 0.7).r).mul(0.02).mul(snow))
        .add(grit.mul(0.002).mul(mud))
        .add(chip.mul(0.014))

    // Albedo: patches at two scales everywhere, then each cover's own marks
    const macro = centred(at(120).r).mul(0.11).add(centred(at(14, 0.3).r).mul(0.05)).add(1)
    const sandTone = crest.sub(0.5).mul(0.08).mul(rippleAmp).mul(options.ripples ?? float(1)).add(1)
    const pebbleTone = mix(float(1), mix(float(1.06), float(1.3), stones.a), pebble).mul(float(1).sub(rim.mul(0.3)))
    const gritTone = grit.mul(0.05).add(1)
    const rockTone = strata.mul(0.06).add(crack.mul(0.08)).add(1)
    const chipTone = mix(float(1), mix(float(1.12), float(1.38), stones.a), chip)
    const albedo = macro
        .mul(chipTone)
        .mul(mix(float(1), sandTone, sand))
        .mul(mix(float(1), pebbleTone.mul(gritTone), dirt))
        .mul(mix(float(1), rockTone, rock))
        .mul(mix(float(1), float(0.72), mud))

    const roughness = mix(float(0.96), float(0.42), mud).sub(snow.mul(0.15))
    return { albedo, height, roughness }
}

export function bumped(h: FloatNode) {
    const dHdx = h.dFdx()
    const dHdy = h.dFdy()
    const sigmaX = positionView.dFdx()
    const sigmaY = positionView.dFdy()
    const n = normalView
    const r1 = cross(sigmaY, n)
    const r2 = cross(n, sigmaX)
    const det = dot(sigmaX, r1).mul(faceDirection)
    const grad = sign(det).mul(r1.mul(dHdx).add(r2.mul(dHdy)))
    return normalize(abs(det).mul(n).sub(grad))
}

/** Cloud shadow factor on the sun, 1 = clear: two big samples of the noise tile, drifting. */
export const cloudShade = Fn(() => {
    const noise = texture(groundNoise())
    const drift = wind.mul(time.mul(1.6))
    const field = noise.sample(positionWorld.xz.add(drift).div(420)).r.add(noise.sample(positionWorld.xz.add(drift.mul(1.3)).div(170)).a.mul(0.5))
    return float(1).sub(smoothstep(0.62, 0.95, field).mul(cloudDepth))
})

/** The terrain's and road's material: vertex colours × detail, bumped, under drifting clouds. */
export function groundMaterial(options: { side?: THREE.Side; relief?: boolean; marks?: TrackMarks | null } = {}): THREE.MeshStandardNodeMaterial {
    const cover = attribute<'vec4'>('cover', 'vec4')
    const d = detail(cover)
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, side: options.side ?? THREE.FrontSide })
    if (options.relief) {
        // The road's relief (relief.ts): the mesh carries its shape; the washboard is too fine for
        // the mesh, so it is a bump. Hollows are darker (packed, damp); deep mud ruts and holes hold water.
        const relief = reliefNode(attribute<'vec2'>('track', 'vec2'), attribute<'vec4'>('relief', 'vec4'), attribute<'vec2'>('shape', 'vec2'))
        const hollow = smoothstep(0, -0.08, relief.height)
        const dust = float(relief.crest).mul(0.07).add(1)
        material.colorNode = vec3(d.albedo).mul(dust).mul(float(1).sub(hollow.mul(0.22))).mul(mix(float(1), float(0.62), relief.puddle))
        material.normalNode = bumped(float(d.height.add(relief.fine)))
        material.roughnessNode = mix(max(float(0.3), d.roughness), float(0.12), relief.puddle)
    } else if (options.marks) {
        // The tarmac under ?trail: rubber off the cars' slides, mud carried out of the ford (TrackMarks)
        const mark = options.marks.sample(attribute<'vec2'>('track', 'vec2'))
        const rubber = mark.g.clamp(0, 1)
        const mud = mark.b.clamp(0, 1)
        material.vertexColors = false
        material.colorNode = mix(mix(attribute<'vec3'>('color', 'vec3').mul(vec3(d.albedo)), color(RUBBER), rubber.mul(0.6)), color(MUD), mud.mul(0.7))
        material.normalNode = bumped(float(d.height))
        material.roughnessNode = mix(max(float(0.3), d.roughness), float(0.55), rubber.mul(0.5))
    } else {
        material.colorNode = vec3(d.albedo)
        material.normalNode = bumped(float(d.height))
        material.roughnessNode = max(float(0.3), d.roughness)
    }
    wetBanks(material)
    const shade = cloudShade()
    material.receivedShadowNode = Fn(([shadow]: [FloatNode]) => shadow.mul(shade)) as unknown as typeof material.receivedShadowNode
    return material
}

// ------------------------------------------------------------------ the banks

/** The shore map's texels per side, over the whole terrain. */
const SHORE = 256
/** How near the water each spot of the map is (R: 1 at the water, 0 a few metres off), from setShore. */
const shoreMap = new THREE.DataTexture(new Uint8Array(SHORE * SHORE * 4), SHORE, SHORE, THREE.RGBAFormat, THREE.UnsignedByteType)
shoreMap.magFilter = THREE.LinearFilter
shoreMap.minFilter = THREE.LinearFilter
shoreMap.needsUpdate = true
const shoreLevel = uniform(-1e4)
const shoreOrigin = uniform(0)
const shoreSize = uniform(1)

/**
 * The map's water, for the banks (Terrain): its level, and how near it (0–1) any point is. Every
 * ground material reads it, the trail's too, so the ground is damp where it meets the water
 * whatever mesh it is. `null`: no water.
 */
export function setShore(water: { level: number; half: number; size: number; near: (x: number, z: number) => number } | null): void {
    const data = shoreMap.image.data as Uint8Array
    data.fill(0)
    shoreLevel.value = water ? water.level : -1e4
    if (water) {
        shoreOrigin.value = -water.half
        shoreSize.value = water.size
        for (let j = 0; j < SHORE; j++) {
            for (let i = 0; i < SHORE; i++) {
                const near = water.near(-water.half + ((i + 0.5) / SHORE) * water.size, -water.half + ((j + 0.5) / SHORE) * water.size)
                data[(j * SHORE + i) * 4] = Math.round(Math.max(0, Math.min(1, near)) * 255)
            }
        }
    }
    shoreMap.needsUpdate = true
}

/**
 * The banks: damp for half a metre above the water, and darker and glossy where the swash has
 * just run up, its reach rising and falling with the waves. Under the water it is dark but not
 * glossy: the water's surface does the reflecting there.
 */
function wetBanks(material: THREE.MeshStandardNodeMaterial): void {
    const near = texture(shoreMap).sample(positionWorld.xz.sub(shoreOrigin).div(shoreSize)).r
    const under = shoreLevel.sub(positionWorld.y)
    const reach = sin(time.mul(0.9).add(positionWorld.x.mul(0.21)).add(positionWorld.z.mul(0.17))).mul(0.045).sub(0.035)
    const damp = smoothstep(-0.55, -0.03, under).mul(near)
    const washed = smoothstep(reach.sub(0.08), reach, under).mul(near)
    const swash = washed.mul(smoothstep(0.06, 0.01, under))
    material.colorNode = (material.colorNode as unknown as ReturnType<typeof vec3>).mul(mix(float(1), float(0.6), damp)).mul(mix(float(1), float(0.85), washed))
    material.roughnessNode = mix(mix(material.roughnessNode as FloatNode, float(0.5), damp), float(0.25), swash)
    // A film of water smooths the grain: a sheen, not a glitter of glints off every bump
    material.normalNode = normalize(mix(material.normalNode as unknown as ReturnType<typeof vec3>, normalView, swash.mul(0.85)))
}

/** The cover weights for a surface id (sand, hard-pan, mud, snow/ice). */
export function coverOf(surface: string): [number, number, number, number] {
    switch (surface) {
        case 'sand':
            return [1, 0, 0, 0]
        case 'mud':
            return [0, 0, 1, 0]
        case 'snow':
        case 'ice':
            return [0, 0, 0, 1]
        case 'asphalt':
            return [0, 0.35, 0, 0]
        default:
            return [0, 1, 0, 0]
    }
}

