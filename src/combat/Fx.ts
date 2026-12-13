// What a fight looks like: tracers, smoke, sparks and debris, and fireballs. Everything is
// pooled (instanced meshes and a few reused fireballs), so a long brawl allocates nothing.
//
// The fireball is folio-2025's (Bruno Simon, MIT, see THIRD_PARTY_NOTICES.md): a low sphere
// that swells over 0.6 s, turns and burns away through a noise threshold over 2 s, glowing
// red → orange where the noise is strong and going to dark goo at the edge of the burn.
// Folio samples a perlin texture three ways; this uses three's 3D noise (mx_noise_float).

import * as THREE from 'three/webgpu'
import type { SurfaceId } from '../data/surfaces'

// TSL from the same three/webgpu instance (a separate 'three/tsl' entry can pull in a second copy)
const { Fn, mix, mx_noise_float, positionGeometry, positionWorld, step, uniform, vec3, vec4 } = THREE.TSL

const UP = new THREE.Vector3(0, 1, 0)
const X = new THREE.Vector3(1, 0, 0)
const matrix = new THREE.Matrix4()
const quaternion = new THREE.Quaternion()
const scale = new THREE.Vector3()
const direction = new THREE.Vector3()
/** What a sliding tyre throws up: rubber smoke off tarmac, the ground's own dust elsewhere. */
const DUST: Record<SurfaceId, string | null> = { asphalt: '#e2dfda', dirt: '#c9a983', sand: '#efdfb8', mud: '#7a5d48', snow: '#f7f9fb', ice: null }

interface Particle {
    position: THREE.Vector3
    velocity: THREE.Vector3
    color: THREE.Color
    size: number
    /** Size multiplier reached at the end of its life (smoke grows, sparks shrink). */
    grow: number
    gravity: number
    /** Velocity kept per second (0..1). */
    drag: number
    life: number
    age: number
    spin: THREE.Euler
}

/** A pool of instanced particles: smoke puffs or bright chips. */
class Particles {
    readonly mesh: THREE.InstancedMesh
    private readonly items: Particle[] = []
    private live = 0

    constructor(geometry: THREE.BufferGeometry, material: THREE.Material, private readonly max: number) {
        this.mesh = new THREE.InstancedMesh(geometry, material, max)
        this.mesh.count = 0
        this.mesh.frustumCulled = false
        this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3)
        for (let i = 0; i < max; i++) {
            this.items.push({
                position: new THREE.Vector3(),
                velocity: new THREE.Vector3(),
                color: new THREE.Color(),
                size: 1,
                grow: 1,
                gravity: 0,
                drag: 1,
                life: 1,
                age: 0,
                spin: new THREE.Euler(),
            })
        }
    }

    spawn(position: THREE.Vector3, velocity: THREE.Vector3, color: THREE.ColorRepresentation, size: number, life: number, grow = 1, gravity = 0, drag = 1): void {
        // Full: recycle the oldest-looking slot (the first one) rather than drop the new one
        const item = this.live < this.max ? this.items[this.live++] : this.items[Math.floor(Math.random() * this.max)]
        item.position.copy(position)
        item.velocity.copy(velocity)
        item.color.set(color)
        item.size = size
        item.grow = grow
        item.gravity = gravity
        item.drag = drag
        item.life = life
        item.age = 0
        item.spin.set(Math.random() * 6, Math.random() * 6, Math.random() * 6)
    }

    clear(): void {
        this.live = 0
        this.mesh.count = 0
    }

    update(dt: number): void {
        let i = 0
        while (i < this.live) {
            const item = this.items[i]
            item.age += dt
            if (item.age >= item.life) {
                // Swap the last live particle into this slot
                const last = this.items[--this.live]
                this.items[this.live] = item
                this.items[i] = last
                continue
            }
            item.velocity.y -= item.gravity * dt
            item.velocity.multiplyScalar(item.drag ** dt)
            item.position.addScaledVector(item.velocity, dt)
            const t = item.age / item.life
            // Grow (or shrink) out, then pinch to nothing over the last fifth: no transparency needed
            const s = item.size * (1 + (item.grow - 1) * Math.sqrt(t)) * Math.min(1, (1 - t) * 5)
            item.spin.x += dt * 2
            item.spin.y += dt * 1.3
            quaternion.setFromEuler(item.spin)
            matrix.compose(item.position, quaternion, scale.setScalar(Math.max(s, 1e-4)))
            this.mesh.setMatrixAt(i, matrix)
            this.mesh.setColorAt(i, item.color)
            i++
        }
        this.mesh.count = this.live
        this.mesh.instanceMatrix.needsUpdate = true
        if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    }
}

/** A live round to draw: its head, unit direction of travel, and tracer length (m). */
export interface Tracer {
    position: THREE.Vector3
    direction: THREE.Vector3
    tracer: number
}

interface Fireball {
    mesh: THREE.Mesh
    progress: { value: number }
    ground: { value: number }
    seed: { value: THREE.Vector3 }
    radius: number
    age: number
    active: boolean
}

const FIREBALL_LIFE = 2.25

export class Fx {
    readonly group = new THREE.Group()
    readonly smoke: Particles
    readonly sparks: Particles
    private readonly tracerMesh: THREE.InstancedMesh
    /** The live rounds (owned by Combat; read each frame). */
    tracers: readonly Tracer[] = []
    private readonly fireballs: Fireball[] = []
    private readonly light = new THREE.PointLight('#ff9a3c', 0, 16, 1.6)
    private lightLevel = 0

    constructor(scene: THREE.Scene) {
        this.group.name = 'combatFx'
        scene.add(this.group)

        const puff = new THREE.IcosahedronGeometry(0.5, 0)
        this.smoke = new Particles(puff, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), 420)
        this.smoke.mesh.castShadow = false
        this.sparks = new Particles(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 360)

        // A tracer: a thin bright rod whose head is the round, trailing back along its path
        const rod = new THREE.BoxGeometry(1, 0.06, 0.06).translate(-0.5, 0, 0)
        this.tracerMesh = new THREE.InstancedMesh(rod, new THREE.MeshBasicMaterial({ color: '#ffd45e' }), 192)
        this.tracerMesh.count = 0
        this.tracerMesh.frustumCulled = false

        const sphere = new THREE.SphereGeometry(1, 16, 8) // unit radius: the mesh's scale is the ball's radius
        for (let i = 0; i < 10; i++) this.fireballs.push(this.createFireball(sphere))

        this.group.add(this.smoke.mesh, this.sparks.mesh, this.tracerMesh, this.light)
    }

    /** Folio's fireball material, one per pooled fireball (each burns at its own pace). */
    private createFireball(geometry: THREE.BufferGeometry): Fireball {
        const progress = uniform(0)
        const ground = uniform(0)
        const seed = uniform(new THREE.Vector3())
        const hot = uniform(new THREE.Color('#ff2e00'))
        const warm = uniform(new THREE.Color('#ff9800'))
        const core = uniform(new THREE.Color('#ffe9a0'))
        const material = new THREE.MeshBasicNodeMaterial()
        material.outputNode = Fn(() => {
            const noise = mx_noise_float(positionGeometry.mul(1.3).add(seed)).mul(0.5).add(0.5).remap(0.15, 0.9, 0, 1).toVar()
            noise.mulAssign(positionWorld.y.sub(ground).mul(2).clamp(0, 1)) // floor attenuation
            noise.subAssign(progress)
            // Folio multiplies by 8 for its own tone mapping; the stage's Neutral curve turns anything that
            // hot pink, so the hues stay near 1 and the strongest noise burns to a pale core instead
            const fire = mix(hot, warm, noise.mul(1.6).clamp(0, 1))
            const emissive = mix(fire, core, noise.sub(0.55).mul(2.5).clamp(0, 1)).mul(1.25)
            const goo = vec3(0.07, 0.06, 0.055)
            const color = mix(emissive, goo, step(noise, 0.1))
            noise.lessThan(0).discard()
            return vec4(color, 1)
        })()
        const mesh = new THREE.Mesh(geometry, material)
        mesh.visible = false
        mesh.rotation.reorder('XYZ')
        this.group.add(mesh)
        return { mesh, progress, ground, seed, radius: 1, age: 0, active: false }
    }

    clear(): void {
        this.smoke.clear()
        this.sparks.clear()
        for (const ball of this.fireballs) {
            ball.active = false
            ball.mesh.visible = false
        }
        this.lightLevel = 0
    }

    // ------------------------------------------------------------------ emitters

    /** A bullet strike: sparks off metal, dust off the ground. */
    impact(point: THREE.Vector3, normal: THREE.Vector3 | null, metal: boolean): void {
        const n = normal ?? UP
        for (let i = 0; i < (metal ? 6 : 4); i++) {
            direction.copy(n).multiplyScalar(2 + Math.random() * 3).add(randomUnit().multiplyScalar(3))
            this.sparks.spawn(point, direction, metal ? (Math.random() < 0.5 ? '#ffd36b' : '#ffffff') : '#cfa77a', 0.05, 0.25 + Math.random() * 0.2, 0.4, 14, 0.2)
        }
        if (!metal) this.smoke.spawn(point, direction.copy(n).multiplyScalar(0.6), '#b99a76', 0.18, 0.6, 2.6, -0.4, 0.4)
    }

    /** A sliding tyre's plume (data/drift.ts): trails the car a little and lifts. */
    dust(point: THREE.Vector3, velocity: THREE.Vector3, surface: SurfaceId): void {
        const tone = DUST[surface]
        if (!tone) return
        direction.copy(velocity).multiplyScalar(0.25).add(randomUnit().multiplyScalar(0.5))
        direction.y = 0.4 + Math.random() * 0.5
        this.smoke.spawn(point, direction, tone, 0.24, 1.1, 3.2, -0.3, 0.35)
    }

    /** Muzzle smoke: a small grey whiff. */
    whiff(point: THREE.Vector3, velocity: THREE.Vector3): void {
        this.smoke.spawn(point, velocity, '#d8d8d8', 0.07, 0.35, 2.5, -0.5, 0.2)
    }

    /** A spent case flipping out of the gun. */
    casing(point: THREE.Vector3, velocity: THREE.Vector3): void {
        this.sparks.spawn(point, velocity, '#c9a03a', 0.028, 0.7, 1, 16, 0.8)
    }

    /** Rocket exhaust: a hot core and a puff of the trail. */
    exhaust(point: THREE.Vector3, velocity: THREE.Vector3, trail: boolean): void {
        this.sparks.spawn(point, velocity, Math.random() < 0.5 ? '#ffb347' : '#ff6a2a', 0.09, 0.09, 0.3, 0, 0.1)
        if (trail) this.smoke.spawn(point, direction.copy(velocity).multiplyScalar(0.05).add(randomUnit().multiplyScalar(0.3)), '#e6e2dc', 0.16, 1.1, 3.2, -0.6, 0.3)
    }

    /** Fuse sparks on a barrel, a wreck's sputter. */
    sputter(point: THREE.Vector3): void {
        this.sparks.spawn(point, randomUnit().multiplyScalar(1.5).add(UP), '#ffcf5c', 0.03, 0.25, 0.5, 6, 0.5)
    }

    /** A burning wreck: thick, dark smoke rising. */
    wreckSmoke(point: THREE.Vector3): void {
        this.smoke.spawn(point, direction.set((Math.random() - 0.5) * 0.6, 1.6 + Math.random(), (Math.random() - 0.5) * 0.6), '#2c2826', 0.35, 1.8, 4, -0.3, 0.5)
    }

    /**
     * A blast: folio's fireball sized to it, a ring of dark smoke, sparks and debris, and a
     * flash of orange light on everything around.
     */
    explosion(at: THREE.Vector3, size: number, groundY: number): void {
        const ball = this.fireballs.find((candidate) => !candidate.active) ?? this.fireballs.reduce((a, b) => (a.age > b.age ? a : b))
        ball.active = true
        ball.age = 0
        ball.radius = size
        ball.progress.value = 0.15
        ball.ground.value = groundY
        ball.seed.value.set(Math.random() * 40, Math.random() * 40, Math.random() * 40)
        ball.mesh.position.copy(at)
        ball.mesh.rotation.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, 0)
        ball.mesh.scale.setScalar(0.5)
        ball.mesh.visible = true

        // Smoke rolls off the ball's edge and up, small at first so the fire reads before it
        const count = Math.round(6 + size * 5)
        for (let i = 0; i < count; i++) {
            const out = randomUnit().setY(Math.random() * 0.8 + 0.3).normalize()
            const from = scale.copy(at).addScaledVector(out, size * 0.7)
            const tone = i % 4 === 0 ? '#9a8e84' : i % 2 ? '#4d4540' : '#6e625a'
            this.smoke.spawn(from, direction.copy(out).multiplyScalar(1 + Math.random() * 1.8 * size), tone, 0.16 * size, 1.8 + Math.random(), 4.2, -1.4, 0.35)
        }
        for (let i = 0; i < count * 1.5; i++) {
            const out = randomUnit().setY(Math.random() + 0.3).normalize()
            this.sparks.spawn(at, direction.copy(out).multiplyScalar(5 + Math.random() * 9), i % 2 ? '#ffb02e' : '#ffe08a', 0.07, 0.4 + Math.random() * 0.5, 0.3, 14, 0.3)
        }
        for (let i = 0; i < 4 + size * 2; i++) {
            const out = randomUnit().setY(Math.random() + 0.6).normalize()
            this.sparks.spawn(at, direction.copy(out).multiplyScalar(4 + Math.random() * 6), '#26221f', 0.1 + Math.random() * 0.08, 1.2, 1, 18, 0.6)
        }
        this.light.position.copy(at).y += 1
        this.lightLevel = Math.max(this.lightLevel, 30 + size * 30)
    }

    update(dt: number): void {
        this.smoke.update(dt)
        this.sparks.update(dt)

        // Tracers: one instance per live round
        const count = Math.min(this.tracers.length, 192)
        for (let i = 0; i < count; i++) {
            const tracer = this.tracers[i]
            quaternion.setFromUnitVectors(X, tracer.direction)
            matrix.compose(tracer.position, quaternion, scale.set(tracer.tracer, 1, 1))
            this.tracerMesh.setMatrixAt(i, matrix)
        }
        this.tracerMesh.count = count
        this.tracerMesh.instanceMatrix.needsUpdate = true

        // Fireballs (folio's timings)
        for (const ball of this.fireballs) {
            if (!ball.active) continue
            ball.age += dt
            if (ball.age >= FIREBALL_LIFE) {
                ball.active = false
                ball.mesh.visible = false
                continue
            }
            const swell = Math.min(1, ball.age / 0.6)
            ball.mesh.scale.setScalar(0.5 + (ball.radius - 0.5) * (1 - (1 - swell) ** 3)) // power3.out
            ball.mesh.rotation.z = -ball.age / FIREBALL_LIFE
            ball.progress.value = 0.15 + 0.85 * Math.min(1, Math.max(0, ball.age - 0.25) / 2)
        }

        this.lightLevel *= Math.exp(-dt * 9)
        this.light.intensity = this.lightLevel > 0.5 ? this.lightLevel : 0
    }
}

const unit = new THREE.Vector3()
/** A random direction (shared vector: copy it before the next call). */
function randomUnit(): THREE.Vector3 {
    const z = Math.random() * 2 - 1
    const a = Math.random() * Math.PI * 2
    const r = Math.sqrt(1 - z * z)
    return unit.set(r * Math.cos(a), z, r * Math.sin(a))
}
