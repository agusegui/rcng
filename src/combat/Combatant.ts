// One car in the fight: its hull, its weapons' state, and the physics and visuals it drives.
// The player's car is rebuilt on a car swap, so the vehicle and visual are re-bound, not owned.

import type * as THREE from 'three/webgpu'
import { maxHull, type Loadout } from '../data/arsenal'
import type { VehicleId } from '../data/vehicles'
import type { VehiclePhysics } from '../physics/VehiclePhysics'
import type { VehicleVisual } from '../vehicle/VehicleVisual'
import type { ArmsVisual } from './ArmsVisual'

/** Seconds a wreck burns before the car is back. */
export const WRECK_TIME = 3.2
/** Seconds of grace after coming back (it blinks; nothing hurts it). */
export const SHIELD_TIME = 2.4

export interface Triggers {
    gun: boolean
    rockets: boolean
    bombs: boolean
}

export class Combatant {
    private static nextId = 1
    readonly id = Combatant.nextId++
    car: VehicleId
    vehicle!: VehiclePhysics
    visual!: VehicleVisual
    arms: ArmsVisual | null = null
    /** The body's own palette material (the livery's copy): darkened while wrecked. */
    paint: THREE.MeshStandardMaterial | null = null
    loadout!: Loadout

    hull = 100
    maxHull = 100
    /** Seconds left as a wreck (0 = driving). */
    wrecked = 0
    /** Seconds of grace left. */
    shield = 0
    /**
     * Took the flag: on its cool-down lap, out of the fight. It holds fire, and nothing targets or
     * hurts it (Combat). Cleared back on the grid.
     */
    retired = false
    /** 1 on a hit, fading: the HUD's flash and the floating bar's blink. */
    hurt = 0
    lastHitBy: Combatant | null = null
    /** What the driver (player or AI) is pulling this frame. */
    readonly intent: Triggers = { gun: false, rockets: false, bombs: false }

    readonly gun = {
        ammo: 0,
        /** Seconds left reloading (0 = ready). */
        reload: 0,
        /** Rounds owed (fractional; the rate accumulates into it). */
        owed: 0,
        /** 0..1 barrel spin (rotary). */
        spin: 0,
        /** The swivel's angle (radians, + = left). */
        yaw: 0,
        barrel: 0,
        target: null as Combatant | null,
        firing: false,
    }
    readonly pods = {
        /** Per tube, in firing order. */
        filled: [] as boolean[],
        rearm: 0,
        cooldown: 0,
        next: 0,
        /** The homing rockets' lock (or, for straight ones, whoever is dead ahead). */
        lock: null as Combatant | null,
        lockTime: 0,
    }
    readonly dropper = { loaded: 0, rearm: 0, cooldown: 0, held: false }

    constructor(
        public name: string,
        car: VehicleId,
        readonly isPlayer: boolean,
        /** Accent for tags and the kill feed. */
        public color: string,
    ) {
        this.car = car
    }

    get alive(): boolean {
        return this.wrecked <= 0
    }

    get position(): THREE.Vector3 {
        return this.vehicle.position
    }

    bind(vehicle: VehiclePhysics, visual: VehicleVisual, arms: ArmsVisual | null, paint: THREE.MeshStandardMaterial | null): void {
        this.vehicle = vehicle
        this.visual = visual
        this.arms = arms
        this.paint = paint
        this.car = vehicle.spec.id
        vehicle.load = this.loadout?.armor.load ?? 1
        arms?.setLoadout(this.loadout)
        arms?.setLoaded(this.pods.filled)
    }

    /** Fit a loadout. Hull keeps its share of the new maximum; ammo is topped up when the weapon changes. */
    setLoadout(loadout: Loadout): void {
        const previous = this.loadout
        const share = this.maxHull > 0 ? this.hull / this.maxHull : 1
        this.loadout = loadout
        this.maxHull = maxHull(this.car, loadout.armor)
        this.hull = this.alive ? Math.max(1, share * this.maxHull) : 0
        if (this.vehicle) this.vehicle.load = loadout.armor.load
        if (!previous || previous.gun !== loadout.gun) this.refillGun()
        if (!previous || previous.rockets !== loadout.rockets) this.refillRockets()
        if (!previous || previous.bombs !== loadout.bombs) this.dropper.loaded = loadout.bombs.ammo
        this.arms?.setLoadout(loadout)
        this.arms?.setLoaded(this.pods.filled)
    }

    private refillGun(): void {
        Object.assign(this.gun, { ammo: this.loadout.gun.magazine, reload: 0, owed: 0, spin: 0 })
    }

    private refillRockets(): void {
        this.pods.filled = Array.from({ length: this.loadout.rockets.ammo }, () => true)
        this.pods.rearm = 0
        this.pods.next = 0
    }

    /** Full hull and ammo (a respawn, a restart). */
    restore(): void {
        this.hull = this.maxHull
        this.wrecked = 0
        this.hurt = 0
        this.lastHitBy = null
        this.refillGun()
        this.refillRockets()
        this.dropper.loaded = this.loadout.bombs.ammo
        this.dropper.rearm = 0
        this.arms?.setLoaded(this.pods.filled)
    }

    get rocketsLoaded(): number {
        return this.pods.filled.reduce((sum, full) => sum + (full ? 1 : 0), 0)
    }
}
