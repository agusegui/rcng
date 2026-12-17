// Water look (with the smooth ground): a creek that has depth. Each vertex knows how deep
// the water is there (level − ground, from the heightfield: no depth pre-pass) and which way it
// flows, so the shader can do what flat translucent water can't:
//
//   colour      sandy and clear in the shallows → green-teal where deep
//   opacity     zero at the shoreline, rising with depth (the bed shows through the shallows)
//   foam        a broken band just off the shoreline, lapping slowly
//   waves       bands along the depth's contours that roll in toward the shore, each broken up its
//               own way: many at the shore, none in deep water (folio-2025's water ripples, Bruno
//               Simon, MIT: the idea, written anew; see THIRD_PARTY_NOTICES)
//   ripples     two layers of the ground's noise tile carried downstream (a two-phase flow map,
//               so the pattern never stretches however long the race runs) → a bumped normal
//   reflection  the sky's colour at grazing angles (fresnel), plus the sun's own specular

import * as THREE from 'three/webgpu'
import { skyTint, TIME } from '../../render/DayCycle'
import { groundNoise } from './groundNoise'

const {
    attribute, positionWorld, positionView, normalView, positionViewDirection, vec3, float, mix, smoothstep,
    dot, normalize, cross, abs, sign, time, faceDirection, pow, texture, color, max, clamp, sin, fract, floor,
} = THREE.TSL

/** Seconds a flow-map layer runs before it fades out and restarts. */
const PERIOD = 3.5

export function waterMaterial(sky: THREE.ColorRepresentation): THREE.MeshStandardNodeMaterial {
    const noise = texture(groundNoise())
    const depth = attribute<'float'>('depth', 'float')
    const flow = attribute<'vec2'>('flow', 'vec2')
    const p = positionWorld.xz

    // Two layers half a period apart; each restarts while the other is at full weight
    const phaseA = fract(time.div(PERIOD))
    const phaseB = fract(time.div(PERIOD).add(0.5))
    const blend = abs(phaseA.sub(0.5)).mul(2)
    const flowed = (size: number, speed: number, offset: number) =>
        mix(
            noise.sample(p.sub(flow.mul(phaseA.mul(PERIOD * speed))).div(size).add(offset)),
            noise.sample(p.sub(flow.mul(phaseB.mul(PERIOD * speed))).div(size).add(offset + 0.5)),
            blend,
        )

    const h1 = flowed(3.4, 1, 0).r
    const h2 = flowed(1.2, 1.5, 0.3).a
    const height = h1.mul(0.06).add(h2.mul(0.03))

    // Bumped normal from the ripple height (same derivative trick as the ground)
    const sigmaX = positionView.dFdx()
    const sigmaY = positionView.dFdy()
    const r1 = cross(sigmaY, normalView)
    const r2 = cross(normalView, sigmaX)
    const det = dot(sigmaX, r1).mul(faceDirection)
    const grad = sign(det).mul(r1.mul(height.dFdx()).add(r2.mul(height.dFdy())))
    const normal = normalize(abs(det).mul(normalView).sub(grad))

    // Scaled for fords and ponds (tens of cm): the bed shows through the shallows, teal where deep
    const wet = smoothstep(0, 0.03, depth)
    const deepness = smoothstep(0.02, 0.5, clamp(depth, 0, 3))
    const base = mix(color('#b9ae80'), color('#1f6466'), deepness)
    // Light streaks carried downstream: reads as moving water even with the sun behind the camera
    const streaks = smoothstep(0.58, 0.8, h1.mul(0.6).add(h2.mul(0.4))).mul(0.1).mul(deepness.mul(0.7).add(0.3))
    // Foam: a band from the shoreline to ~12 cm deep, broken up and lapping
    const band = smoothstep(0, 0.015, depth).mul(smoothstep(0.14, 0.03, depth))
    const lap = sin(time.mul(1.3).add(depth.mul(45))).mul(0.1)
    const lapping = band.mul(smoothstep(0.38, 0.6, flowed(2.2, 0.6, 0.7).r.add(lap)))
    // Waves rolling in: the phase grows with depth and time, so each band walks toward the shore
    const k = clamp(depth.div(0.5), 0, 1)
    // The depth is linear across each of the mesh's triangles, so its contours run straight and
    // kink at every edge: a slow warp lets the bands wander instead
    const warp = noise.sample(p.mul(0.11).add(0.37)).a.sub(0.5).mul(0.7)
    const phase = k.mul(4.5).add(time.mul(0.32)).add(warp)
    const index = floor(phase)
    const crest = fract(phase)
    const own = noise.sample(p.mul(0.07).add(index.mul(0.345))).a
    const width = float(0.05).add(float(1).sub(k).mul(0.2)).mul(own.add(0.3))
    const wave = smoothstep(0, 0.03, crest).mul(smoothstep(width, width.mul(0.5), crest))
    const broken = smoothstep(0.36, 0.56, noise.sample(p.mul(0.18).add(index.mul(0.71))).r)
    // Only over a shelf that slopes gently: where the bed drops away steeply (a ford's edge) they'd
    // bunch into a line, and over a flat one (the ford's bed) they'd trace the mesh's triangles
    const steep = attribute<'float'>('steep', 'float')
    const shelf = smoothstep(0.3, 0.12, steep).mul(smoothstep(0.025, 0.06, steep))
    const waves = wave.mul(broken).mul(shelf).mul(pow(float(1).sub(k), 1.3)).mul(smoothstep(0.005, 0.03, depth))
    const foam = max(lapping, waves.mul(0.85))
    const fresnel = pow(float(1).sub(max(dot(normal, positionViewDirection), 0)), 4)

    const material = new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: 0.06, metalness: 0 })
    material.colorNode = mix(base.add(streaks), vec3(0.95, 0.95, 0.9), foam)
    material.normalNode = normal
    // Glossy, but not a mirror: at 0.06 every ripple facet threw the sun back as a pinpoint, a
    // glitter of gold under bloom wherever the camera looked down on the shallows
    material.roughnessNode = mix(mix(float(0.17), float(0.1), deepness), float(0.7), foam)
    // ?time: the sky it reflects turns with the day
    material.emissiveNode = (TIME ? skyTint : color(new THREE.Color(sky))).mul(fresnel.mul(0.55)).mul(float(1).sub(foam)).mul(wet)
    material.opacityNode = max(wet.mul(mix(float(0.22), float(0.9), deepness).add(streaks)), foam.mul(0.9))
    return material
}
