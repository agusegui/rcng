// What's loose on the worktable: balls of crumpled paper, light enough to shove (real bodies), and
// pencil sharpenings a passing car throws up (drawn only). Both go back where they lay on a restart.

import * as THREE from 'three/webgpu'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { LOOSE_GROUPS, type Physics, type RigidBody } from '../../physics/Physics'
import type { VehiclePhysics } from '../../physics/VehiclePhysics'
import type { Track } from '../map/Track'
import { mulberry32 } from '../noise'
import type { TableDef } from './types'
import { KRAFT } from './worktable'

/** Under this it has gone over the edge, and goes back. */
const GONE = -60
const GRAVITY = 9.81

export class Loose {
    readonly group = new THREE.Group()
    private readonly balls: { body: RigidBody; mesh: THREE.Mesh; home: THREE.Vector3; turn: THREE.Quaternion }[] = []
    private readonly chips: THREE.InstancedMesh
    private readonly count: number
    private readonly home: Float32Array
    private readonly at: Float32Array
    private readonly speed: Float32Array
    private readonly turn: Float32Array
    private readonly spin: Float32Array
    private readonly flying: Uint8Array
    private readonly matrix = new THREE.Matrix4()
    private readonly rotation = new THREE.Quaternion()
    private readonly euler = new THREE.Euler()
    private readonly place = new THREE.Vector3()
    private readonly size = new THREE.Vector3()

    constructor(private readonly def: TableDef, private readonly track: Track, physics: Physics, private readonly random: () => number) {
        const shapes = [0, 1, 2].map((k) => crumple(k * 31 + 7))
        for (const [i, ball] of def.balls.entries()) {
            const home = new THREE.Vector3(ball.x, KRAFT + ball.radius * 0.9, ball.z)
            const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 1.7, i * 2.9, i * 0.8))
            const { rapier, world } = physics
            const body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(home.x, home.y, home.z).setRotation(turn).setLinearDamping(0.5).setAngularDamping(1.1))
            // A lumpy thing: a few flat sides to come to rest on
            const points = new THREE.IcosahedronGeometry(ball.radius * 0.93, 1).getAttribute('position').array as Float32Array
            const desc = rapier.ColliderDesc.convexHull(new Float32Array(points)) ?? rapier.ColliderDesc.ball(ball.radius * 0.9)
            world.createCollider(desc.setMass(0.045 * ball.radius ** 2).setFriction(0.7).setRestitution(0.25).setCollisionGroups(LOOSE_GROUPS), body)
            body.sleep()
            const mesh = new THREE.Mesh(shapes[i % 3], new THREE.MeshStandardMaterial({ color: ball.color, roughness: 0.92 }))
            mesh.name = 'desk:ball'
            mesh.scale.setScalar(ball.radius)
            mesh.castShadow = mesh.receiveShadow = true
            mesh.position.copy(home)
            mesh.quaternion.copy(turn)
            this.group.add(mesh)
            this.balls.push({ body, mesh, home, turn })
        }

        this.count = def.shavings.reduce((sum, heap) => sum + heap.count, 0)
        this.home = new Float32Array(this.count * 3)
        this.at = new Float32Array(this.count * 3)
        this.speed = new Float32Array(this.count * 3)
        this.turn = new Float32Array(this.count * 3)
        this.spin = new Float32Array(this.count * 3)
        this.flying = new Uint8Array(this.count)
        this.chips = new THREE.InstancedMesh(shaving(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), this.count)
        this.chips.name = 'desk:shavings'
        this.chips.castShadow = this.chips.receiveShadow = true
        this.chips.frustumCulled = false
        let i = 0
        for (const heap of def.shavings)
            for (let k = 0; k < heap.count; k++, i++) {
                const a = random() * Math.PI * 2
                const r = Math.sqrt(random())
                this.home.set([heap.x + Math.cos(a) * r * heap.radius[0], KRAFT + 0.1, heap.z + Math.sin(a) * r * heap.radius[1]], i * 3)
                this.turn.set([(random() - 0.5) * 0.5, random() * 7, (random() - 0.5) * 0.5], i * 3)
                this.chips.setColorAt(i, new THREE.Color().setScalar(0.82 + random() * 0.25))
            }
        this.at.set(this.home)
        for (let j = 0; j < this.count; j++) this.lay(j)
        this.group.add(this.chips)
    }

    /** After the physics step: the balls follow their bodies, and cars throw up what they drive through. `dt`: physics seconds. */
    update(cars: readonly VehiclePhysics[], dt: number): void {
        for (const ball of this.balls) {
            if (ball.body.isSleeping()) continue
            const p = ball.body.translation()
            if (p.y < GONE) this.restore(ball)
            else {
                ball.mesh.position.set(p.x, p.y, p.z)
                ball.mesh.quaternion.copy(ball.body.rotation() as THREE.Quaternion)
            }
            this.move(ball.mesh)
        }
        if (dt <= 0) return
        const { at, speed, turn, spin, flying } = this
        let moved = false
        for (const car of cars) {
            const pace = car.speed
            if (pace < 3 || car.wheelsInContact === 0) continue
            const go = car.velocity
            for (let i = 0; i < this.count; i++) {
                const j = i * 3
                const dx = at[j] - car.position.x
                const dz = at[j + 2] - car.position.z
                if (flying[i] || dx * dx + dz * dz > 4.4 || Math.abs(at[j + 1] - car.position.y) > 1.6) continue
                const away = 1 / Math.max(0.4, Math.hypot(dx, dz))
                const push = 1.5 + this.random() * 2.5
                speed[j] = go.x * (0.2 + this.random() * 0.35) + dx * away * push
                speed[j + 1] = 2 + this.random() * Math.min(6, pace * 0.35)
                speed[j + 2] = go.z * (0.2 + this.random() * 0.35) + dz * away * push
                for (let k = 0; k < 3; k++) spin[j + k] = (this.random() - 0.5) * 14
                flying[i] = 1
            }
        }
        for (let i = 0; i < this.count; i++) {
            if (!flying[i]) continue
            const j = i * 3
            // Thin and light: the air stops it soon
            const drag = Math.exp(-1.1 * dt)
            for (const k of [0, 2]) speed[j + k] *= drag
            speed[j + 1] = Math.max(-5, speed[j + 1] - GRAVITY * dt)
            for (let k = 0; k < 3; k++) {
                at[j + k] += speed[j + k] * dt
                turn[j + k] += spin[j + k] * dt
            }
            const ground = this.ground(at[j], at[j + 2])
            if (at[j + 1] < GONE) {
                for (let k = 0; k < 3; k++) at[j + k] = this.home[j + k]
                flying[i] = 0
            } else if (speed[j + 1] < 0 && at[j + 1] <= ground && at[j + 1] > ground - 1.5) {
                at[j + 1] = ground
                turn[j] = turn[j + 2] = (this.random() - 0.5) * 0.5
                flying[i] = 0
            }
            this.lay(i)
            moved = true
        }
        if (moved) this.chips.instanceMatrix.needsUpdate = true
    }

    /** Everything back where it lay. */
    reset(): void {
        for (const ball of this.balls) this.restore(ball)
        this.at.set(this.home)
        this.flying.fill(0)
        for (let i = 0; i < this.count; i++) this.lay(i)
        this.chips.instanceMatrix.needsUpdate = true
    }

    private ground(x: number, z: number): number {
        const { desk } = this.def
        if (Math.abs(x - desk.x) > desk.width / 2 || Math.abs(z - desk.z) > desk.depth / 2) return -Infinity
        const hit = this.track.nearest(x, z, 20)
        const sample = hit && this.track.samples[hit.index]
        return (sample && Math.sqrt(hit.distanceSq) < sample.width / 2 ? sample.position.y - 0.02 : KRAFT) + 0.1
    }

    private restore({ body, mesh, home, turn }: Loose['balls'][number]): void {
        body.setTranslation(home, false)
        body.setRotation(turn, false)
        body.setLinvel({ x: 0, y: 0, z: 0 }, false)
        body.setAngvel({ x: 0, y: 0, z: 0 }, false)
        body.sleep()
        mesh.position.copy(home)
        mesh.quaternion.copy(turn)
        this.move(mesh)
    }

    /** The world's matrices are set once (World): what moves sets its own. */
    private move(mesh: THREE.Mesh): void {
        mesh.updateMatrix()
        mesh.matrixWorldNeedsUpdate = true
    }

    private lay(i: number): void {
        const j = i * 3
        this.rotation.setFromEuler(this.euler.set(this.turn[j], this.turn[j + 1], this.turn[j + 2]))
        this.chips.setMatrixAt(i, this.matrix.compose(this.place.fromArray(this.at, j), this.rotation, this.size.setScalar(0.7 + ((i * 7) % 10) * 0.07)))
    }
}

/** A sheet screwed into a ball, 1 m in radius: flat bits of paper at every angle, a crease where two meet. */
function crumple(seed: number): THREE.BufferGeometry {
    const random = mulberry32(seed)
    const flats = Array.from({ length: 34 }, (_, i) => {
        const y = 1 - (2 * (i + 0.5)) / 34
        const a = i * 2.399 + random() * 1.1
        const r = Math.sqrt(1 - y * y)
        const out = new THREE.Vector3(Math.cos(a) * r, y + (random() - 0.5) * 0.25, Math.sin(a) * r).normalize()
        const tilt = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.75)
        return { out, normal: out.clone().add(tilt).normalize(), reach: 0.8 + random() * 0.16 }
    })
    const geometry = new THREE.IcosahedronGeometry(1, 11)
    const position = geometry.getAttribute('position')
    const at = new THREE.Vector3()
    for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i).normalize()
        let [first, second] = [-2, -2]
        let flat = flats[0]
        for (const f of flats) {
            const near = at.dot(f.out)
            if (near > first) [second, first, flat] = [first, near, f]
            else if (near > second) second = near
        }
        // Out to this bit's own plane, and in a little along its edges
        const plane = (flat.reach * flat.out.dot(flat.normal)) / Math.max(0.45, at.dot(flat.normal))
        const crease = 0.1 * Math.exp(-(first - second) * 26)
        at.multiplyScalar(THREE.MathUtils.clamp(plane, 0.66, 1.06) - crease)
        position.setXYZ(i, at.x, at.y, at.z)
    }
    geometry.deleteAttribute('uv')
    geometry.deleteAttribute('normal')
    const smooth = mergeVertices(geometry)
    smooth.computeVertexNormals()
    return smooth
}

/** One turn of pencil: a cone of wood, frilled, with the pencil's paint along its rim. */
function shaving(): THREE.BufferGeometry {
    const positions: number[] = []
    const colors: number[] = []
    const indices: number[] = []
    const wood = new THREE.Color('#dfb988')
    const paint = new THREE.Color(0.55, 0.025, 0.015)
    const steps = 16
    const rings = [0.14, 0.5, 0.6]
    for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * 4.9
        const frill = 1 + 0.09 * Math.sin(a * 6)
        rings.forEach((r, k) => {
            positions.push(Math.cos(a) * r * frill, r * 0.5 + i * 0.008, Math.sin(a) * r * frill)
            const tone = k === 2 ? paint : wood
            colors.push(tone.r, tone.g, tone.b)
        })
        if (i < steps) for (const k of [0, 1]) {
            const p = i * 3 + k
            indices.push(p, p + 1, p + 4, p, p + 4, p + 3)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry.translate(0, -0.1, 0)
}
