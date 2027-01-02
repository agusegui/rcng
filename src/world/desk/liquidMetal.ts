// Liquid Metal, from Paper Shaders (https://shaders.paper.design, Copyright 2026 Paper, Apache 2.0; see
// THIRD_PARTY_NOTICES), for the laptop's screen: the image mode of `liquidMetalFragmentShader`
// (@paper-design/shaders 0.0.84), rewritten in TSL so it draws straight onto the glass, at the
// resolution it's seen at, with no canvas of its own to copy each frame.
//
// Changed from the original: TSL for GLSL, only the image mode, no contour range 2, no tint, no
// resolution-based blur, and the result converted to linear light for the game's renderer.
//
// The mask (`public/models/worlds/desk-metal.webp`: r = how near the shape's edge, g = its opacity) is
// the original's own `toProcessedLiquidMetal`, run once over the wordmark.

import * as THREE from 'three/webgpu'

const { Fn, texture, vec2, vec3, vec4, float, uv, time, smoothstep, mix, length, fract, clamp, min, max, pow, abs, floor, mod, dot, fwidth, sin, cos, color, step } = THREE.TSL
type Float = THREE.Node<'float'>
type Vec2 = THREE.Node<'vec2'>
type Vec3 = THREE.Node<'vec3'>

export interface LiquidMetalOptions {
    /** What the metal lies on. */
    back: string
    repetition: number
    softness: number
    shiftRed: number
    shiftBlue: number
    distortion: number
    contour: number
    /** Degrees. */
    angle: number
    speed: number
}

/** The original's default preset. */
const defaults: LiquidMetalOptions = { back: '#aaaaac', repetition: 2, softness: 0.1, shiftRed: 0.3, shiftBlue: 0.3, distortion: 0.07, contour: 0.4, angle: 70, speed: 1 }

const permute = (x: Vec3): Vec3 => mod(x.mul(34).add(1).mul(x), 289) as unknown as Vec3
/** Ashima's 2D simplex noise, as the original has it. */
const snoise = Fn(([p]: [Vec2]) => {
    const C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439)
    const i = floor(p.add(dot(p, C.yy)))
    const x0 = p.sub(i).add(dot(i, C.xx))
    const first = step(x0.y, x0.x)
    const i1 = vec2(first, first.oneMinus())
    const x1 = x0.add(C.x).sub(i1)
    const x2 = x0.add(C.z)
    const cell = mod(i, 289)
    const q = permute(permute(vec3(0, i1.y, 1).add(cell.y) as Vec3).add(vec3(0, i1.x, 1)).add(cell.x) as Vec3)
    const m0 = max(vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)).oneMinus().sub(0.5), 0)
    const m = m0.mul(m0).mul(m0).mul(m0)
    const x = fract(q.mul(C.w)).mul(2).sub(1)
    const h = abs(x).sub(0.5)
    const a0 = x.sub(floor(x.add(0.5)))
    const fade = m.mul(float(1.79284291400159).sub(a0.mul(a0).add(h.mul(h)).mul(0.85373472095314)))
    const g = vec3(a0.x.mul(x0.x).add(h.x.mul(x0.y)), a0.y.mul(x1.x).add(h.y.mul(x1.y)), a0.z.mul(x2.x).add(h.z.mul(x2.y)))
    return dot(fade, g).mul(130)
}) as unknown as (p: Vec2) => Float

/** `mask` lies on a plane of `aspect` (w / h), fitted across `fit` of its width, `low` of the plane's height under its middle. */
export function liquidMetal(mask: THREE.Texture, aspect: number, maskAspect: number, fit: number, low = 0, options: Partial<LiquidMetalOptions> = {}): THREE.MeshBasicNodeMaterial {
    const o = { ...defaults, ...options }
    const texel = vec2(1 / 1024, maskAspect / 1024)
    const shade = Fn(() => {
        const t = time.mul(o.speed).add(2.8).mul(0.3)
        // The mask's own frame, y down as in the original
        const plane = uv().sub(0.5)
        const at = vec2(plane.x.div(fit), plane.y.add(low).negate().mul(maskAspect / aspect / fit)).add(0.5).toVar()
        const sample = (dx: number, dy: number) => texture(mask, vec2(at.x.add(texel.x.mul(dx)), at.y.add(texel.y.mul(dy)).oneMinus()))
        const image = sample(0, 0)
        const inside = step(0, at.x).mul(step(at.x, 1)).mul(step(0, at.y)).mul(step(at.y, 1))

        // How near the edge, blurred 3 × 3
        const r = 6
        let sum = image.r.mul(4)
        for (const [x, y, weight] of [[0, -r, 2], [0, r, 2], [-r, 0, 2], [r, 0, 2], [-r, -r, 1], [r, -r, 1], [-r, r, 1], [r, r, 1]]) sum = sum.add(sample(x, y).r.mul(weight))
        const edge = pow(sum.div(16), 1.6).mul(smoothstep(0, 0.4, o.contour)).toVar()
        const opacity = image.g.mul(inside)

        const turn = ((-o.angle + 70) * Math.PI) / 180
        const c = at.sub(0.5)
        const turned = vec2(c.x.mul(Math.cos(turn)).sub(c.y.mul(Math.sin(turn))), c.x.mul(Math.sin(turn)).add(c.y.mul(Math.cos(turn)))).add(0.5)
        const rising = turned.x.sub(turned.y).toVar()
        const falling = turned.x.add(turned.y)
        const light = vec3(0.98, 0.98, 1)
        const dark = vec3(0.1, 0.1, smoothstep(0.7, 1.3, falling).mul(0.1).add(0.1))

        const dist = length(c.add(vec2(0, rising.mul(0.2))))
        const spin = float(0.25).sub(rising.mul(0.2)).mul(Math.PI)
        // GLSL's column-major mat2(cos, sin, −sin, cos) * uv
        const direction = c.x.mul(cos(spin)).sub(c.y.mul(sin(spin))).toVar()

        const y = clamp(at.y, 0.0001, 1).toVar()
        const bump = pow(dist.mul(1.8), 1.2).oneMinus().mul(pow(y, 0.3)).toVar()
        const thin1 = bump.mul(0.4).oneMinus().mul(0.12 / o.repetition).toVar()
        const thin2 = bump.mul(0.4).add(1).mul(0.07 / o.repetition).toVar()
        const wide = float(1).sub(thin1).sub(thin2)

        const noise = snoise(at.sub(t)).toVar()
        edge.addAssign(edge.oneMinus().mul(o.distortion).mul(noise))
        direction.addAssign(rising)
        const rim = smoothstep(0, 1, edge).toVar()
        direction.subAssign(noise.mul(2).mul(rising).mul(rim.mul(rim.oneMinus())))
        direction.addAssign(rim.oneMinus().mul(0.2 * o.contour ** 4))
        bump.mulAssign(clamp(pow(y, 0.1), 0.3, 1))
        direction.mulAssign(float(1.1).sub(edge).mul(bump).add(0.1))
        direction.mulAssign(smoothstep(0.5, 1, edge).oneMinus().mul(0.6).add(0.4))
        direction.addAssign(smoothstep(0.1, 0.2, y).mul(smoothstep(0.2, 0.4, y).oneMinus()).mul(0.18))
        direction.addAssign(smoothstep(0.1, 0.2, y.oneMinus()).mul(smoothstep(0.2, 0.4, y.oneMinus()).oneMinus()).mul(0.03))
        direction.mulAssign(y.mul(y).mul(0.5).add(0.5))
        direction.mulAssign(o.repetition)
        direction.subAssign(t)

        // Red and blue run a little apart
        const spread = clamp(bump.oneMinus(), 0, 1)
        const red = spread
            .add(bump.mul(noise).mul(0.03))
            .add(smoothstep(-0.1, 0.2, y).mul(smoothstep(0.1, 0.5, y).oneMinus()).mul(smoothstep(0.4, 0.6, bump).mul(smoothstep(0.4, 1, bump).oneMinus())).mul(5))
            .sub(rising)
            .mul(o.shiftRed / 20)
        const blue = spread
            .mul(1.3)
            .add(smoothstep(0, 0.4, y).mul(smoothstep(0.1, 0.8, y).oneMinus()).mul(smoothstep(0.4, 0.6, bump).mul(smoothstep(0.4, 0.8, bump).oneMinus())))
            .sub(edge.mul(0.2))
            .mul(o.shiftBlue / 20)
        const softness = 0.05 * o.softness
        const blur = smoothstep(0, 1, edge).mul(0.5 * THREE.MathUtils.smoothstep(o.repetition, 1, 10)).add(softness)
        const second = thin2.sub(smoothstep(0, 1, edge.add(bump)).mul(0.02)).toVar()

        const relief = smoothstep(0.2, 0.8, bump).toVar()
        const channel = (c1: Float, c2: Float, along: Float, extra: Float | number) => {
            const p = fract(along).toVar()
            const b = blur.add(fwidth(p)).add(extra).toVar()
            const over = (from: Float, to: Float, border: Float, soft: Float) => mix(from, to, smoothstep(border, border.add(soft), p)) as unknown as Float
            const b2 = b.mul(2) as unknown as Float
            let ch = mix(c2, c1, smoothstep(0, b2, p)) as unknown as Float
            ch = over(ch, c2, thin1, b2)
            ch = over(ch, c1, thin1.add(relief.oneMinus().mul(0.4).mul(second)) as Float, b2)
            ch = over(ch, c2, thin1.add(relief.oneMinus().mul(0.5).mul(second)) as Float, b2)
            const border = thin1.add(second) as unknown as Float
            ch = over(ch, c1, border, b2)
            const fall = mix(c1, c2, smoothstep(0, 1, p.sub(border).div(wide))) as unknown as Float
            return over(ch, fall, border, b.mul(0.5) as unknown as Float)
        }
        const metal = vec3(
            channel(light.x, dark.x, direction.add(red) as unknown as Float, bump.mul(0.1 * (o.shiftRed / 20)).add(0.05).mul(softness) as unknown as Float),
            channel(light.y, dark.y, direction as unknown as Float, float(softness * 0.05).div(max(abs(rising.oneMinus()), 0.001)) as unknown as Float),
            channel(light.z, dark.z, direction.sub(blue) as unknown as Float, 0),
        )
        return vec4(mix(color(o.back), pow(min(max(metal, 0), 1), vec3(2.2)), opacity), 1)
    })
    const material = new THREE.MeshBasicNodeMaterial()
    material.colorNode = shade()
    return material
}
