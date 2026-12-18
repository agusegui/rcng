// The cup's podium: one set that travels to every lap, built in Blender (art/podium/build_podium.py)
// from the NB3 board "Podium · Look targets" (Paper page "Cup — Podium · Prizes · Vaults"): three
// pallet steps with red number plates, walled with tyre stacks. It stands on the road a little past
// the start line, facing the way the race runs, only while a race's result is up: its colliders
// come and go with it. Its marks (src/world/sets.ts):
//   step   a place's spot (`index` 1–3), on the step's deck, the car facing local +x
//   spout  a confetti cannon's mouth, aimed along its local +y
//   box / cyl   colliders
// The confetti is a burst of paper squares, red and white, out of each spout, falling on the wind.

import * as THREE from 'three/webgpu'
import type { Collider, Physics } from '../physics/Physics'
import { addPieceColliders, pieceMeshes, type SetMarker, type SetPiece } from './sets'

export const PODIUM_URL = '/models/sets/podium.glb'

const PIECES = 260
const GRAVITY = 3.2
const DRAG = 1.6

export class Podium {
    readonly group = new THREE.Group()
    /** The deck of the middle step, for the camera to look at. */
    readonly focus = new THREE.Vector3()
    private colliders: Collider[] = []
    private readonly steps = new Map<number, SetMarker>()
    private readonly spouts: SetMarker[]
    private readonly confetti: Confetti

    constructor(
        private readonly physics: Physics,
        scene: THREE.Scene,
        private readonly piece: SetPiece,
    ) {
        this.group.name = 'podium'
        this.group.add(...pieceMeshes(piece, 'podium', 0))
        this.group.visible = false
        this.group.matrixAutoUpdate = false
        for (const marker of piece.markers) if (marker.role === 'step') this.steps.set(marker.index, marker)
        this.spouts = piece.markers.filter((marker) => marker.role === 'spout')
        this.confetti = new Confetti()
        scene.add(this.group, this.confetti.mesh)
    }

    get shown(): boolean {
        return this.group.visible
    }

    /** Stand it at `position` (on the road), facing `yaw` (the race's way), and fire the cannons. */
    show(position: THREE.Vector3, yaw: number): void {
        if (this.shown) this.hide()
        this.group.position.copy(position)
        this.group.rotation.set(0, yaw, 0)
        this.group.updateMatrix()
        this.group.updateMatrixWorld(true)
        this.group.visible = true
        this.colliders = addPieceColliders(this.physics, this.piece, this.group.matrix)
        const middle = this.steps.get(1)
        this.focus.setFromMatrixPosition(middle ? new THREE.Matrix4().multiplyMatrices(this.group.matrix, middle.matrix) : this.group.matrix)
        this.fire()
    }

    /** Off the road: out of sight and out of the world. */
    hide(): void {
        for (const collider of this.colliders) this.physics.world.removeCollider(collider, false)
        this.colliders = []
        this.group.visible = false
        this.confetti.clear()
    }

    /** Where `place`'s car stands (world), dropped a little above the deck, and the way it faces. */
    stepPose(place: number): { position: THREE.Vector3; yaw: number } | null {
        const marker = this.steps.get(place)
        if (!marker) return null
        const position = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().multiplyMatrices(this.group.matrix, marker.matrix))
        position.y += 0.9
        return { position, yaw: this.group.rotation.y }
    }

    /** A burst out of every spout. */
    fire(): void {
        const world = new THREE.Matrix4()
        const mouth = new THREE.Vector3()
        const aim = new THREE.Vector3()
        for (const spout of this.spouts) {
            world.multiplyMatrices(this.group.matrix, spout.matrix)
            mouth.setFromMatrixPosition(world)
            aim.set(0, 1, 0).transformDirection(world)
            this.confetti.burst(mouth, aim, Math.floor(PIECES / Math.max(1, this.spouts.length)), this.group.position.y)
        }
    }

    update(dt: number): void {
        if (this.shown) this.confetti.update(dt)
    }
}

/** Paper squares: each flies out of its cannon, tumbles, slows in the air and drifts down. */
class Confetti {
    readonly mesh: THREE.InstancedMesh
    private readonly position = new Float32Array(PIECES * 3)
    private readonly velocity = new Float32Array(PIECES * 3)
    private readonly spin = new Float32Array(PIECES * 3)
    private readonly angle = new Float32Array(PIECES * 3)
    private readonly life = new Float32Array(PIECES)
    private next = 0
    private live = 0
    /** The road under the podium: the squares come to rest on it. */
    private floor = 0
    private readonly matrix = new THREE.Matrix4()
    private readonly quaternion = new THREE.Quaternion()
    private readonly euler = new THREE.Euler()
    private readonly at = new THREE.Vector3()
    private readonly size = new THREE.Vector3(1, 1, 1)
    private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0)

    constructor() {
        const geometry = new THREE.PlaneGeometry(0.11, 0.075)
        const material = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide })
        this.mesh = new THREE.InstancedMesh(geometry, material, PIECES)
        this.mesh.name = 'podium:confetti'
        this.mesh.frustumCulled = false
        const red = new THREE.Color('#e0241b')
        const white = new THREE.Color('#f2eee6')
        for (let i = 0; i < PIECES; i++) {
            this.mesh.setColorAt(i, i % 3 === 0 ? white : red)
            this.mesh.setMatrixAt(i, this.hidden)
        }
        this.mesh.visible = false
    }

    burst(from: THREE.Vector3, aim: THREE.Vector3, count: number, floor: number): void {
        this.floor = floor + 0.03
        for (let n = 0; n < count; n++) {
            const i = this.next
            this.next = (this.next + 1) % PIECES
            const k = i * 3
            const speed = 7 + Math.random() * 5
            const spread = 0.45
            this.position.set([from.x, from.y, from.z], k)
            this.velocity.set(
                [
                    (aim.x + (Math.random() - 0.5) * spread) * speed,
                    (aim.y + (Math.random() - 0.5) * spread) * speed,
                    (aim.z + (Math.random() - 0.5) * spread) * speed,
                ],
                k,
            )
            this.spin.set([(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14], k)
            this.angle.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], k)
            this.life[i] = 5 + Math.random() * 2
        }
        this.live = 7
        this.mesh.visible = true
    }

    update(dt: number): void {
        if (this.live <= 0) return
        this.live -= dt
        const drag = Math.exp(-DRAG * dt)
        for (let i = 0; i < PIECES; i++) {
            if (this.life[i] <= 0) continue
            this.life[i] -= dt
            const k = i * 3
            if (this.life[i] <= 0) {
                this.mesh.setMatrixAt(i, this.hidden)
                continue
            }
            // Slowed by the air to a flutter, then down
            this.velocity[k] *= drag
            this.velocity[k + 2] *= drag
            this.velocity[k + 1] = this.velocity[k + 1] * drag - GRAVITY * dt
            this.velocity[k + 1] = Math.max(this.velocity[k + 1], -1.4)
            for (let a = 0; a < 3; a++) {
                this.position[k + a] += this.velocity[k + a] * dt
                this.angle[k + a] += this.spin[k + a] * dt
            }
            // Down on the road: it lies flat where it fell
            if (this.position[k + 1] < this.floor) {
                this.position[k + 1] = this.floor
                this.velocity.fill(0, k, k + 3)
                this.spin.fill(0, k, k + 3)
                this.angle[k] = -Math.PI / 2 // flat (x first), turned on the road by z
                this.angle[k + 1] = 0
            }
            this.at.set(this.position[k], this.position[k + 1], this.position[k + 2])
            this.quaternion.setFromEuler(this.euler.set(this.angle[k], this.angle[k + 1], this.angle[k + 2]))
            this.mesh.setMatrixAt(i, this.matrix.compose(this.at, this.quaternion, this.size))
        }
        this.mesh.instanceMatrix.needsUpdate = true
        if (this.live <= 0) this.clear()
    }

    clear(): void {
        this.life.fill(0)
        for (let i = 0; i < PIECES; i++) this.mesh.setMatrixAt(i, this.hidden)
        this.mesh.instanceMatrix.needsUpdate = true
        this.mesh.visible = false
        this.live = 0
    }
}
