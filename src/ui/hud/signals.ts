// The engine → HUD contract. Each frame the game reads what a driver's car, fight and lap
// expose into one plain DriverSignals object (reused, never reallocated); every instrument
// draws from that and nothing else. The HUD never reaches into VehiclePhysics or Combatant,
// so a pod can be fed by a player, a split-screen guest, or the gallery's fake drivers alike.
//
// Update rate picks the form: per-frame values become needles and lamps, the ~10 Hz ones
// digits, and events go to the message line (see Hud).

import type { Combatant } from '../../combat/Combatant'
import type { Device } from '../../core/Inputs'
import type { DriveMode } from '../../data/drivetrain'
import type { VehicleId } from '../../data/vehicles'
import type { VehiclePhysics } from '../../physics/VehiclePhysics'
import type { CountState } from '../kit/CountWindow'

export type { Device }

export interface ArmSignal {
    count: number
    /** How full the magazine is, or how far its reload / rearm has come (0..1). */
    fill: number
    state: CountState
    /** Rockets only: a homing lock is held. */
    locked: boolean
}

export interface DriverSignals {
    car: VehicleId
    /** 1..4: the player's seat (its colour and number). */
    seat: number
    device: Device
    // Drivetrain, per frame
    /** Engine speed in rpm, and the family's redline. */
    rpm: number
    redline: number
    /** What the driver perceives, km/h. */
    speed: number
    mode: DriveMode
    /** The mode the ground is asking for, if not the current one. */
    advice: DriveMode | null
    shifting: boolean
    /** A driven wheel spinning, or the tail out (not drawn by the race pod). */
    slip: boolean
    // Where the car is and which way it points (horizontal unit vector), for the nav
    x: number
    z: number
    fx: number
    fz: number
    // Turbo
    charges: number
    chargeSlots: number
    /** What's left of the charge burning now (0 = none burning). */
    burn: number
    /** A charge coming back where there's no lap (0..1). */
    regen: number
    // Fight
    hull: number
    shielded: boolean
    alive: boolean
    /** Seconds until a wreck is back on the road. */
    wreckedFor: number
    /** Gun, rockets, bombs, and the pod's fourth slot (nothing fills it yet: always off). */
    arms: [ArmSignal, ArmSignal, ArmSignal, ArmSignal]
    peaceful: boolean
}

const arm = (): ArmSignal => ({ count: 0, fill: 0, state: 'ready', locked: false })

export function createSignals(car: VehicleId, seat = 1): DriverSignals {
    return {
        car,
        seat,
        device: 'keys',
        rpm: 0,
        redline: 6000,
        speed: 0,
        mode: 'high',
        advice: null,
        shifting: false,
        slip: false,
        x: 0,
        z: 0,
        fx: 0,
        fz: 1,
        charges: 0,
        chargeSlots: 3,
        burn: 0,
        regen: 0,
        hull: 1,
        shielded: false,
        alive: true,
        wreckedFor: 0,
        arms: [arm(), arm(), arm(), { ...arm(), state: 'off' }],
        peaceful: false,
    }
}

/** Revs read 0.12 at idle (VehiclePhysics): idle → 800 rpm, 1 → the family's redline. */
export function rpmOf(revs: number, redline: number): number {
    return 800 + ((redline - 800) * (Math.min(revs, 1.08) - 0.12)) / 0.88
}

export interface DriverSource {
    vehicle: VehiclePhysics
    combatant: Combatant
    /** Folio's world runs at this × real time; speed is shown as the player perceives it. */
    timeScale: number
    device: Device
    peaceful: boolean
    chargeSlots: number
}

/** Read one driver's car and fight into `out`. */
export function readDriver(out: DriverSignals, source: DriverSource): DriverSignals {
    const { vehicle, combatant: c } = source
    out.car = c.car
    out.device = source.device
    out.peaceful = source.peaceful

    out.redline = vehicle.parts.engine.redline
    out.rpm = rpmOf(vehicle.revs, out.redline)
    out.speed = Math.abs(vehicle.forwardSpeed) * source.timeScale * 3.6
    out.mode = vehicle.mode
    out.advice = vehicle.advice && vehicle.advice !== vehicle.mode ? vehicle.advice : null
    out.shifting = vehicle.shifting > 0
    out.slip = vehicle.slide > 0.35 || vehicle.wheels.some((wheel) => wheel.inContact && wheel.driven && wheel.slip > 0.3)
    out.x = vehicle.position.x
    out.z = vehicle.position.z
    // The chassis' forward, flattened; a car on its side keeps its last heading
    const flat = Math.hypot(vehicle.forward.x, vehicle.forward.z)
    if (flat > 0.2) {
        out.fx = vehicle.forward.x / flat
        out.fz = vehicle.forward.z / flat
    }

    out.chargeSlots = source.chargeSlots
    out.charges = vehicle.charges
    out.burn = vehicle.burn > 0 ? vehicle.burn / vehicle.burnLength : 0
    out.regen = vehicle.regen

    out.hull = c.hull / Math.max(c.maxHull, 1)
    out.shielded = c.shield > 0
    out.alive = c.alive
    out.wreckedFor = c.wrecked

    const { gun, rockets, bombs } = c.loadout
    const [g, r, b] = out.arms
    const reloading = c.gun.reload > 0
    g.count = c.gun.ammo
    g.state = reloading ? 'reload' : c.gun.ammo <= 0 ? 'empty' : 'ready'
    g.fill = reloading ? 1 - c.gun.reload / gun.reload : c.gun.ammo / gun.magazine
    g.locked = false

    // Rockets and bombs rearm one round at a time: the fill counts the round on its way
    const loaded = c.rocketsLoaded
    r.count = loaded
    r.state = loaded <= 0 ? 'empty' : 'ready'
    r.fill = (loaded + (loaded >= rockets.ammo ? 0 : c.pods.rearm / rockets.rearm)) / rockets.ammo
    r.locked = rockets.homing > 0 && c.alive && !!c.pods.lock && c.pods.lockTime > 0.3

    b.count = c.dropper.loaded
    b.state = c.dropper.loaded <= 0 ? 'empty' : 'ready'
    b.fill = (c.dropper.loaded + (c.dropper.loaded >= bombs.ammo ? 0 : c.dropper.rearm / bombs.rearm)) / bombs.ammo
    b.locked = false

    out.arms[3].state = 'off'
    if (source.peaceful) for (const a of out.arms) a.state = 'off'
    return out
}
