// Syncs the rendered car to the physics. Adapted from folio-2025's VisualVehicle (Bruno Simon, MIT).
//
// Hierarchy per wheel:  container (kingpin: travel + arm arc + steering)
//                         ├ knuckle (rig part: upright, hub, brake — steers, doesn't spin)
//                         └ hub (offset from the kingpin out to the wheel centre)
//                             └ spinner (roll around the axle, Z)
//                                 └ mount (rotated π on the left side so the rim faces out)
//                                     └ tire model
//
// Physics wheels are raycasts that may extend far beyond what a real linkage allows
// (e.g. mid-air). The visual wheel is clamped to the rig's travel budget so it always
// stays attached to its arms.
//
// The engine bay: the body's `<id>_hood` node is an empty pivot on the hinge (its mesh is a
// child, so the optimiser's quantised TRS lives there); opening turns the pivot about its
// local z. The fitted engine, turbo and plumbing ride in a PartsVisual mount on the root,
// and the turbo's exhaust tips sit on the tail. A turbo charge burns out of those tips
// (TurboFx), and behind the player's car vortex trails peel off the body while it's boosted.

import * as THREE from 'three/webgpu'
import { clamp } from '../core/maths'
import type { Ticker } from '../core/Ticker'
import type { EngineBuild } from '../data/engines'
import type { TurboSpec } from '../data/parts'
import type { VehicleControls, VehiclePhysics } from '../physics/VehiclePhysics'
import { TIME } from '../render/DayCycle'
import { CarLamps } from './CarLamps'
import { PartsVisual } from './PartsVisual'
import { SuspensionRig } from './SuspensionRig'
import { TurboFlame, TurboWake } from './TurboFx'

interface VisualWheel {
    container: THREE.Group
    hub: THREE.Group
    spinner: THREE.Group
    mount: THREE.Group
    /** Smoothed vertical travel from rest (+ = bump). */
    travel: number
}

const kingpin = new THREE.Vector3()
const travel = new THREE.Vector3()
/** Extra spin (rad per scaled second) of a driven wheel at full slip and full throttle. */
const WHEELSPIN = 22

/** The body's palette material: its first textured one (after Livery swapped in its copy). */
function paletteMaterial(body: THREE.Object3D): THREE.Material | null {
    let found: THREE.Material | null = null
    body.traverse((child) => {
        const material = (child as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
        if (!found && (child as THREE.Mesh).isMesh && material && !Array.isArray(material) && material.map) found = material
    })
    return found
}

export class VehicleVisual {
    readonly root = new THREE.Group()
    private body: THREE.Object3D | null = null
    private rig: SuspensionRig | null = null
    private readonly wheels: VisualWheel[] = []
    private steering = 0
    private hood: THREE.Object3D | null = null
    private hoodAngle = 0
    private hoodTarget = 0
    private parts: PartsVisual | null = null
    private readonly flame: TurboFlame
    private readonly wake: TurboWake | null
    /** With the day cycle: headlights, lenses and a beam (every car), on as the light goes. */
    private readonly lamps: CarLamps | null = null
    /** What a blink has hidden (`blink`). */
    private hidden: THREE.Object3D[] = []

    /**
     * Show or hide the car for a blink, its lamps left on. Hiding `root` would take its headlight out of
     * the scene's lights, and every change of those rebuilds every lit material (50–70 ms): a car coming
     * back from a wreck at night, blinking nine times a second, held the whole game at 15 fps.
     */
    blink(shown: boolean): void {
        if (shown) {
            for (const part of this.hidden) part.visible = true
            this.hidden.length = 0
        } else if (!this.hidden.length) {
            this.hidden = this.root.children.filter((part) => part.visible && part !== this.lamps?.group)
            for (const part of this.hidden) part.visible = false
        }
    }

    /** `wake`: vortex trails behind it while boosted; `player`: a driver's own car (both the player's). */
    constructor(scene: THREE.Scene, private readonly vehicle: VehiclePhysics, options: { wake?: boolean; player?: boolean } = {}) {
        this.root.name = 'vehicle'
        scene.add(this.root)
        this.flame = new TurboFlame(vehicle)
        this.root.add(this.flame.group)
        this.wake = options.wake ? new TurboWake(vehicle) : null
        if (TIME) this.lamps = new CarLamps(this.root, options.player)
        if (this.wake) scene.add(this.wake.mesh)

        vehicle.wheels.forEach((wheel) => {
            const container = new THREE.Group()
            const hub = new THREE.Group()
            const spinner = new THREE.Group()
            const mount = new THREE.Group()
            if (wheel.basePosition.z < 0) mount.rotation.y = Math.PI
            container.position.copy(wheel.basePosition)
            container.position.y = vehicle.spec.wheels.visual.restY
            container.add(hub)
            hub.add(spinner)
            spinner.add(mount)
            this.root.add(container)
            this.wheels.push({ container, hub, spinner, mount, travel: 0 })
        })
    }

    setBody(object: THREE.Object3D): void {
        if (this.body) this.root.remove(this.body)
        for (const wheel of this.wheels) wheel.container.children.filter((child) => child !== wheel.hub).forEach((child) => child.removeFromParent())

        this.body = object
        this.root.add(object)
        this.wake?.fit(object)
        this.rig = SuspensionRig.from(object)
        this.lamps?.fit(object)
        this.hood = object.getObjectByName(`${this.vehicle.spec.id}_hood`) ?? null
        if (this.hood) this.hood.rotation.z = this.hoodAngle

        // Knuckles ride in the wheel containers so they follow travel and steering.
        this.rig?.corners.forEach((corner, index) => {
            const wheel = this.wheels[index]
            wheel.container.add(corner.knuckle)
            corner.knuckle.position.set(0, 0, 0)
            wheel.hub.position.z = this.vehicle.wheels[index].basePosition.z - corner.kingpin.z
        })
        if (!this.rig) for (const wheel of this.wheels) wheel.hub.position.set(0, 0, 0)
        this.paintTires()
    }

    /** Bolt the engine and turbo into the bay (`library`: this car's engines.glb scene). */
    setParts(library: THREE.Object3D, engine: EngineBuild, turbo: TurboSpec, cover: string): void {
        if (!this.vehicle.spec.bay) return
        if (!this.parts) {
            this.parts = new PartsVisual(library, this.vehicle.spec)
            this.root.add(this.parts.mount, this.parts.tips)
        }
        this.parts.set(engine, turbo, cover)
    }

    /** Open or close the hood (engine lid); it swings there over half a second or so. */
    setHoodOpen(open: boolean): void {
        this.hoodTarget = open ? (this.vehicle.spec.bay?.hoodOpen ?? 0) : 0
    }

    dispose(): void {
        this.lamps?.dispose()
        this.flame.dispose()
        this.wake?.dispose()
        this.root.removeFromParent()
    }

    /**
     * Each wheel gets its own clone; geometry stays shared. Tyres are palette-textured with
     * the same cell order as the body, so they wear the car's own palette material (the
     * livery's copy): the 'bead' ring is gold on Safari 02 and plain rim on Buggy 01.
     */
    setTire(model: THREE.Object3D): void {
        for (const wheel of this.wheels) {
            wheel.mount.clear()
            wheel.mount.add(model.clone(true))
        }
        this.paintTires()
    }

    private paintTires(): void {
        const palette = this.body ? paletteMaterial(this.body) : null
        if (!palette) return
        for (const wheel of this.wheels) {
            wheel.mount.traverse((child) => {
                const mesh = child as THREE.Mesh
                if (mesh.isMesh && (mesh.material as THREE.MeshStandardMaterial).map) mesh.material = palette
            })
        }
    }

    update(controls: VehicleControls, ticker: Ticker): void {
        const vehicle = this.vehicle
        const travelSpec = vehicle.spec.wheels.visual
        this.root.position.copy(vehicle.position)
        this.root.quaternion.copy(vehicle.quaternion)
        this.lamps?.update()

        // Steering eases toward the physics' angle (folio eased toward the input): in a slide the
        // fronts visibly self-steer toward the way the car is going (data/drift.ts)
        const targetSteering = vehicle.steerAngle
        this.steering += (targetSteering - this.steering) * Math.min(1, ticker.deltaScaled * 16)
        this.rig?.setSteering(this.steering)

        // Hood: a quick, softly landing swing
        if (this.hood && this.hoodAngle !== this.hoodTarget) {
            const delta = this.hoodTarget - this.hoodAngle
            this.hoodAngle = Math.abs(delta) < 1e-3 ? this.hoodTarget : this.hoodAngle + delta * Math.min(1, ticker.deltaScaled * 7)
            this.hood.rotation.z = this.hoodAngle
        }
        this.parts?.update(ticker.deltaScaled, Math.max(controls.accelerating, controls.boosting))
        this.flame.update(ticker.delta)
        this.wake?.update(ticker.delta, travel.copy(vehicle.velocity).divideScalar(Math.max(ticker.delta, 1e-4)))

        // Roll by the distance travelled this frame; wheels lock while braking in place. A driven
        // wheel that can't hold its pull spins on past that (the 2H pair in sand, say).
        const travelled = vehicle.velocity.dot(vehicle.forward)
        const locked = controls.braking > 0 && controls.accelerating === 0
        const roll = locked ? 0 : travelled / vehicle.tire.radius
        const smoothing = Math.min(1, 25 * ticker.deltaScaled)
        const wheelspin = vehicle.throttle * WHEELSPIN * ticker.deltaScaled

        this.wheels.forEach((visual, index) => {
            const wheel = vehicle.wheels[index]
            const steer = index < 2 ? this.steering : 0
            visual.spinner.rotation.z -= roll + (wheel.driven ? wheel.slip * wheelspin : 0)

            const physicsTravel = wheel.basePosition.y - wheel.suspensionLength - travelSpec.restY
            const target = clamp(physicsTravel, -travelSpec.droop, travelSpec.bump)
            visual.travel += (target - visual.travel) * smoothing

            if (this.rig) {
                this.rig.solve(index, visual.travel, steer, kingpin)
                visual.container.position.copy(kingpin)
            } else {
                visual.container.position.set(wheel.basePosition.x, travelSpec.restY + visual.travel, wheel.basePosition.z)
            }
            visual.container.rotation.y = steer
        })
    }
}
