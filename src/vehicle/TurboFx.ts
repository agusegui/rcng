// The turbo, seen. While a charge burns, a flame streams back from every tail tip. It grows
// with the boost level, so a laggy single builds its flame as it spools, and it dies with the
// bleed, so an anti-lag's lingers and pops. Lighting a charge bangs a small fireball out of
// each tip, before any spool. Each turbo burns its own way (FLAMES). Behind the player's
// car, vortex trails peel off the body's rear corners while it's boosted (TurboWake).
//
// Drawn in the combat fireball's style (combat/Fx.ts): opaque, edges cut by 3D noise, hues
// kept near 1 so the Neutral tone mapping doesn't turn them pink. Each car has its own dice,
// so a flame never draws from the game's random stream.

import * as THREE from 'three/webgpu'
import type { TurboId } from '../data/parts'
import type { VehiclePhysics } from '../physics/VehiclePhysics'

// TSL from the same three/webgpu instance (a separate 'three/tsl' entry can pull in a second copy)
const { Fn, attribute, cameraPosition, mix, mx_noise_float, normalView, positionGeometry, positionViewDirection, smoothstep, uniform, vec3, vec4 } = THREE.TSL

interface FlameLook {
    /** The white-hot centre, the flame's body, and its licking edge. */
    core: string
    body: string
    edge: string
    /** Length (m) at full boost, and its widest radius (m). */
    length: number
    radius: number
    /** How much the length jitters (0..1). */
    flicker: number
    /** Bangs a second while the boost bleeds off (anti-lag); 0 = only when a charge lights. */
    pops: number
}

/** How each turbo burns. */
const FLAMES: Record<TurboId, FlameLook> = {
    // Belt-driven: a short, fat, hot-rod orange that's there the instant it's asked for
    blower: { core: '#fff3c4', body: '#ffb02e', edge: '#ff4d12', length: 1.6, radius: 0.22, flicker: 0.28, pops: 0 },
    // Twins: a tighter, blue-cored jet
    twin: { core: '#f3fbff', body: '#62b6ff', edge: '#ff7a2a', length: 1.9, radius: 0.18, flicker: 0.16, pops: 0 },
    // The big single: a long cannon flame, built up slowly as it spools
    single: { core: '#ffffff', body: '#7fc4ff', edge: '#ff5a1e', length: 2.6, radius: 0.26, flicker: 0.12, pops: 0 },
    // Anti-lag: violet, ragged, and still banging after the charge is spent
    antilag: { core: '#f6efff', body: '#9a84ff', edge: '#ff6a1a', length: 2.1, radius: 0.21, flicker: 0.3, pops: 7 },
}
const STOCK_FLAME = FLAMES.blower

/** How long a pop burns (s), and how far back it starts from the tip (m). */
const POP_LIFE = 0.26
/** The flame starts this far behind the pipe's end, clear of the turbo's tip sleeves. */
const MOUTH = 0.04

/** Small dice of its own (mulberry32). */
function dice(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
let flames = 0

let flameShape: THREE.BufferGeometry | null = null
/**
 * Unit flame: it leaves the pipe at a third of its width, swells, then tapers to a point. Its
 * mouth is at the origin and it points back along −x, one unit long and one unit at its widest.
 */
function flameGeometry(): THREE.BufferGeometry {
    if (flameShape) return flameShape
    const points: THREE.Vector2[] = []
    const steps = 16
    for (let i = 0; i <= steps; i++) {
        const s = i / steps
        const swell = 0.35 + 0.65 * Math.sin((Math.min(s / 0.4, 1) * Math.PI) / 2)
        points.push(new THREE.Vector2(Math.max(swell * Math.sqrt(1 - s * s), 1e-3), s))
    }
    // The lathe's axis is +y; turned so it runs back along −x
    flameShape = new THREE.LatheGeometry(points, 14).rotateZ(Math.PI / 2)
    return flameShape
}
let popShape: THREE.BufferGeometry | null = null
const popGeometry = () => (popShape ??= new THREE.IcosahedronGeometry(1, 2))

interface Colors {
    core: { value: THREE.Color }
    body: { value: THREE.Color }
    edge: { value: THREE.Color }
}

interface Tip {
    /** The flame's mouth, chassis space. */
    mouth: THREE.Vector3
    flame: THREE.Mesh
    colors: Colors
    clock: { value: number }
    heat: { value: number }
    pop: THREE.Mesh
    popColors: Colors
    popSeed: { value: THREE.Vector3 }
    popProgress: { value: number }
    popAge: number
    popSize: number
    /** Phase of this tip's flicker. */
    phase: number
}

/** The flame on one tip: noise scrolls back along it, and the tip end tears off ragged. */
function flameMaterial(seed: THREE.Vector3) {
    const colors = { core: uniform(new THREE.Color()), body: uniform(new THREE.Color()), edge: uniform(new THREE.Color()) }
    const clock = uniform(0)
    const heat = uniform(1)
    const offset = uniform(seed)
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })
    material.outputNode = Fn(() => {
        const along = positionGeometry.x.negate() // 0 at the mouth, 1 at the flame's end
        const noise = mx_noise_float(vec3(along.mul(3).sub(clock.mul(9)), positionGeometry.y.mul(2.2), positionGeometry.z.mul(2.2)).add(offset))
            .mul(0.5)
            .add(0.5)
            .toVar()
        noise.lessThan(along.pow(1.5).mul(1.1).sub(0.1)).discard()
        // Hottest at the mouth and down the middle of what faces the camera
        const facing = normalView.dot(positionViewDirection).abs()
        const t = along.oneMinus().mul(0.85).add(facing.mul(0.3)).add(noise.sub(0.5).mul(0.4)).mul(heat)
        const color = mix(colors.edge, colors.body, smoothstep(0.25, 0.45, t)).toVar()
        color.assign(mix(color, colors.core, smoothstep(0.62, 0.8, t)))
        return vec4(color, 1)
    })()
    return { material, colors: colors as Colors, clock: clock as { value: number }, heat: heat as { value: number } }
}

/** A pop: the fireball's burn, small and quick (combat/Fx.ts). */
function popMaterial() {
    const colors = { core: uniform(new THREE.Color()), body: uniform(new THREE.Color()), edge: uniform(new THREE.Color()) }
    const seed = uniform(new THREE.Vector3())
    const progress = uniform(1)
    const material = new THREE.MeshBasicNodeMaterial()
    material.outputNode = Fn(() => {
        const noise = mx_noise_float(positionGeometry.mul(2.4).add(seed)).mul(0.5).add(0.5).toVar()
        noise.subAssign(progress)
        noise.lessThan(0).discard()
        const color = mix(colors.edge, colors.body, noise.mul(4).clamp(0, 1)).toVar()
        color.assign(mix(color, colors.core, noise.sub(0.3).mul(4).clamp(0, 1)))
        return vec4(color, 1)
    })()
    return { material, colors: colors as Colors, seed: seed as { value: THREE.Vector3 }, progress: progress as { value: number } }
}

/** A car's turbo flames: one on each tail tip (VehicleSpec.exhaust), in chassis space. */
export class TurboFlame {
    readonly group = new THREE.Group()
    private readonly tips: Tip[] = []
    private look: FlameLook = STOCK_FLAME
    private turbo = ''
    private clock = 0
    /** The kick of a charge lighting: the flame overshoots and whitens, then settles. */
    private punch = 0
    private wasBurning = false
    private popWait = 0
    private readonly random = dice(0x7f4a7c15 + ++flames * 0x9e3779b9)

    constructor(private readonly vehicle: VehiclePhysics) {
        this.group.name = 'turbo-flames'
        const exhaust = vehicle.spec.exhaust
        for (const point of exhaust?.tips ?? []) {
            const mouth = new THREE.Vector3(point[0] - MOUTH, point[1], point[2])
            const burn = flameMaterial(new THREE.Vector3(this.random() * 50, this.random() * 50, this.random() * 50))
            const flame = new THREE.Mesh(flameGeometry(), burn.material)
            flame.position.copy(mouth)
            flame.visible = false
            const bang = popMaterial()
            const pop = new THREE.Mesh(popGeometry(), bang.material)
            pop.visible = false
            this.group.add(flame, pop)
            this.tips.push({
                mouth,
                flame,
                colors: burn.colors,
                clock: burn.clock,
                heat: burn.heat,
                pop,
                popColors: bang.colors,
                popSeed: bang.seed,
                popProgress: bang.progress,
                popAge: POP_LIFE,
                popSize: 0,
                phase: this.random() * 10,
            })
        }
    }

    private setLook(id: string): void {
        this.turbo = id
        this.look = FLAMES[id] ?? STOCK_FLAME
        for (const tip of this.tips) {
            for (const colors of [tip.colors, tip.popColors]) {
                colors.core.value.set(this.look.core)
                colors.body.value.set(this.look.body)
                colors.edge.value.set(this.look.edge)
            }
        }
    }

    /** Bang a pop out of one tip (`size`: its radius, m). */
    private pop(tip: Tip, size: number): void {
        tip.popAge = 0
        tip.popSize = size
        tip.popSeed.value.set(this.random() * 40, this.random() * 40, this.random() * 40)
        tip.pop.rotation.set(this.random() * 6, this.random() * 6, 0)
        tip.pop.visible = true
    }

    /** `dt`: real seconds. */
    update(dt: number): void {
        if (!this.tips.length) return
        const vehicle = this.vehicle
        if (vehicle.parts.turbo.id !== this.turbo) this.setLook(vehicle.parts.turbo.id)
        const look = this.look
        this.clock += dt

        // A charge lighting: a bang from every tip and a kick in the flame, before any spool
        const burning = vehicle.burn > 0
        if (burning && !this.wasBurning) {
            this.punch = 1
            for (const tip of this.tips) this.pop(tip, look.radius * 2.6)
        }
        this.wasBurning = burning
        this.punch *= Math.exp(-dt * 7)

        // Anti-lag: it keeps banging while the boost bleeds off
        const level = vehicle.boostLevel
        if (look.pops > 0 && level > 0.08 && !burning) {
            this.popWait -= dt
            if (this.popWait <= 0) {
                this.popWait = (0.4 + this.random() * 1.2) / look.pops
                this.pop(this.tips[Math.floor(this.random() * this.tips.length)], look.radius * (1.4 + this.random()))
            }
        } else this.popWait = 0

        const shown = Math.max(level, this.punch * 0.7)
        for (const tip of this.tips) {
            tip.clock.value = this.clock
            if (shown > 0.02) {
                const t = this.clock * 1.0 + tip.phase
                const jitter = 1 + look.flicker * (Math.sin(t * 37) * 0.6 + Math.sin(t * 61 + 1.7) * 0.4)
                const length = look.length * Math.pow(shown, 0.7) * jitter * (1 + this.punch * 0.6)
                const radius = look.radius * (0.55 + 0.45 * shown) * (1 + this.punch * 0.3)
                tip.flame.scale.set(length, radius, radius)
                tip.heat.value = 1 + this.punch * 0.25
                tip.flame.visible = true
            } else tip.flame.visible = false

            if (tip.popAge < POP_LIFE) {
                tip.popAge += dt
                const k = Math.min(1, tip.popAge / POP_LIFE)
                const swell = 1 - (1 - Math.min(1, tip.popAge / 0.06)) ** 3
                tip.pop.scale.setScalar(tip.popSize * (0.35 + 0.65 * swell))
                tip.pop.position.copy(tip.mouth).x -= tip.popSize * 0.6 + tip.popAge * 2.5
                tip.popProgress.value = 0.12 + 0.85 * k ** 1.3
                if (k >= 1) tip.pop.visible = false
            }
        }
    }

    dispose(): void {
        for (const tip of this.tips) {
            ;(tip.flame.material as THREE.Material).dispose()
            ;(tip.pop.material as THREE.Material).dispose()
        }
        this.group.removeFromParent()
    }
}

/**
 * The wake (TurboWake): how long a trail hangs in the air (s), how often it lays a point
 * (s), its half width where it leaves the car and where it ends (m), and its strongest
 * opacity.
 */
const WAKE = { life: 0.55, step: 1 / 60, points: 40, width: [0.02, 0.2], opacity: 0.42, color: '#f3f1ec' }

interface WakePoint {
    /** Where it was laid (world), and its drift (m/s): outwards from the car, a little up. */
    at: THREE.Vector3
    drift: THREE.Vector3
    time: number
    /** The boost it was laid with, times its trail's weight. */
    strength: number
}

interface Trail {
    /** Where it leaves the body (chassis space). */
    from: THREE.Vector3
    /** 1 off the roof, fainter off the bumper. */
    weight: number
    /** How its vortex turns (rad/s, signed: mirrored left and right), and where its turn starts. */
    spin: number
    phase: number
    points: WakePoint[]
    /** When it last laid a point (the newest one rides on the body in between). */
    laid: number
}

const emitted = new THREE.Vector3()
const lateralAxis = new THREE.Vector3()
const upAxis = new THREE.Vector3()
const tangent = new THREE.Vector3()
const relative = new THREE.Matrix4()
const meshBox = new THREE.Box3()

/**
 * The air a boosted car tears through, made visible: a vortex trail peels off each rear
 * corner of the body (the roof's and the bumper's) and hangs in the air where the car left
 * it, so it follows the line the car drove. Each trail widens, turns and drifts apart as it
 * ages, and fades out after half a second. A point is laid with the boost of its moment, so
 * when a charge ends the trail lets go of the car and fades behind it.
 *
 * One ribbon mesh for all trails, in world space. The CPU lays the points; the vertex
 * shader turns each ribbon to face the camera; the fragment shader softens its edges and
 * breaks it up with noise.
 */
export class TurboWake {
    readonly mesh: THREE.Mesh
    private readonly trails: Trail[] = []
    private readonly geometry = new THREE.BufferGeometry()
    private readonly centres: Float32Array
    private readonly flows: Float32Array
    private readonly wakes: Float32Array
    private readonly random = dice(0x2545f491)
    private clock = 0
    private level = 0
    /** Scratch: each point's drifted centre. */
    private readonly placed = Array.from({ length: WAKE.points }, () => new THREE.Vector3())

    constructor(private readonly vehicle: VehiclePhysics) {
        const count = 4 * WAKE.points * 2
        this.centres = new Float32Array(count * 3)
        this.flows = new Float32Array(count * 3)
        this.wakes = new Float32Array(count * 4)
        this.geometry.setAttribute('position', new THREE.BufferAttribute(this.centres, 3).setUsage(THREE.DynamicDrawUsage))
        this.geometry.setAttribute('flow', new THREE.BufferAttribute(this.flows, 3).setUsage(THREE.DynamicDrawUsage))
        this.geometry.setAttribute('wake', new THREE.BufferAttribute(this.wakes, 4).setUsage(THREE.DynamicDrawUsage))
        const indices: number[] = []
        for (let trail = 0; trail < 4; trail++) {
            for (let k = 0; k < WAKE.points - 1; k++) {
                const a = (trail * WAKE.points + k) * 2
                indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
            }
        }
        this.geometry.setIndex(indices)

        const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
        const flow = attribute('flow', 'vec3')
        const wake = attribute('wake', 'vec4') // side (−1, 1), age (0..1), strength, trail
        const age = wake.y
        const across = flow.cross(cameraPosition.sub(positionGeometry).normalize()).normalize()
        material.positionNode = positionGeometry.add(across.mul(wake.x.mul(mix(WAKE.width[0], WAKE.width[1], age.pow(0.6)))))
        material.colorNode = uniform(new THREE.Color(WAKE.color))
        const wisps = mx_noise_float(vec3(age.mul(6), wake.w.mul(13.7), 0)).mul(0.5).add(0.5) // breaks up along it, never across
        material.opacityNode = wake.z
            .mul(age.oneMinus().pow(2.2))
            .mul(smoothstep(0, 0.08, age))
            .mul(wake.x.mul(wake.x).oneMinus())
            .mul(smoothstep(0.15, 0.7, wisps))
            .mul(WAKE.opacity)
        this.mesh = new THREE.Mesh(this.geometry, material)
        this.mesh.name = 'turbo-wake'
        this.mesh.frustumCulled = false
        this.mesh.visible = false
        this.mesh.renderOrder = 2
    }

    /** Find the body's rear corners (call when the body changes; it must sit in the car's root). */
    fit(body: THREE.Object3D): void {
        const root = body.parent
        if (!root) return
        body.updateWorldMatrix(true, true)
        const inverse = root.matrixWorld.clone().invert()
        const box = new THREE.Box3()
        body.traverse((child) => {
            const mesh = child as THREE.Mesh
            if (!mesh.isMesh) return
            mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox()
            box.union(meshBox.copy(mesh.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, mesh.matrixWorld)))
        })
        if (box.isEmpty()) return
        const { min, max } = box
        const height = max.y - min.y
        const corner = (x: number, y: number, z: number, weight: number, spin: number): Trail => ({
            from: new THREE.Vector3(x, y, z),
            weight,
            spin: spin * (7 + this.random() * 6),
            phase: this.random() * Math.PI * 2,
            points: [],
            laid: -Infinity,
        })
        this.trails.length = 0
        this.trails.push(
            corner(min.x + 0.3, max.y - 0.08, max.z - 0.15, 1, 1),
            corner(min.x + 0.3, max.y - 0.08, min.z + 0.15, 1, -1),
            corner(min.x + 0.08, min.y + height * 0.3, max.z - 0.05, 0.7, -1),
            corner(min.x + 0.08, min.y + height * 0.3, min.z + 0.05, 0.7, 1),
        )
    }

    /** `dt`: real seconds; `travel`: the car's velocity (m/s). */
    update(dt: number, travel: THREE.Vector3): void {
        this.clock += dt
        const vehicle = this.vehicle
        const speed = Math.hypot(travel.x, travel.z)
        const target = Math.min(1, vehicle.boostLevel * 1.4) * THREE.MathUtils.smoothstep(speed, 6, 16)
        this.level += (target - this.level) * (1 - Math.exp(-dt * (target > this.level ? 12 : 5)))
        const laying = this.level > 0.005

        let shown = false
        this.trails.forEach((trail, index) => {
            const points = trail.points
            emitted.copy(trail.from).applyQuaternion(vehicle.quaternion).add(vehicle.position)
            // A respawn or a teleport: the old trail doesn't stretch across the map
            if (points.length && points[0].at.distanceToSquared(emitted) > 25) points.length = 0
            while (points.length && this.clock - points[points.length - 1].time > WAKE.life) points.pop()
            if (laying || points.some((point) => point.strength > 0)) {
                const strength = laying ? this.level * trail.weight : 0
                if (!points.length || this.clock - trail.laid >= WAKE.step) {
                    trail.laid = this.clock
                    // Outwards from the car's centre line, a little up, a little at random
                    lateralAxis.set(0, 0, Math.sign(trail.from.z) || 1).applyQuaternion(vehicle.quaternion)
                    const drift = new THREE.Vector3()
                        .addScaledVector(lateralAxis, 0.5 + this.random() * 0.4)
                        .add(upAxis.set((this.random() - 0.5) * 0.3, 0.2 + this.random() * 0.2, (this.random() - 0.5) * 0.3))
                    points.unshift({ at: emitted.clone(), drift, time: this.clock, strength })
                    if (points.length > WAKE.points) points.length = WAKE.points
                } else {
                    // Between laid points the newest stays on the body
                    points[0].at.copy(emitted)
                    points[0].time = this.clock
                    points[0].strength = strength
                }
            } else points.length = 0
            if (points.length > 1) shown = true
            this.write(trail, index)
        })
        this.mesh.visible = shown
        if (!shown) return
        for (const name of ['position', 'flow', 'wake']) this.geometry.getAttribute(name).needsUpdate = true
    }

    /** One trail's ribbon: each point's centre (drifted and turning), its flow, side and age. */
    private write(trail: Trail, index: number): void {
        const points = trail.points
        const centres = this.centres
        const base = index * WAKE.points
        const placed = this.placed
        for (let k = 0; k < points.length; k++) placed[k].copy(points[k].at).addScaledVector(points[k].drift, this.clock - points[k].time)
        for (let k = 0; k < WAKE.points; k++) {
            const last = Math.min(k, points.length - 1)
            const vertex = (base + k) * 2
            if (last < 0) {
                this.wakes.fill(0, vertex * 4, vertex * 4 + 8)
                continue
            }
            const point = points[last]
            const seconds = this.clock - point.time
            const age = Math.min(1, seconds / WAKE.life)
            // Flow: from the older neighbour toward the newer one
            const newer = placed[Math.max(0, last - 1)]
            const older = placed[Math.min(points.length - 1, last + 1)]
            tangent.subVectors(newer, older)
            if (tangent.lengthSq() < 1e-8) tangent.copy(this.vehicle.forward)
            tangent.normalize()
            // The vortex turns: the centre circles the flow line, wider as it ages
            lateralAxis.crossVectors(tangent, UP_AXIS)
            if (lateralAxis.lengthSq() < 1e-8) lateralAxis.set(0, 0, 1)
            lateralAxis.normalize()
            upAxis.crossVectors(lateralAxis, tangent)
            const angle = trail.phase + trail.spin * seconds
            const radius = (0.02 + 0.09 * age) * (k === last ? 1 : 0)
            emitted
                .copy(placed[last])
                .addScaledVector(lateralAxis, Math.cos(angle) * radius)
                .addScaledVector(upAxis, Math.sin(angle) * radius)
            const strength = k === last ? point.strength : 0
            for (let side = 0; side < 2; side++) {
                const v = vertex + side
                emitted.toArray(centres, v * 3)
                tangent.toArray(this.flows, v * 3)
                this.wakes.set([side ? 1 : -1, age, strength, index], v * 4)
            }
        }
    }

    dispose(): void {
        this.geometry.dispose()
        ;(this.mesh.material as THREE.Material).dispose()
        this.mesh.removeFromParent()
    }
}

const UP_AXIS = new THREE.Vector3(0, 1, 0)
