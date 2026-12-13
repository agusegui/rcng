// The fitted engine, its forced induction and their plumbing, bolted into the car's bay.
//
// Models come from /models/engines/<car>.glb (art/engines/build_engines.py): one node per
// part, all sharing the engine's own space (base centre on the bay floor, +x its front), so
// they're cloned in place under one mount and never moved. The optimiser quantises meshes
// into their node's TRS, so a part's own transform is never touched.
//
//   mount (bay position + yaw; idle shake, throttle rock)
//     ├ <car>_block_<b>          block, head, pulleys
//     ├ <car>_block_<b>_paint    valve covers / fan shroud / rotor housings, tinted by the cams
//     ├ <car>_intake_<i>_<b>     (off under a blower, which sits in its place)
//     ├ <car>_turbo_<t>
//     └ plumbing                 headers, downpipes, charge pipe (Plumbing.ts)
//   tips (chassis space)         the tail tips the turbo brings

import * as THREE from 'three/webgpu'
import type { EngineBuild } from '../data/engines'
import type { TurboSpec } from '../data/parts'
import type { VehicleSpec } from '../data/vehicles'
import { buildPlumbing, buildTips, plumbingStyles, readPorts, type BlockPorts, type Point, type TurboPorts } from './Plumbing'

export class PartsVisual {
    readonly mount = new THREE.Group()
    readonly tips = new THREE.Group()
    private pieces: THREE.Object3D[] = []
    private plumbing: THREE.Mesh | null = null
    private tipMesh: THREE.Mesh | null = null
    private fitted = ''
    private tipsFitted = ''
    private clock = 0
    private load = 0
    private readonly material: THREE.Material | null
    private readonly paint: THREE.MeshStandardMaterial | null

    constructor(
        private readonly library: THREE.Object3D,
        private readonly spec: VehicleSpec,
    ) {
        const bay = spec.bay!
        this.mount.name = 'engine'
        this.mount.position.set(bay.engine.x, bay.engine.y, 0)
        this.mount.rotation.set(0, bay.engine.yaw, 0, 'YXZ')
        this.tips.name = 'exhaust-tips'
        this.material = firstMaterial(library)
        // The painted parts sample the palette's white cell; this copy's colour tints them
        this.paint = this.material instanceof THREE.MeshStandardMaterial ? this.material.clone() : null
    }

    /** Fit an engine and turbo (re-assembles only when the parts change; the cams just repaint). */
    set(engine: EngineBuild, turbo: TurboSpec, cover: string): void {
        this.paint?.color.set(cover)
        const key = `${engine.block}/${engine.intake}/${turbo.id}`
        if (key !== this.fitted) {
            this.fitted = key
            this.assemble(engine, turbo)
        }
        if (turbo.id !== this.tipsFitted) {
            this.tipsFitted = turbo.id
            this.fitTips(turbo)
        }
    }

    /** A running engine shakes on its mounts; throttle (0–1) rocks it against the torque. */
    update(dt: number, throttle: number): void {
        this.clock += dt
        this.load += (throttle - this.load) * Math.min(1, dt * 6)
        const idle = Math.sin(this.clock * 83) * 0.003 + Math.sin(this.clock * 51) * 0.0015
        this.mount.rotation.x = idle * (1 + this.load * 1.5) + this.load * 0.02
    }

    private assemble(engine: EngineBuild, turbo: TurboSpec): void {
        const car = this.spec.id
        for (const piece of this.pieces) piece.removeFromParent()
        this.pieces = []
        const block = this.part(`${car}_block_${engine.block}`)
        const paint = this.part(`${car}_block_${engine.block}_paint`)
        const intake = turbo.mount === 'top' ? null : this.part(`${car}_intake_${engine.intake}_${engine.block}`)
        const unit = this.part(`${car}_turbo_${turbo.id}`)
        if (paint && this.paint) {
            const material = this.paint
            paint.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) (child as THREE.Mesh).material = material
            })
        }
        for (const piece of [block, paint, intake, unit]) {
            if (!piece) continue
            this.mount.add(piece)
            this.pieces.push(piece)
        }

        if (this.plumbing) {
            this.plumbing.removeFromParent()
            this.plumbing.geometry.dispose()
            this.plumbing = null
        }
        const ports = readPorts<BlockPorts>(block)
        if (!ports || !this.material) return
        const geometry = buildPlumbing(
            ports,
            readPorts<TurboPorts>(unit),
            readPorts<{ inlet: Point }>(intake)?.inlet ?? null,
            turbo.id,
            plumbingStyles[car] ?? plumbingStyles.buggy01,
        )
        if (!geometry) return
        this.plumbing = new THREE.Mesh(geometry, this.material)
        this.plumbing.name = 'plumbing'
        this.plumbing.castShadow = true
        this.plumbing.receiveShadow = true
        this.mount.add(this.plumbing)
    }

    private fitTips(turbo: TurboSpec): void {
        if (this.tipMesh) {
            this.tipMesh.removeFromParent()
            this.tipMesh.geometry.dispose()
            this.tipMesh = null
        }
        const geometry = this.spec.exhaust && this.material ? buildTips(this.spec.exhaust, turbo.id) : null
        if (!geometry) return
        this.tipMesh = new THREE.Mesh(geometry, this.material!)
        this.tipMesh.name = 'tips'
        this.tipMesh.castShadow = true
        this.tips.add(this.tipMesh)
    }

    private part(name: string): THREE.Object3D | null {
        const source = this.library.getObjectByName(name)
        if (!source) {
            console.warn(`[engine] no node ${name} in ${this.spec.id}'s engines`)
            return null
        }
        return source.clone(true)
    }
}

function firstMaterial(root: THREE.Object3D): THREE.Material | null {
    let found: THREE.Material | null = null
    root.traverse((child) => {
        const material = (child as THREE.Mesh).material
        if (!found && (child as THREE.Mesh).isMesh && material && !Array.isArray(material)) found = material
    })
    return found
}
