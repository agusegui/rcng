// The arsenal on a car: its own brackets and armour (public/models/arsenal/<car>.glb) and the
// shared units (weapons.glb) bolted to them at the car's hardpoints (vehicles.ts `arms`).
// It rides in the VehicleVisual root, so it is in chassis space.
//
// The gun turns on its swivel (the `gun_<id>_head` pivot, about y); the Buzzsaw's barrels roll
// (`gun_buzzsaw_spin`, about x). Each rocket tube shows its round until it's fired. Muzzles and
// tube mouths come from the units' extras (docs/ASSET_CONTRACT.md, "Arsenal").

import * as THREE from 'three/webgpu'
import type { Loadout } from '../data/arsenal'
import type { VehicleSpec } from '../data/vehicles'
import { extras } from '../vehicle/assets'

type Point = [number, number, number]

const flashGeometry = new THREE.OctahedronGeometry(0.06, 0).scale(2.6, 1, 1).translate(0.12, 0, 0)
const flashMaterial = new THREE.MeshBasicMaterial({ color: '#fff1b8' })

interface GunMount {
    id: string
    root: THREE.Object3D
    head: THREE.Object3D
    spin: THREE.Object3D | null
    /** Head-local. */
    muzzles: THREE.Vector3[]
    eject: THREE.Vector3
    flashes: THREE.Mesh[]
    flashTime: number[]
}

interface Pod {
    root: THREE.Object3D
    /** In tube order. */
    loads: THREE.Object3D[]
    /** Pod-local tube mouths. */
    tubes: THREE.Vector3[]
}

export class ArmsVisual {
    readonly group = new THREE.Group()
    private readonly pieces = new Map<string, THREE.Object3D>()
    private gun: GunMount | null = null
    private pods: Pod[] = []
    private podsId = ''
    private armor = -1
    private spinAngle = 0

    constructor(
        private readonly spec: VehicleSpec,
        private readonly weapons: THREE.Object3D,
        car: THREE.Object3D | null,
    ) {
        this.group.name = 'arms'
        if (car) {
            for (const name of ['mount_gun', 'mount_rockets', 'mount_bombs', 'armor_1', 'armor_2', 'armor_3']) {
                const node = car.getObjectByName(`${spec.id}_${name}`)
                if (!node) continue
                const piece = node.clone(true)
                this.pieces.set(name, piece)
                this.group.add(piece)
            }
        }
    }

    get arms(): NonNullable<VehicleSpec['arms']> | null {
        return this.spec.arms ?? null
    }

    /** Fit a loadout: swap the gun and pods if they changed, show the armour's pieces. */
    setLoadout(loadout: Loadout): void {
        const arms = this.arms
        if (!arms) return
        if (this.gun?.id !== loadout.gun.id) this.mountGun(loadout.gun.id, arms.gun)
        if (this.podsId !== loadout.rockets.id) this.mountPods(loadout.rockets.id, arms.rockets)
        this.showArmor(loadout.armor.pieces)
    }

    /** Armour tier n shows pieces 1..n (also used to try a kit on in the builder). */
    showArmor(pieces: number): void {
        if (pieces === this.armor) return
        this.armor = pieces
        for (let n = 1; n <= 3; n++) {
            const piece = this.pieces.get(`armor_${n}`)
            if (piece) piece.visible = n <= pieces
        }
    }

    private unit(name: string): THREE.Object3D | null {
        const node = this.weapons.getObjectByName(name)
        return node ? node.clone(true) : null
    }

    private mountGun(id: string, at: Point): void {
        this.gun?.root.removeFromParent()
        this.gun = null
        const root = this.unit(`gun_${id}`)
        if (!root) return
        root.position.set(...at)
        this.group.add(root)
        const head = root.getObjectByName(`gun_${id}_head`) ?? root
        const data = extras<{ muzzles?: Point[]; eject?: Point }>(root.getObjectByName(`gun_${id}_head_mesh`))
        const muzzles = (data?.muzzles ?? [[0.58, 0.13, 0]]).map((p) => new THREE.Vector3(...p))
        const flashes = muzzles.map((muzzle) => {
            const flash = new THREE.Mesh(flashGeometry, flashMaterial)
            flash.position.copy(muzzle)
            flash.visible = false
            head.add(flash)
            return flash
        })
        this.gun = {
            id,
            root,
            head,
            spin: root.getObjectByName(`gun_${id}_spin`) ?? null,
            muzzles,
            eject: new THREE.Vector3(...(data?.eject ?? [0.06, 0.14, 0.03])),
            flashes,
            flashTime: muzzles.map(() => 0),
        }
    }

    private mountPods(id: string, at: Point[]): void {
        for (const pod of this.pods) pod.root.removeFromParent()
        this.pods = []
        this.podsId = id
        for (const point of at) {
            const root = this.unit(`rockets_${id}`)
            if (!root) continue
            root.position.set(...point)
            this.group.add(root)
            const data = extras<{ tubes?: Point[] }>(root.getObjectByName(`rockets_${id}_pod`))
            const loads: THREE.Object3D[] = []
            for (let n = 0; ; n++) {
                const load = root.getObjectByName(`rockets_${id}_load_${n}`)
                if (!load) break
                loads.push(load)
            }
            this.pods.push({ root, loads, tubes: (data?.tubes ?? [[0.3, 0.08, 0]]).map((p) => new THREE.Vector3(...p)) })
        }
    }

    // ------------------------------------------------------------------ runtime

    /** Tube k of the pair: pods alternate (left, right, left…), each pod's tubes in order. */
    private tube(k: number): { pod: Pod; index: number } | null {
        if (!this.pods.length) return null
        const pod = this.pods[k % this.pods.length]
        return { pod, index: Math.floor(k / this.pods.length) % Math.max(pod.tubes.length, 1) }
    }

    /** Which tubes hold a round (length = the pods' ammo). */
    setLoaded(filled: readonly boolean[]): void {
        filled.forEach((full, k) => {
            const tube = this.tube(k)
            const load = tube?.pod.loads[tube.index]
            if (load) load.visible = full
        })
    }

    /** World position and forward of tube k's mouth. */
    tubeWorld(k: number, position: THREE.Vector3, forward: THREE.Vector3): boolean {
        const tube = this.tube(k)
        if (!tube) return false
        tube.pod.root.updateWorldMatrix(true, false)
        position.copy(tube.pod.tubes[tube.index] ?? tube.pod.root.position).applyMatrix4(tube.pod.root.matrixWorld)
        forward.set(1, 0, 0).transformDirection(tube.pod.root.matrixWorld)
        return true
    }

    /** Turn the gun (radians about the car's up, + = left). */
    aim(yaw: number): void {
        if (this.gun) this.gun.head.rotation.y = yaw
    }

    /** Roll the rotary's barrels by `turns` revolutions' worth of angle. */
    spin(angle: number): void {
        if (!this.gun?.spin) return
        this.spinAngle += angle
        this.gun.spin.rotation.x = this.spinAngle
    }

    get barrels(): number {
        return this.gun?.muzzles.length ?? 0
    }

    /** World position and direction of muzzle i (the gun as it's turned now). */
    muzzleWorld(i: number, position: THREE.Vector3, forward: THREE.Vector3): boolean {
        const gun = this.gun
        if (!gun) return false
        gun.head.updateWorldMatrix(true, false)
        position.copy(gun.muzzles[i % gun.muzzles.length]).applyMatrix4(gun.head.matrixWorld)
        forward.set(1, 0, 0).transformDirection(gun.head.matrixWorld)
        return true
    }

    /** World position of the gun's ejection port, and the way cases fly out (its right, up). */
    ejectWorld(position: THREE.Vector3, out: THREE.Vector3): boolean {
        const gun = this.gun
        if (!gun) return false
        position.copy(gun.eject).applyMatrix4(gun.head.matrixWorld)
        out.set(0, 0.8, 1).transformDirection(gun.head.matrixWorld)
        return true
    }

    /** Flash muzzle i for a frame or two. */
    flash(i: number): void {
        const gun = this.gun
        if (!gun) return
        const k = i % gun.flashes.length
        gun.flashTime[k] = 0.045
        gun.flashes[k].visible = true
        gun.flashes[k].rotation.x = Math.random() * Math.PI
        gun.flashes[k].scale.setScalar(0.8 + Math.random() * 0.5)
    }

    update(dt: number): void {
        const gun = this.gun
        if (!gun) return
        gun.flashTime.forEach((time, k) => {
            if (time <= 0) return
            gun.flashTime[k] = time - dt
            if (gun.flashTime[k] <= 0) gun.flashes[k].visible = false
        })
    }

    dispose(): void {
        this.group.removeFromParent()
    }
}
