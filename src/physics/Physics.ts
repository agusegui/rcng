// Adapted from folio-2025 (Bruno Simon, MIT) — see THIRD_PARTY_NOTICES.md

import type * as RapierModule from '@dimforge/rapier3d'
import type { SurfaceId } from '../data/surfaces'
import type { ReliefSample } from '../world/map/relief'

export type Rapier = typeof RapierModule
export type RigidBody = RapierModule.RigidBody
export type Collider = RapierModule.Collider

export interface FixedBoxOptions {
    halfExtents: [number, number, number]
    position: { x: number; y: number; z: number }
    rotation?: { x: number; y: number; z: number; w: number }
    surface?: SurfaceId
    friction?: number
}

/**
 * Rapier interaction groups: membership in the upper 16 bits, filter in the lower 16; two
 * colliders touch when each one's membership is in the other's filter. Static colliders keep
 * the default (every bit), so they meet everything. Dropped bombs only meet static ground:
 * cars drive through them (the bomb decides when it goes off) and wheel rays skip them.
 */
export const GROUP = { static: 0x0001, car: 0x0002, bomb: 0x0004, loose: 0x0008 } as const
export const interactionGroups = (membership: number, filter: number) => ((membership << 16) | filter) >>> 0
export const CAR_GROUPS = interactionGroups(GROUP.car, 0xffff)
export const BOMB_GROUPS = interactionGroups(GROUP.bomb, GROUP.static)
/** Light things a car shoves aside (The Desk's crumpled paper): solid to all but bombs, and no ground to a wheel. */
export const LOOSE_GROUPS = interactionGroups(GROUP.loose, 0xffff & ~GROUP.bomb)
/** Wheel suspension rays: anything but bombs and loose things. */
export const WHEEL_RAY_GROUPS = interactionGroups(GROUP.car, 0xffff & ~(GROUP.bomb | GROUP.loose))
/** Ground probes: static colliders only (no cars, no bombs). */
const GROUND_RAY_GROUPS = interactionGroups(0xffff, GROUP.static)

/** Per-point surface lookup for colliders that cover many surfaces (terrain). */
export type SurfaceSampler = (x: number, z: number) => SurfaceId

/** The road's relief under a point (?relief, world/map/relief.ts); `state` keeps a search hint. */
export type ReliefSampler = (x: number, z: number, state: { reliefHint: number }) => ReliefSample | null

export class Physics {
    readonly world: RapierModule.World
    private readonly eventQueue: RapierModule.EventQueue
    private readonly surfaceByCollider = new Map<number, SurfaceId>()
    private readonly samplerByCollider = new Map<number, SurfaceSampler>()
    private readonly ground: RigidBody
    /** The road's relief (?relief), felt by wheels on the colliders marked with `markRelief`. */
    relief: ReliefSampler | null = null
    private readonly reliefColliders = new Set<number>()

    static async create(): Promise<Physics> {
        // The wasm build initialises itself on import (vite-plugin-wasm).
        const rapier = await import('@dimforge/rapier3d')
        return new Physics(rapier)
    }

    private constructor(readonly rapier: Rapier) {
        this.world = new rapier.World({ x: 0, y: -9.81, z: 0 })
        this.eventQueue = new rapier.EventQueue(true)
        this.ground = this.world.createRigidBody(rapier.RigidBodyDesc.fixed())
    }

    /** Static box on the shared ground body, optionally tagged with a surface type. */
    addFixedBox(options: FixedBoxOptions): Collider {
        let desc = this.rapier.ColliderDesc.cuboid(...options.halfExtents)
            .setTranslation(options.position.x, options.position.y, options.position.z)
            .setFriction(options.friction ?? 0.6)
            .setRestitution(0.15)
        if (options.rotation) desc = desc.setRotation(options.rotation)

        const collider = this.world.createCollider(desc, this.ground)
        if (options.surface) this.surfaceByCollider.set(collider.handle, options.surface)
        return collider
    }

    /** Static triangle mesh (road runs, ramps), tagged with one surface. */
    addTrimesh(vertices: Float32Array, indices: Uint32Array, surface: SurfaceId, friction = 0.6): Collider {
        const desc = this.rapier.ColliderDesc.trimesh(vertices, indices).setFriction(friction).setRestitution(0.1)
        const collider = this.world.createCollider(desc, this.ground)
        this.surfaceByCollider.set(collider.handle, surface)
        return collider
    }

    /**
     * Terrain heightfield centred on the origin. `heights` is (cells+1)² in Rapier's
     * column-major order: index = iz + ix * (cells + 1). Surfaces come from `sampler`.
     */
    addHeightfield(cells: number, heights: Float32Array, size: number, sampler: SurfaceSampler): Collider {
        const desc = this.rapier.ColliderDesc.heightfield(cells, cells, heights, { x: size, y: 1, z: size })
            .setFriction(0.6)
            .setRestitution(0.1)
        const collider = this.world.createCollider(desc, this.ground)
        this.samplerByCollider.set(collider.handle, sampler)
        return collider
    }

    /** Static props: rocks (ball) and trunks/posts (cylinder, y-up). */
    addFixedBall(position: { x: number; y: number; z: number }, radius: number): Collider {
        const desc = this.rapier.ColliderDesc.ball(radius).setTranslation(position.x, position.y, position.z).setFriction(0.5)
        return this.world.createCollider(desc, this.ground)
    }

    addFixedCylinder(position: { x: number; y: number; z: number }, halfHeight: number, radius: number): Collider {
        const desc = this.rapier.ColliderDesc.cylinder(halfHeight, radius).setTranslation(position.x, position.y, position.z).setFriction(0.5)
        return this.world.createCollider(desc, this.ground)
    }

    surfaceOf(collider: Collider | null): SurfaceId {
        if (!collider) return 'asphalt'
        return this.surfaceByCollider.get(collider.handle) ?? 'asphalt'
    }

    /** Surface under a wheel: per-collider tag, or a per-point sample for terrain. */
    surfaceAt(collider: Collider | null, point: { x: number; z: number }): SurfaceId {
        if (!collider) return 'asphalt'
        const sampler = this.samplerByCollider.get(collider.handle)
        if (sampler) return sampler(point.x, point.z)
        return this.surfaceByCollider.get(collider.handle) ?? 'asphalt'
    }

    /** Wheels on this collider feel the road's relief. */
    markRelief(collider: Collider): void {
        this.reliefColliders.add(collider.handle)
    }

    /** The relief under a wheel on `collider`, or null (off the road, or no relief). */
    reliefAt(collider: Collider | null, point: { x: number; z: number }, state: { reliefHint: number }): ReliefSample | null {
        if (!this.relief || !collider || !this.reliefColliders.has(collider.handle)) return null
        return this.relief(point.x, point.z, state)
    }

    step(dt: number): void {
        this.world.timestep = dt
        this.world.step(this.eventQueue)
    }

    /** Height of the static ground below (x, fromY, z), or null if none within `depth`. */
    groundBelow(x: number, z: number, fromY: number, depth = 80): number | null {
        const ray = new this.rapier.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 })
        const hit = this.world.castRay(ray, depth, true, undefined, GROUND_RAY_GROUPS)
        return hit ? fromY - hit.timeOfImpact : null
    }

    /**
     * A drop-in pose clear of the ground: `lift` above whatever is really under it. Track poses
     * sit on the road's centre line, and the terrain can stand higher than that line (a crest, a
     * bank), which put a respawned car inside it, wheels below the surface, unable to drive out.
     */
    clearOfGround(position: { x: number; y: number; z: number }, lift = 1.4): void {
        const ground = this.groundBelow(position.x, position.z, position.y + 30)
        if (ground !== null) position.y = Math.max(position.y, ground + lift)
    }

    /** Contact-force events since the last step (colliders created with CONTACT_FORCE_EVENTS). */
    drainContactForces(callback: (collider1: number, collider2: number, force: number) => void): void {
        this.eventQueue.drainContactForceEvents((event) => callback(event.collider1(), event.collider2(), event.totalForceMagnitude()))
    }
}
