// Car lamps (with the day cycle; ?time=0 or ?classic leave them off). Every car, rivals too, gets
// them, and they come on as the light goes (DayCycle's `lamps`):
//
//   a spot lamp   a real light from the front of the car (no shadow), 48 m long
//   lenses        two warm flares at the front, two red ones at the back: sprites under bloom
//   a beam        a soft cone ahead that the air shows only as much as it is thick: a hint in clear
//                 air, a shaft of light through dust (air.dustAt)
//
// The car models carry no lamps, so they are placed from the body's bounding box. The lamp itself
// is registered in `air.lamps`, so the dust can be lit by it.

import * as THREE from 'three/webgpu'
import { air, type Lamp } from '../render/air'
import { daylight } from '../render/DayCycle'
import { quality } from '../render/quality'
import { softEdge } from '../render/soft'

const { uniform, uv, float, length, smoothstep, positionGeometry, normalView, positionViewDirection, abs, dot, pow, clamp, color } = THREE.TSL

const BEAM_LENGTH = 17
/** The beam's radius at its far end, per metre of length. */
const BEAM_SPREAD = 0.3
/** How far the lamps aim below level (rad). */
const DOWN = 0.1
/** The spot lamp's intensity at full night. */
const LIGHT = 55

/** Every lens's brightness: the day cycle's lamps, shared. */
const glow = uniform(0)

let shared: { beam: THREE.BufferGeometry; head: THREE.SpriteNodeMaterial; tail: THREE.SpriteNodeMaterial } | null = null

function parts() {
    if (shared) return shared
    const beam = new THREE.ConeGeometry(BEAM_LENGTH * BEAM_SPREAD, BEAM_LENGTH, 20, 1, true)
    beam.translate(0, -BEAM_LENGTH / 2, 0)
    // Apex at the lamp, opening along +X (the car's forward), aimed a little down
    beam.rotateZ(Math.PI / 2 - DOWN)
    const flare = (tint: string, power: number) => {
        const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
        const d = length(uv().sub(0.5)).mul(2)
        material.colorNode = color(tint).mul(power)
        material.opacityNode = pow(smoothstep(1, 0, d), 2.2).mul(glow)
        return material
    }
    shared = { beam, head: flare('#fff1d6', 4), tail: flare('#ff2a14', 2.4) }
    return shared
}

const inverse = new THREE.Matrix4()
const part = new THREE.Matrix4()
const box = new THREE.Box3()
const piece = new THREE.Box3()

export class CarLamps implements Lamp {
    readonly position = new THREE.Vector3()
    readonly direction = new THREE.Vector3()
    strength = 0
    private readonly group = new THREE.Group()
    private readonly light = new THREE.SpotLight('#f3f2ff', 0, 48, 0.6, 0.65, 1.5)
    private readonly beam: THREE.Mesh
    /** How visible the beam is: the dust at the car, and a little for clear night air. */
    private readonly haze = uniform(0)
    private readonly heads: THREE.Sprite[]
    private readonly tails: THREE.Sprite[]
    /** The lamps' place on the car (root space). */
    private readonly front = new THREE.Vector3(1.6, 0.8, 0)

    /** `player`: a driver's own car, whose lamp still lights the road on the Medium tier. */
    constructor(
        private readonly root: THREE.Object3D,
        private readonly player = false,
    ) {
        const { beam, head, tail } = parts()
        const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
        const t = clamp(positionGeometry.x.div(BEAM_LENGTH), 0, 1)
        const along = smoothstep(0, 0.08, t).mul(pow(float(1).sub(t), 1.7))
        // Seen side-on, the middle of the cone is looked through more air than its edges
        const through = pow(abs(dot(normalView, positionViewDirection)), 1.4)
        material.colorNode = color('#fff3df')
        material.opacityNode = along.mul(through).mul(this.haze).mul(softEdge(0.9))
        this.beam = new THREE.Mesh(beam, material)
        this.beam.renderOrder = 12
        this.beam.castShadow = false
        this.beam.frustumCulled = false
        this.heads = [new THREE.Sprite(head), new THREE.Sprite(head)]
        this.tails = [new THREE.Sprite(tail), new THREE.Sprite(tail)]
        for (const sprite of [...this.heads, ...this.tails]) {
            sprite.renderOrder = 13
            this.group.add(sprite)
        }
        this.light.castShadow = false
        this.group.add(this.light, this.light.target, this.beam)
        root.add(this.group)
        this.place()
        air.lamps.add(this)
    }

    /** Put the lamps on this body: its nose and tail, at about bumper height. */
    fit(body: THREE.Object3D): void {
        this.root.updateWorldMatrix(true, true)
        inverse.copy(this.root.matrixWorld).invert()
        box.makeEmpty()
        body.traverse((child) => {
            const mesh = child as THREE.Mesh
            if (!mesh.isMesh || !mesh.geometry) return
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
            piece.copy(mesh.geometry.boundingBox!).applyMatrix4(part.multiplyMatrices(inverse, mesh.matrixWorld))
            box.union(piece)
        })
        if (box.isEmpty()) return
        const height = box.max.y - box.min.y
        const width = box.max.z - box.min.z
        const y = box.min.y + Math.min(height * 0.42, 0.55)
        this.front.set(box.max.x - 0.04, y, 0)
        this.place(box.min.x + 0.04, width)
    }

    private place(back = -1.6, width = 1.8): void {
        const f = this.front
        this.heads.forEach((sprite, i) => {
            sprite.position.set(f.x, f.y, (i ? 1 : -1) * width * 0.33)
            sprite.scale.setScalar(0.75)
        })
        this.tails.forEach((sprite, i) => {
            sprite.position.set(back, f.y + 0.05, (i ? 1 : -1) * width * 0.36)
            sprite.scale.setScalar(0.5)
        })
        this.light.position.copy(f)
        this.light.target.position.set(f.x + 15, f.y - 15 * Math.tan(DOWN), 0)
        this.beam.position.copy(f)
    }

    /** After the car's root has its pose for the frame. */
    update(): void {
        const lamps = daylight.lamps
        glow.value = lamps
        this.strength = lamps
        this.light.intensity = lamps * LIGHT
        const on = lamps > 0.02
        // The lamp is one of the scene's lights only while lit, and only where the tier lets it light
        // the world (render/quality.ts): at 0 it would still cost every lit pixel (four cars, ~0.2 ms
        // per megapixel). Joining or leaving rebuilds the lit materials, one frame of ~80 ms, at dusk
        // and dawn (or H, or a tier change) only
        const lights = quality.tier.lamps
        this.light.visible = on && (lights === 'all' || (lights === 'player' && this.player))
        this.beam.visible = on
        for (const sprite of [...this.heads, ...this.tails]) sprite.visible = on
        const q = this.root.quaternion
        this.position.copy(this.front).applyQuaternion(q).add(this.root.position)
        this.direction.set(Math.cos(DOWN), -Math.sin(DOWN), 0).applyQuaternion(q)
        if (on) this.haze.value = lamps * (0.05 + Math.min(1.6, air.dustAt(this.position.x, this.position.z) * 40))
    }

    dispose(): void {
        air.lamps.delete(this)
        this.group.removeFromParent()
        ;(this.beam.material as THREE.Material).dispose()
    }
}
