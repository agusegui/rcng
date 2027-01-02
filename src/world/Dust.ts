// Dust (on unless ?dust=0 or ?classic): what loose ground does when cars run over it.
//
//   puffs   soft sprites off every wheel on dirt, sand or snow, more with speed and wheelspin:
//           they rise a little, spread, drift downwind and thin out over a few seconds. Lit by the
//           sun (bright when it's behind them), the sky, and any car's headlights (air.lamps), and
//           faded where they meet the ground, so no puff cuts a line across it
//   haze    what the puffs leave in the air: a grid over the map (256 cells a side, 1.6 m on Red
//           Mesa) that every puff adds to, drifting downwind and settling over half a minute. The
//           fog reads it, so the trail behind a pack goes hazy and the road ahead harder to see:
//           from the chase camera, which looks along the trail through it, more than from up high
//
// The same pool carries what the wheels throw up elsewhere: in the creek, spray that falls back
// and foam that lies on the water and spreads behind the car (a wake); in mud, flecks of it.
//
// The grid is worked on the CPU ten times a second and sent up as a small texture.

import * as THREE from 'three/webgpu'
import { lookPart } from '../core/flags'
import type { SurfaceId } from '../data/surfaces'
import type { VehiclePhysics } from '../physics/VehiclePhysics'
import { air } from '../render/air'
import { quality } from '../render/quality'
import { softEdge } from '../render/soft'
import type { Stage } from '../render/Stage'
import { wind } from './map/groundLook'
import { groundNoise } from './map/groundNoise'
import type { Terrain } from './map/Terrain'

/** On unless ?dust=0 or ?classic (core/flags). */
export const DUST = lookPart('dust')

const { Fn, attribute, uniform, texture, varying, positionGeometry, positionWorld, positionView, cameraPosition, output, uv, vec2, vec3, vec4, float, length, smoothstep, step, mix, exp, min, max, abs, cos, sin } = THREE.TSL

/** Particles in the pool, all kinds. */
const MAX = 1800
const STRIDE = 12
/** The haze grid's cells per side. */
const GRID = 256
/** Haze stored in the texture up to this (visibility lost per metre). */
const DMAX = 0.08
/** Seconds for the haze to settle to a third. */
const SETTLE = 28
/** The dust layer's depth over the ground (m): a view ray crosses about this much of it near what it hits. */
const LAYER = 4.5
/** The grid's step (s). */
const STEP = 0.1
/** How fast the air moves the dust (m/s), along the map's wind. */
const BREEZE = 1.3

/** How much each surface gives off. */
const KICK: Record<SurfaceId, number> = { asphalt: 0, dirt: 1, sand: 0.85, mud: 0, snow: 0.55, ice: 0 }

/** One kind of particle: how it moves, grows and fades. */
export interface PuffKind {
    /** Life (s): from, to. */
    life: [number, number]
    /** Size at birth and at the end (m). */
    size: [number, number]
    alpha: number
    /** Upward pull (m/s², negative: falls). */
    lift: number
    /** Velocity kept per second. */
    drag: number
    /** Lies flat on y (foam on water) instead of facing the camera. */
    flat?: boolean
    /** Its look: a soft puff (dust, mud), a mottled one (spray), or lace that lies on the water (foam). */
    shape: 'puff' | 'spray' | 'foam'
    /** Sunlight it takes: facing the camera, and more when the sun is behind it (a flat one takes what lands on it). */
    light: [number, number]
    /** Moves with the breeze. */
    drifts: boolean
    /** Lit like dust (sun, sky, lamps), or bright like water. */
    lit: boolean
    /** Adds to the haze. */
    haze: number
}

export const PUFF: Record<'dust' | 'spray' | 'foam' | 'mud', PuffKind> = {
    dust: { life: [2.6, 5.4], size: [1, 6.5], alpha: 0.62, lift: 0.35, drag: 0.3, shape: 'puff', drifts: true, lit: true, haze: 1, light: [0.45, 1.1] },
    spray: { life: [0.6, 1.1], size: [0.35, 1.3], alpha: 0.7, lift: -9.8, drag: 0.5, shape: 'spray', drifts: false, lit: true, haze: 0, light: [0.8, 0.6] },
    foam: { life: [3.5, 6.5], size: [0.8, 3.4], alpha: 0.85, lift: 0, drag: 0.15, flat: true, shape: 'foam', drifts: false, lit: true, haze: 0, light: [0, 0] },
    mud: { life: [0.5, 0.9], size: [0.12, 0.2], alpha: 0.95, lift: -9.8, drag: 0.7, shape: 'puff', drifts: false, lit: true, haze: 0, light: [0.6, 0.3] },
}

const SPRAY = new THREE.Color('#e3eff0')
const SHAPE = { puff: 0, spray: 1, foam: 2 }
const FOAM = new THREE.Color('#f1f5f2')

const rand = (a: number, b: number) => a + Math.random() * (b - a)
const color = new THREE.Color()
/** Fine dust scatters more light than the ground it comes off: it reads paler. */
const PALE = new THREE.Color('#f3e8d8')
const tmp = new THREE.Vector3()
const toward = new THREE.Vector3()
const sunDirection = new THREE.Vector3()

export class Dust {
    readonly mesh: THREE.Mesh
    /** The haze, for the fog: R = dust. */
    readonly texture: THREE.DataTexture
    private readonly geometry: THREE.InstancedBufferGeometry
    private readonly buffer: THREE.InstancedInterleavedBuffer
    private readonly data = new Float32Array(MAX * STRIDE)
    // The pool (structure of arrays)
    private live = 0
    private readonly pos = new Float32Array(MAX * 3)
    private readonly vel = new Float32Array(MAX * 3)
    private readonly albedo = new Float32Array(MAX * 3)
    private readonly age = new Float32Array(MAX)
    private readonly life = new Float32Array(MAX)
    private readonly seed = new Float32Array(MAX)
    private readonly spin = new Float32Array(MAX)
    private readonly kind: PuffKind[] = new Array(MAX)
    private readonly order = new Uint16Array(MAX)
    private readonly depth = new Float32Array(MAX)
    // The haze
    private field = new Float32Array(GRID * GRID)
    private scratch = new Float32Array(GRID * GRID)
    private readonly cell: number
    private clock = 0
    /** Per wheel and kind: particles owed (fractions carry over frames). */
    private readonly owed = new WeakMap<object, Map<PuffKind, number>>()
    private readonly camRight = uniform(new THREE.Vector3(1, 0, 0))
    private readonly camUp = uniform(new THREE.Vector3(0, 1, 0))
    /** The haze's colour as lit now, and the dust's own (running average of what was kicked up). */
    private readonly hazeColor = uniform(new THREE.Color('#c8a27a'))
    private readonly dustAlbedo = new THREE.Color('#d9b48a')

    constructor(
        private readonly stage: Stage,
        private readonly terrain: Terrain,
    ) {
        this.cell = terrain.size / GRID

        const plane = new THREE.PlaneGeometry(1, 1)
        this.geometry = new THREE.InstancedBufferGeometry()
        this.geometry.index = plane.index
        this.geometry.setAttribute('position', plane.getAttribute('position'))
        this.geometry.setAttribute('uv', plane.getAttribute('uv'))
        this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE)
        this.buffer.setUsage(THREE.DynamicDrawUsage)
        this.geometry.setAttribute('puffA', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0))
        this.geometry.setAttribute('puffB', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4))
        this.geometry.setAttribute('puffC', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8))
        this.geometry.instanceCount = 0

        const A = attribute<'vec4'>('puffA', 'vec4')
        const B = attribute<'vec4'>('puffB', 'vec4')
        const C = attribute<'vec4'>('puffC', 'vec4')
        const corner = positionGeometry.xy
        const turn = vec2(cos(C.y), sin(C.y))
        const rx = corner.x.mul(turn.x).sub(corner.y.mul(turn.y))
        const ry = corner.x.mul(turn.y).add(corner.y.mul(turn.x))
        // Facing the camera, or lying flat on the water
        const right = mix(this.camRight, vec3(1, 0, 0), C.z)
        const up = mix(this.camUp, vec3(0, 0, 1), C.z)
        const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
        material.positionNode = A.xyz.add(right.mul(rx.mul(A.w))).add(up.mul(ry.mul(A.w)))
        const noise = texture(groundNoise())
        const n = noise.sample(uv().mul(0.42).add(vec2(C.x, C.x.mul(1.7)))).r
        const fine = noise.sample(uv().mul(0.7).add(vec2(C.x.mul(2.3), C.x))).a
        const d = length(uv().sub(0.5)).mul(2)
        // Dust: a soft puff, its edge broken up
        const puff = smoothstep(1, 0.1, d.add(n.sub(0.5).mul(0.6)))
        // Spray: tighter, mottled with drops
        const spray = smoothstep(1, 0.25, d.add(n.sub(0.5).mul(0.9))).mul(smoothstep(0.3, 0.6, fine).mul(0.6).add(0.4))
        // Foam: lace, its edge drawn by the noise, nothing near the quad's own edge
        const foam = smoothstep(0.52, 0.66, n.mul(0.8).add(float(1).sub(d).mul(0.5)))
            .mul(smoothstep(0.25, 0.5, fine).mul(0.7).add(0.3))
            .mul(smoothstep(1, 0.8, d))
        const shape = mix(mix(puff, spray, step(0.5, C.w)), foam, step(1.5, C.w))
        // Lit from above: a puff is brighter on top than underneath
        const height = varying(ry.add(0.5))
        material.colorNode = B.rgb.mul(n.mul(0.3).add(0.85)).mul(mix(float(1), height.mul(0.5).add(0.72), float(1).sub(C.z)))
        // Faded where it meets the ground (spray only just: it hangs over the water; foam lies on it)
        material.opacityNode = shape.mul(B.a).mul(softEdge(mix(mix(float(1.1), float(0.25), min(C.w, 1)), float(0.01), C.z)))
        this.mesh = new THREE.Mesh(this.geometry, material)
        this.mesh.name = 'dust'
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = 10
        this.mesh.castShadow = false
        this.mesh.receiveShadow = false

        this.texture = new THREE.DataTexture(new Uint8Array(GRID * GRID * 4), GRID, GRID, THREE.RGBAFormat, THREE.UnsignedByteType)
        this.texture.magFilter = THREE.LinearFilter
        this.texture.minFilter = THREE.LinearFilter
        this.texture.needsUpdate = true

        air.scene.add(this.mesh)
        stage.scene.fogNode = air.scene.fogNode = this.fogNode()
        air.dustAt = (x, z) => this.sample(x, z)
    }

    /**
     * The scene's fog, with the haze in front of it: along the view ray near what it hits, and
     * halfway back toward the camera, through a layer LAYER deep over the ground.
     */
    private fogNode() {
        const field = texture(this.texture)
        const half = this.terrain.half
        const size = this.terrain.size
        const at = (xz: THREE.Node<'vec2'>) => field.sample(xz.add(half).div(size)).r
        const stage = this.stage
        return Fn(() => {
            const ray = positionWorld.sub(cameraPosition)
            const distance = length(ray)
            const steep = abs(ray.y).div(max(distance, 0.001))
            const path = min(min(distance, 90), float(LAYER).div(max(steep, 0.1)))
            const density = at(positionWorld.xz).add(at(mix(cameraPosition.xz, positionWorld.xz, 0.55))).mul(0.5 * DMAX)
            // Never a solid wall: the ground still shows through the thickest of it
            const veil = float(1).sub(exp(density.mul(path).negate())).mul(0.8)
            const range = smoothstep(stage.fogNear, stage.fogFar, positionView.z.negate())
            return vec4(mix(mix(output.rgb, this.hazeColor, veil), stage.fogColor, range), output.a)
        })()
    }

    /** Haze at (x, z): visibility lost per metre. */
    sample(x: number, z: number): number {
        const gx = (x + this.terrain.half) / this.cell - 0.5
        const gz = (z + this.terrain.half) / this.cell - 0.5
        const ix = Math.floor(gx)
        const iz = Math.floor(gz)
        if (ix < 0 || iz < 0 || ix >= GRID - 1 || iz >= GRID - 1) return 0
        const fx = gx - ix
        const fz = gz - iz
        const f = this.field
        const i = iz * GRID + ix
        return (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fz) + (f[i + GRID] * (1 - fx) + f[i + GRID + 1] * fx) * fz
    }

    private deposit(x: number, z: number, amount: number): void {
        const gx = (x + this.terrain.half) / this.cell - 0.5
        const gz = (z + this.terrain.half) / this.cell - 0.5
        const ix = Math.floor(gx)
        const iz = Math.floor(gz)
        if (ix < 0 || iz < 0 || ix >= GRID - 1 || iz >= GRID - 1) return
        const fx = gx - ix
        const fz = gz - iz
        const f = this.field
        const i = iz * GRID + ix
        // A car stuck in one place can't pile it up past what the air holds
        f[i] = Math.min(DMAX, f[i] + amount * (1 - fx) * (1 - fz))
        f[i + 1] = Math.min(DMAX, f[i + 1] + amount * fx * (1 - fz))
        f[i + GRID] = Math.min(DMAX, f[i + GRID] + amount * (1 - fx) * fz)
        f[i + GRID + 1] = Math.min(DMAX, f[i + GRID + 1] + amount * fx * fz)
    }

    /** One particle. `albedo` is its colour before light (dust) or as drawn (water). */
    spawn(kind: PuffKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, albedo: THREE.Color): void {
        const i = this.live < MAX ? this.live++ : Math.floor(Math.random() * MAX)
        this.pos.set([x, y, z], i * 3)
        this.vel.set([vx, vy, vz], i * 3)
        this.albedo.set([albedo.r, albedo.g, albedo.b], i * 3)
        this.age[i] = 0
        this.life[i] = rand(kind.life[0], kind.life[1])
        this.seed[i] = Math.random()
        this.spin[i] = Math.random() * Math.PI * 2
        this.kind[i] = kind
    }

    /** How many of `kind` a wheel throws this frame, at `rate` a second (the fraction carries over). */
    private due(wheel: object, kind: PuffKind, rate: number, dt: number): number {
        let owed = this.owed.get(wheel)
        if (!owed) this.owed.set(wheel, (owed = new Map()))
        const total = (owed.get(kind) ?? 0) + rate * quality.tier.dust * dt // fewer puffs on the lower tiers
        const count = Math.floor(total)
        owed.set(kind, total - count)
        return count
    }

    /** Wheels on loose ground throw it up: more with speed, much more with wheelspin or a slide. */
    kick(vehicle: VehiclePhysics, dt: number): void {
        if (dt <= 0) return
        const speed = vehicle.speed
        const vx = vehicle.velocity.x / dt
        const vz = vehicle.velocity.z / dt
        const level = this.terrain.waterLevel
        const fast = Math.max(0, Math.min(1, (speed - 1.2) / 9))
        for (const wheel of vehicle.wheels) {
            if (!wheel.inContact) continue
            const p = wheel.contactPoint
            const side = Math.sign(wheel.basePosition.z) || 1
            const sx = vehicle.sideward.x * side
            const sz = vehicle.sideward.z * side
            if (level !== null && p.y < level + 0.12 && this.terrain.inWater(p.x, p.z)) {
                // Wading: the tyres push the water ahead and out, in sheets that fall back, and leave
                // foam on it
                for (let k = this.due(wheel, PUFF.spray, fast * 34 + wheel.slip * 12, dt); k > 0; k--) {
                    const out = rand(0.6, 3.2) * (0.4 + fast)
                    const up = rand(2, 5) * (0.5 + fast)
                    this.spawn(PUFF.spray, p.x, level + 0.1, p.z, vx * 0.35 + sx * out + rand(-0.6, 0.6), up, vz * 0.35 + sz * out + rand(-0.6, 0.6), SPRAY)
                }
                for (let k = this.due(wheel, PUFF.foam, 1.5 + fast * 8, dt); k > 0; k--) {
                    const out = rand(0.15, 0.9)
                    this.spawn(PUFF.foam, p.x + rand(-0.3, 0.3), level + 0.015, p.z + rand(-0.3, 0.3), vx * 0.05 + sx * out, 0, vz * 0.05 + sz * out, FOAM)
                }
                continue
            }
            if (wheel.surface === 'mud') {
                // Mud: flecks of it, flung back off the tread
                const count = this.due(wheel, PUFF.mud, Math.max(0, Math.min(1, (speed - 2) / 12)) * 9 + wheel.slip * 14, dt)
                if (count) this.terrain.colorAt(p.x, p.z, color).multiplyScalar(0.75)
                for (let k = count; k > 0; k--) {
                    const back = rand(1, 4)
                    this.spawn(PUFF.mud, p.x, p.y + 0.15, p.z, -vehicle.forward.x * back + sx * rand(-0.5, 1.2), rand(1.5, 3.6), -vehicle.forward.z * back + sz * rand(-0.5, 1.2), color)
                }
                continue
            }
            const kick = KICK[wheel.surface]
            if (!kick) continue
            const rate = kick * (Math.max(0, Math.min(1, (speed - 2.5) / 16)) * 13 + (wheel.slip + vehicle.slide) * Math.min(speed, 14) * 1.1)
            let owed = this.due(wheel, PUFF.dust, rate, dt)
            if (owed >= 1) {
                // Fine dust is a little paler than the ground it comes off
                this.terrain.colorAt(p.x, p.z, color).lerp(this.dustAlbedo, 0.25).lerp(PALE, 0.35)
                this.dustAlbedo.lerp(color, 0.02)
            }
            for (; owed > 0; owed--) {
                this.spawn(PUFF.dust, p.x + rand(-0.3, 0.3), p.y + 0.25, p.z + rand(-0.3, 0.3), -vx * 0.12 + rand(-0.9, 0.9), rand(0.4, 1.3), -vz * 0.12 + rand(-0.9, 0.9), color)
                // Fewer puffs on the lower tiers, each leaving more: the haze (how hard the road is to
                // see) is the same on every tier
                this.deposit(p.x, p.z, (0.009 * kick) / Math.max(0.25, quality.tier.dust))
            }
        }
    }

    clear(): void {
        this.live = 0
        this.geometry.instanceCount = 0
        this.field.fill(0)
        this.clock = STEP
    }

    /** Turn the puffs to face a camera (split screen: each view before it draws; sorted for the first). */
    face(camera: THREE.Camera): void {
        const m = camera.matrixWorld.elements
        this.camRight.value.set(m[0], m[1], m[2])
        this.camUp.value.set(m[4], m[5], m[6])
    }

    /** Once a frame, after the camera has moved: move, light, sort and draw the particles; step the haze. */
    update(dt: number, camera: THREE.Camera): void {
        const bx = -wind.value.x * BREEZE
        const bz = -wind.value.y * BREEZE
        let i = 0
        while (i < this.live) {
            this.age[i] += dt
            if (this.age[i] >= this.life[i]) {
                this.move(--this.live, i)
                continue
            }
            const kind = this.kind[i]
            const keep = Math.pow(kind.drag, dt)
            const v = i * 3
            this.vel[v] *= keep
            this.vel[v + 1] = this.vel[v + 1] * keep + kind.lift * dt
            this.vel[v + 2] *= keep
            this.pos[v] += (this.vel[v] + (kind.drifts ? bx : 0)) * dt
            this.pos[v + 1] += this.vel[v + 1] * dt
            this.pos[v + 2] += (this.vel[v + 2] + (kind.drifts ? bz : 0)) * dt
            i++
        }

        // Sort back to front along the view
        const m = camera.matrixWorld.elements
        this.camRight.value.set(m[0], m[1], m[2])
        this.camUp.value.set(m[4], m[5], m[6])
        const fx = -m[8]
        const fy = -m[9]
        const fz = -m[10]
        const cx = m[12]
        const cy = m[13]
        const cz = m[14]
        for (let k = 0; k < this.live; k++) {
            this.order[k] = k
            this.depth[k] = (this.pos[k * 3] - cx) * fx + (this.pos[k * 3 + 1] - cy) * fy + (this.pos[k * 3 + 2] - cz) * fz
        }
        const order = this.order.subarray(0, this.live)
        order.sort((a, b) => this.depth[b] - this.depth[a])

        // Light: the sun (more from behind the dust), the sky, the cars' lamps
        const stage = this.stage
        const sun = stage.sun
        sunDirection.copy(sun.position).sub(sun.target.position).normalize()
        const sunR = (sun.color.r * sun.intensity) / Math.PI
        const sunG = (sun.color.g * sun.intensity) / Math.PI
        const sunB = (sun.color.b * sun.intensity) / Math.PI
        const hemi = stage.hemisphere
        const skyR = ((hemi.color.r * 0.7 + hemi.groundColor.r * 0.3) * hemi.intensity) / Math.PI
        const skyG = ((hemi.color.g * 0.7 + hemi.groundColor.g * 0.3) * hemi.intensity) / Math.PI
        const skyB = ((hemi.color.b * 0.7 + hemi.groundColor.b * 0.3) * hemi.intensity) / Math.PI
        const lamps = [...air.lamps].filter((lamp) => lamp.strength > 0.02)

        const data = this.data
        for (let k = 0; k < this.live; k++) {
            const j = order[k]
            const kind = this.kind[j]
            const t = this.age[j] / this.life[j]
            const o = k * STRIDE
            const v = j * 3
            data[o] = this.pos[v]
            data[o + 1] = this.pos[v + 1]
            data[o + 2] = this.pos[v + 2]
            data[o + 3] = kind.size[0] + (kind.size[1] - kind.size[0]) * (1 - (1 - t) * (1 - t))
            let r = this.albedo[v]
            let g = this.albedo[v + 1]
            let b = this.albedo[v + 2]
            if (kind.lit) {
                toward.set(this.pos[v] - cx, this.pos[v + 1] - cy, this.pos[v + 2] - cz).normalize()
                const behind = Math.max(0, toward.dot(sunDirection))
                const s = (kind.flat ? Math.max(0, sunDirection.y) : kind.light[0]) + kind.light[1] * behind ** 4
                let lr = sunR * s + skyR
                let lg = sunG * s + skyG
                let lb = sunB * s + skyB
                for (const lamp of lamps) {
                    tmp.set(this.pos[v], this.pos[v + 1], this.pos[v + 2]).sub(lamp.position)
                    const d = tmp.length()
                    if (d > 30 || d < 0.01) continue
                    const cone = THREE.MathUtils.smoothstep(tmp.dot(lamp.direction) / d, 0.8, 0.95)
                    if (!cone) continue
                    const fall = (1 - (d / 48) ** 4) ** 2 / Math.max(d ** 1.5, 1)
                    const e = (55 * lamp.strength * cone * fall) / Math.PI
                    lr += e * 0.95
                    lg += e * 0.95
                    lb += e
                }
                r *= lr
                g *= lg
                b *= lb
            }
            data[o + 4] = r
            data[o + 5] = g
            data[o + 6] = b
            data[o + 7] = kind.alpha * Math.min(1, t * 12) * (1 - t) ** 1.2
            data[o + 8] = this.seed[j]
            data[o + 9] = this.spin[j] + this.age[j] * (this.seed[j] - 0.5) * 0.6
            data[o + 10] = kind.flat ? 1 : 0
            data[o + 11] = SHAPE[kind.shape]
        }
        this.geometry.instanceCount = this.live
        this.buffer.clearUpdateRanges()
        this.buffer.addUpdateRange(0, Math.max(1, this.live) * STRIDE)
        this.buffer.needsUpdate = true

        // The haze's own colour, lit as the dust is from the side
        this.hazeColor.value.setRGB(this.dustAlbedo.r * (sunR * 0.6 + skyR), this.dustAlbedo.g * (sunG * 0.6 + skyG), this.dustAlbedo.b * (sunB * 0.6 + skyB))

        this.clock += dt
        if (this.clock >= STEP) {
            this.clock %= STEP
            this.stepHaze(bx, bz)
        }
    }

    /** Move particle `from` into slot `to` (the last live one fills a dead one's place). */
    private move(from: number, to: number): void {
        if (from === to) return
        this.pos.copyWithin(to * 3, from * 3, from * 3 + 3)
        this.vel.copyWithin(to * 3, from * 3, from * 3 + 3)
        this.albedo.copyWithin(to * 3, from * 3, from * 3 + 3)
        this.age[to] = this.age[from]
        this.life[to] = this.life[from]
        this.seed[to] = this.seed[from]
        this.spin[to] = this.spin[from]
        this.kind[to] = this.kind[from]
    }

    /** Settle, drift downwind and spread a little; then send the grid up. */
    private stepHaze(bx: number, bz: number): void {
        const f = this.field
        const out = this.scratch
        const keep = Math.exp(-STEP / SETTLE)
        // Where each cell's dust came from, in cells
        const sx = (bx * STEP) / this.cell
        const sz = (bz * STEP) / this.cell
        const spread = 0.1
        for (let z = 1; z < GRID - 1; z++) {
            for (let x = 1; x < GRID - 1; x++) {
                const gx = x - sx
                const gz = z - sz
                const ix = Math.floor(gx)
                const iz = Math.floor(gz)
                const ax = gx - ix
                const az = gz - iz
                const i = iz * GRID + ix
                const here = (f[i] * (1 - ax) + f[i + 1] * ax) * (1 - az) + (f[i + GRID] * (1 - ax) + f[i + GRID + 1] * ax) * az
                const c = z * GRID + x
                const around = f[c - 1] + f[c + 1] + f[c - GRID] + f[c + GRID]
                out[c] = (here * (1 - 4 * spread) + around * spread) * keep
            }
        }
        this.scratch = f
        this.field = out
        const bytes = this.texture.image.data as Uint8Array
        for (let c = 0; c < GRID * GRID; c++) bytes[c * 4] = Math.min(255, (out[c] / DMAX) * 255)
        this.texture.needsUpdate = true
    }

    dispose(): void {
        this.stage.scene.fogNode = air.scene.fogNode = null
        air.dustAt = () => 0
        this.mesh.removeFromParent()
        this.geometry.dispose()
        ;(this.mesh.material as THREE.Material).dispose()
        this.texture.dispose()
    }
}
