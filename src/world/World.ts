// The map engine's entry point: turns a MapDef into a playable world.
//
//   MapDef (data) ─► Track (spline → road, kerbs, colliders, progress queries)
//                 ─► Terrain (heightfield shared by physics + render, surface map)
//                 ─► Scenery (instanced props, racing furniture, horizon)
//                 ─► Stage environment (sky, fog, sun)
//
// Folio-2025 authors its world in Blender and reads it by naming convention; RCNG starts
// with code-defined maps so a lap can be iterated in seconds. docs/MAP_ENGINE.md covers
// the road from here to Blender/Paper-authored maps.

import * as THREE from 'three/webgpu'
import type { Physics } from '../physics/Physics'
import type { VehiclePhysics } from '../physics/VehiclePhysics'
import type { Stage } from '../render/Stage'
import { Dust, DUST } from './Dust'
import { Scenery } from './map/Scenery'
import { Terrain } from './map/Terrain'
import { Track } from './map/Track'
import type { FlatPad, MapDef } from './map/types'
import { Tent } from './Tent'

export class World {
    readonly group = new THREE.Group()
    readonly track: Track
    readonly terrain: Terrain
    readonly scenery: Scenery
    /** The garage tent, if the map has a paddock. */
    readonly tent: Tent | null = null
    /** ?dust: what the wheels throw up, and the haze it leaves. */
    readonly dust: Dust | null = null
    /** Milliseconds spent building, for the debug panel. */
    readonly buildTime: number

    constructor(readonly def: MapDef, physics: Physics, stage: Stage) {
        const started = performance.now()
        this.group.name = `map:${def.id}`
        this.track = new Track(def.track, physics, def.seed)

        // The paddock is placed off the track, so the terrain can be levelled under it
        const paddock = def.paddock ? this.paddockPose(def.paddock.distance, def.paddock.side, def.paddock.offset) : null
        const pads: FlatPad[] = paddock ? [{ x: paddock.position.x, z: paddock.position.z, radius: Tent.radius, blend: 9, height: paddock.position.y }] : []
        this.terrain = new Terrain(def.terrain, this.track, def.seed, physics, pads)
        // ?trail: the trail's meshes ease onto the terrain, so they wait for it
        this.track.dress(this.terrain, physics)
        this.scenery = new Scenery(def, this.track, this.terrain, physics, pads)

        this.group.add(this.terrain.mesh, this.terrain.skirt, this.track.group, this.scenery.group)
        if (paddock) {
            this.tent = new Tent(physics, paddock.position, paddock.yaw)
            this.group.add(this.tent.group)
        }
        if (this.terrain.water) this.group.add(this.terrain.water)
        stage.scene.add(this.group)
        stage.setEnvironment(def.environment)
        if (DUST) this.dust = new Dust(stage, this.terrain)

        // Static world: compute matrices once
        this.group.updateMatrixWorld(true)
        this.group.traverse((object) => {
            object.matrixAutoUpdate = false
        })
        this.buildTime = performance.now() - started
    }

    /**
     * Ground-level pose beside the road: `side` of the direction of travel, `offset` m out
     * from the road edge, yawed to face back toward the road.
     */
    private paddockPose(distance: number, side: -1 | 1, offset: number): { position: THREE.Vector3; yaw: number } {
        const sample = this.track.samples[this.track.indexAt(distance)]
        const position = sample.position.clone().addScaledVector(sample.right, side * (sample.width / 2 + offset))
        position.y = sample.position.y
        const toRoad = sample.right.clone().multiplyScalar(-side)
        return { position, yaw: Math.atan2(-toRoad.z, toRoad.x) }
    }

    /**
     * Gravity for a car this step: the map's `airGravity` while no wheel touches the ground,
     * else normal, so grip, traction and handling stay as tuned and only the jumps float.
     * A long low-g flight also gives a kicker's nose-down spin (the front leaves the lip while
     * the rear still climbs) time to grow into a nose-first landing, so in the air the chassis'
     * spin is damped too: the car holds about the attitude it took off with.
     */
    airborne(vehicle: VehiclePhysics): void {
        const air = this.def.airGravity
        if (air === undefined || air === 1) return
        const flying = vehicle.wheelsInContact === 0
        const scale = flying ? air : 1
        if (vehicle.body.gravityScale() !== scale) {
            vehicle.body.setGravityScale(scale, true)
            vehicle.body.setAngularDamping(flying ? World.airSpinDamping : World.groundSpinDamping)
        }
    }

    /** Chassis angular damping in the air on low-g maps, and on the ground (VehiclePhysics' own). */
    static airSpinDamping = 3
    static readonly groundSpinDamping = 0.1

    /** Grid slot behind the start line (0 = pole). */
    gridPose(slot = 0): { position: THREE.Vector3; yaw: number } {
        const row = Math.floor(slot / 2)
        const side = slot % 2 ? 1 : -1
        return this.track.poseAt(this.track.length - 9 - row * 8, side * 2.4 * (slot > 0 ? 1 : 0))
    }
}
