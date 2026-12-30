// Adapted from folio-2025's PhysicsVehicle (Bruno Simon, MIT) — see THIRD_PARTY_NOTICES.md
//
// Changes from folio:
// - Decoupled from the Game singleton; tuning comes from a VehicleSpec.
// - Per-wheel grip and drive force depend on the ground surface × the mounted tire
//   (folio only special-cased ice).
// - Parts (data/parts.ts) scale the spec instead of replacing it: the engine shapes force
//   over speed, the turbo spools a boost level, the shocks rescale the springs. Stock
//   parts are the identity, so a stock build is folio's tuning.
// - Boost is rationed: a press lights one turbo charge (a timed burst) out of a few per
//   lap, instead of folio's boost-while-held. Base drive and boost were retuned to match.
// - A transfer case (data/drivetrain.ts). Folio drives all four wheels alike, with no grip limit on
//   the pull. Here 2H drives the car's own axle in high range, and 4L drives all four through a
//   low range with a limiter, engine braking and centre bind. Each driven tyre can only carry so
//   much pull (ground × tyre × its load), and high range lugs at a crawl.
// - Drift (data/drift.ts): past their peak slip the rear tyres let go, the brake held while
//   steering is a handbrake, and in a slide the front wheels self-steer toward the way the car goes.
// - The tach runs through an automatic gearbox (data/drivetrain.ts `gearbox`) for the HUD and the
//   engine's sound; the pull itself stays one smooth curve over road speed.
// - The jump is a level hop (`jump`): a kick through the centre of mass that lets go of the car's
//   spin and flies without drag. Folio's pushed through the springs, level only on its own car.

import * as THREE from 'three/webgpu'
import { clamp, lerp, smallestAngle } from '../core/maths'
import type { Ticker } from '../core/Ticker'
import { drift } from '../data/drift'
import { bindCurve, driveModes, gearbox, lugFactor, otherMode, redlineSpeed, traction, type DriveMode } from '../data/drivetrain'
import { stockTune, type EngineTune } from '../data/engines'
import { shocks, turboCharges, turbos, type ShockSpec, type TurboSpec } from '../data/parts'
import { surfaces, type SurfaceId } from '../data/surfaces'
import type { TireSpec } from '../data/tires'
import type { SuspensionState, VehicleSpec } from '../data/vehicles'
import { CAR_GROUPS, WHEEL_RAY_GROUPS, type Physics, type RigidBody } from './Physics'
import type * as RapierModule from '@dimforge/rapier3d'

export interface VehicleControls {
    /** -1..1, negative = reverse. */
    accelerating: number
    /** -1..1, positive = left (folio convention). */
    steering: number
    braking: number
    /**
     * The brake is a handbrake while steering (Player): the rears let go and the fronts roll
     * (data/drift.ts). Rivals never set it.
     */
    handbrake?: boolean
    /** Clutch in (the start grid): nothing reaches the wheels, and the engine revs freely on the throttle. */
    clutch?: boolean
    /** Boost button (held). A press (0 → 1) lights one turbo charge; holding doesn't add more. */
    boosting: number
    /** Per wheel: [frontRight, frontLeft, backRight, backLeft]. */
    suspensions: SuspensionState[]
}

export interface WheelState {
    /** Chassis-space hard point (+x forward, +z right). */
    basePosition: THREE.Vector3
    inContact: boolean
    contactPoint: THREE.Vector3
    suspensionLength: number
    surface: SurfaceId
    /** Effective friction slip this frame, after surface × tire. */
    grip: number
    /** Effective flow this frame (0..~1.6). */
    flow: number
    /** The engine drives this wheel in the current drive mode. */
    driven: boolean
    /** 0..1: the share of its pull this tyre couldn't hold (wheelspin), smoothed. */
    slip: number
    /** Its share of the car's weight (1 = a quarter; 0 in the air), smoothed. */
    load: number
    /** The road's relief under it (m, ?relief): its mount drops by this much. */
    relief: number
    /** Where the last relief search ended on the track (a sample index; -1 = none yet). */
    reliefHint: number
    /** Whether `relief` was read off the road last step (so its change is the road moving, not a landing). */
    reliefLive: boolean
}

const tmpVector = new THREE.Vector3()

/**
 * How much of the relief's slope reaches the wheel as a push (?relief): 1 would be a rigid wheel
 * on a rigid bump; a tyre swallows some of it.
 */
const RELIEF_SLOPE = 0.6
/**
 * The road's share of the damper (?relief). Rapier's damper reads the chassis' own speed alone, so a
 * ridge running under the wheel never reached it: the shock's softer (rebound) rate × how fast the
 * ground rises there is added, the same both ways so washboard can't jack the car up, and capped so
 * a step in the road is a knock, not a launch.
 */
const RELIEF_DAMPING = 1
const RELIEF_KNOCK = 1.5

/**
 * The most side stiffness a wheel can take. Rapier's ray-cast vehicle works out each wheel's side
 * grip on its own, from the same velocities, so the four overshoot together: past the limit the
 * car's yaw flips every step and never settles, a buzz you see and feel in the pad.
 * - Rolling, the limit is folio's own stiffness, 3 (an All-Terrain on Rally Dampers). Street tyres
 *   (× 1.2) and the Coilovers and Adaptive shocks (× 1.12, × 1.08) went past it and buzzed whenever
 *   the throttle was light; full throttle hid it, using up the tyre's grip.
 * - Stopped, the brake's hold adds to the overshoot and the limit drops to about 2.3: cars on the
 *   grid and the turntable trembled and turned a few degrees in place, even on All-Terrains.
 * Measured on all six cars and four tyres (2026-12-14). Grip itself (frictionSlip) is untouched.
 */
const SIDE_STIFFNESS = { parked: 2, rolling: 3 }
/** Speeds (sim units, ≈ 7 → 22 km/h) over which the parked limit gives way to the rolling one. */
const PARKED_SPEED = [1, 3] as const

/** Folio's drag on the chassis: always on, except through a hop's flight (`jump`). */
const LINEAR_DAMPING = 0.1
/** Physics seconds a hop has to leave the ground before its flight is called off. */
const HOP_RISE = 0.3

export interface FittedParts {
    engine: EngineTune
    turbo: TurboSpec
    shocks: ShockSpec
}

/** A wreck's controls: nothing driven, nothing held. */
const wrecked: VehicleControls = { accelerating: 0, steering: 0, braking: 0, boosting: 0, suspensions: ['low', 'low', 'low', 'low'] }

export const stockParts: FittedParts = { engine: stockTune, turbo: turbos.blower, shocks: shocks.rally }

/**
 * Engine force multiplier: torque off the line, power once wound up. Boggy ground is
 * high load at low revs whatever the speed, so a wheel's `flow` (surface × tire, 1 on
 * tarmac) holds the blend back toward torque: diesels pull through sand and mud, peaky
 * engines only come alive where the wheels roll freely.
 */
export function engineCurve(engine: EngineTune, speed: number, flow = 1): number {
    const t = clamp(speed / engine.band, 0, 1)
    const load = clamp(flow, 0, 1) ** 2
    return lerp(engine.torque, engine.power, t * t * (3 - 2 * t) * load)
}

/**
 * Pitch inertia, from the wheelbase. Folio's cars have an inertia of 1 all round, whatever their size;
 * on a long wheelbase the dampers then turned the body further in one step than they had to stop it,
 * and it shook itself off the ground: the Ridge lifted its driven wheels under power, and on
 * coilovers it hardly moved. A share of mass × (half the wheelbase)² keeps every car and shock settled.
 */
const PITCH_INERTIA = 0.6
/**
 * Wheelies: with the front wheels off the ground, how far the nose stands over the road (sine) where
 * the pull starts to fade and where it's gone, and how far ahead (s) its rise is read. A charge off
 * the line lifts the nose; without this it carried on over the back.
 */
const WHEELIE = { from: 0.06, full: 0.22, lead: 0.12 }
const pitchInertia = (mass: number, halfWheelbase: number) => PITCH_INERTIA * mass * halfWheelbase * halfWheelbase

export class VehiclePhysics {
    readonly body: RigidBody
    readonly controller: RapierModule.DynamicRayCastVehicleController
    readonly wheels: WheelState[] = []
    tire: TireSpec
    parts: FittedParts = stockParts
    /** 0..1 — spooled boost (the turbo's lag and bleed) while a charge burns. Instant with the stock blower. */
    boostLevel = 0
    /** Turbo charges left this lap (turboCharges.perLap when full). */
    charges = turboCharges.perLap
    /** Seconds per charge regained where no lap refills them (the proving grid); 0 = none. */
    chargeRegen = 0
    /** 0..1 toward the next regained charge. */
    regen = 0
    /** Seconds left of the charge burning now (spool included); 0 = none lit. */
    burn = 0
    /** That charge's full length, for the HUD's draining cell. */
    burnLength = 1
    /** The relief's rise and fall under all four wheels this step (m), for the pad's rumble. */
    reliefRate = 0
    /** A press of boost: `true` lit a charge, `false` found none left (HUD flash, sound). */
    onCharge: ((lit: boolean) => void) | null = null
    private boostHeld = false
    /** Engine force multiplier this frame (HUD). */
    engineFactor = 1
    /** Weight carried (armour, arsenal.ts): the engine's force is divided by it. */
    load = 1
    /** Set while wrecked (combat): no drive, brakes off, the hulk rolls where it was thrown. */
    disabled = false

    /** The transfer case (data/drivetrain.ts): 2H, the car's own axle in high range, or 4L. */
    mode: DriveMode = 'high'
    /** Seconds left of a shift: the drive is cut while the transfer case moves. */
    shifting = 0
    /** A shift began; `mode` is the one going in (HUD, clunk). */
    onShift: ((mode: DriveMode) => void) | null = null
    /** Engine speed against its redline, idle ≈ 0.12 .. 1 (the tach). Over 1: pushed past it in 4L. */
    revs = 0
    /**
     * The gear the revs run through (1-based, data/drivetrain.ts gearbox): the tach and the
     * engine's sound only, the pull doesn't change. `gearShift`: seconds left of a shift's
     * throttle dip (an upshift) or blip (a downshift, `gearDown`).
     */
    gear = 1
    gearShift = 0
    gearDown = false
    private gearMode: DriveMode | null = null
    private gearHold = 0
    private gaining = 0
    private lastSpeed = 0
    /** 4L's limiter is cutting the drive. */
    limiting = false
    /** 0..1: how hard the locked centre binds on this ground (4L only; 0 in 2H). */
    bind = 0
    /** The other mode, once the ground has asked for it for a moment (the HUD's hint). */
    advice: DriveMode | null = null
    private adviceTimer = 0
    /** Throttle that reached the wheels this frame (none while shifting or limiting), for visuals. */
    throttle = 0
    /** 0..1: how far the rear tyres have let go (data/drift.ts): HUD, dust, the slide's hiss. */
    slide = 0
    /** The handbrake is on this frame. */
    handbraking = false
    /** Front wheels' steering angle this frame (radians), self-steer included: the visual wheels. */
    steerAngle = 0

    readonly position = new THREE.Vector3()
    readonly quaternion = new THREE.Quaternion()
    readonly velocity = new THREE.Vector3()
    readonly forward = new THREE.Vector3(1, 0, 0)
    readonly upward = new THREE.Vector3(0, 1, 0)
    readonly sideward = new THREE.Vector3(0, 0, 1)
    speed = 0
    forwardSpeed = 0
    goingForward = true
    /** Speed in the chassis' own plane (sim units): travel, without a fall's or a bounce's. */
    private planarSpeed = 0
    upsideDownRatio = 0
    wheelsInContact = 0

    readonly mass: number
    /** A hop (`jump`): rising until the wheels leave the ground (`left` physics seconds at most), then flying until they're back. */
    private hop: { phase: 'rising' | 'flying'; left: number } | null = null
    private flipState = { inAir: false, previousZ: 0, accumulatedZ: 0, previousX: 0, accumulatedX: 0 }
    flips = 0

    constructor(
        readonly physics: Physics,
        readonly spec: VehicleSpec,
        tire: TireSpec,
        spawn: THREE.Vector3,
    ) {
        const { rapier, world } = physics
        this.tire = tire
        this.position.copy(spawn)

        // Chassis
        const bodyDesc = rapier.RigidBodyDesc.dynamic()
            .setTranslation(spawn.x, spawn.y, spawn.z)
            .setCanSleep(false)
            .setLinearDamping(LINEAR_DAMPING)
            .setAngularDamping(0.1)
        this.body = world.createRigidBody(bodyDesc)

        for (const collider of spec.chassis.colliders) {
            let desc = rapier.ColliderDesc.cuboid(...collider.halfExtents)
                .setTranslation(collider.position.x, collider.position.y, collider.position.z)
                .setDensity(0.1)
                .setFriction(spec.chassis.friction)
                .setRestitution(0.15)
                .setCollisionGroups(CAR_GROUPS)
                // Car-on-car knocks are reported (combat: rams); the threshold keeps kerbs and taps out
                .setActiveEvents(physics.rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
                .setContactForceEventThreshold(60)
            if (collider.mass !== undefined) {
                desc = collider.centerOfMass
                    ? desc.setMassProperties(collider.mass, collider.centerOfMass, { x: 1, y: 1, z: pitchInertia(collider.mass, spec.wheels.offset.x) }, { x: 0, y: 0, z: 0, w: 1 })
                    : desc.setMass(collider.mass)
            } else {
                desc = desc.setMass(0)
            }
            world.createCollider(desc, this.body)
        }
        this.mass = this.body.mass()

        // Wheels
        this.controller = world.createVehicleController(this.body)
        const { offset } = spec.wheels
        const corners = [
            new THREE.Vector3(offset.x, offset.y, offset.z), // front right
            new THREE.Vector3(offset.x, offset.y, -offset.z), // front left
            new THREE.Vector3(-offset.x, offset.y, offset.z), // back right
            new THREE.Vector3(-offset.x, offset.y, -offset.z), // back left
        ]
        for (const basePosition of corners) {
            this.controller.addWheel(basePosition, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, spec.wheels.suspensionHeights.low, tire.radius)
            this.wheels.push({
                basePosition,
                inContact: false,
                contactPoint: new THREE.Vector3(),
                suspensionLength: spec.wheels.suspensionHeights.low,
                surface: 'asphalt',
                grip: spec.wheels.frictionSlip,
                flow: 1,
                driven: true,
                slip: 0,
                load: 1,
                relief: 0,
                reliefHint: -1,
                reliefLive: false,
            })
        }
        this.applyWheelSettings()
    }

    setTire(tire: TireSpec): void {
        this.tire = tire
        this.applyWheelSettings()
    }

    setParts(parts: FittedParts): void {
        this.parts = parts
        this.applyWheelSettings()
    }

    /**
     * Shift the transfer case. The drive is cut for the incoming mode's shift time; shifting
     * into 4L at speed is allowed, but the over-revved engine brakes the car down to the
     * limiter. `instant` engages it without a shift (grid restarts, a new car).
     */
    setMode(mode: DriveMode, instant = false): void {
        if (mode === this.mode && !instant) return
        this.mode = mode
        this.shifting = instant ? 0 : driveModes[mode].shift
        this.advice = null
        this.adviceTimer = 0
        if (!instant) this.onShift?.(mode)
    }

    toggleMode(): void {
        this.setMode(otherMode(this.mode))
    }

    /** Road speed at the redline in `mode` (sim units): 4L's limiter; 2H never reaches it off boost. */
    redlineSpeed(mode: DriveMode = this.mode): number {
        return redlineSpeed(this.spec.drive.topSpeedBoost, this.parts.engine.top) / driveModes[mode].ratio
    }

    /** Whether the engine drives wheel `index` in the current mode: the car's own axle in 2H. */
    private isDriven(index: number): boolean {
        if (driveModes[this.mode].allWheel) return true
        const front = index < 2
        return this.spec.drive.axle === 'front' ? front : !front
    }

    /** Steering lock after the engine's weight. */
    get steeringAmplitude(): number {
        return this.spec.drive.steeringAmplitude * this.parts.engine.steer
    }

    /** Push static wheel settings to Rapier (call after editing spec.wheels or swapping tires/parts). */
    applyWheelSettings(): void {
        const settings = this.spec.wheels
        const shock = this.parts.shocks
        this.wheels.forEach((_, index) => {
            this.controller.setWheelRadius(index, this.tire.radius)
            this.controller.setWheelMaxSuspensionForce(index, settings.maxSuspensionForce)
            this.controller.setWheelMaxSuspensionTravel(index, settings.maxSuspensionTravel)
            this.controller.setWheelSideFrictionStiffness(index, settings.sideFrictionStiffness * this.tire.lateral * shock.lateral)
            this.controller.setWheelSuspensionCompression(index, settings.suspensionCompression * shock.compression)
            this.controller.setWheelSuspensionRelaxation(index, settings.suspensionRelaxation * shock.relaxation)
        })
    }

    /** Full again: the lap was completed at the line. A charge burning now keeps burning. */
    refillCharges(): void {
        this.charges = turboCharges.perLap
        this.regen = 0
    }

    /** Back to the grid: full, nothing lit. */
    resetCharges(): void {
        this.refillCharges()
        this.burn = 0
        this.boostLevel = 0
    }

    /**
     * The boost button, edge-triggered: a press lights one charge if one is left and none is
     * burning; a charge lasts the turbo's spool plus the burst, so lag delays it, never shortens
     * it. Where nothing refills at the line, charges trickle back.
     */
    private updateCharges(boosting: number, dt: number): number {
        const pressed = boosting > 0.5 && !this.disabled
        if (pressed && !this.boostHeld && this.burn <= 0) {
            if (this.charges > 0) {
                this.charges--
                this.burn = this.burnLength = this.parts.turbo.spool + turboCharges.burst
                this.onCharge?.(true)
            } else this.onCharge?.(false)
        }
        this.boostHeld = pressed
        if (this.disabled) this.burn = 0
        const lit = this.burn > 0 ? 1 : 0
        this.burn = Math.max(0, this.burn - dt)
        if (this.chargeRegen > 0 && this.charges < turboCharges.perLap) {
            this.regen += dt / this.chargeRegen
            if (this.regen >= 1) {
                this.charges++
                this.regen = 0
            }
        } else this.regen = 0
        return lit
    }

    /** Spool the boost level toward the charge: instant for a blower, laggy for a big single. */
    private spool(boosting: number, dt: number): void {
        const { spool, bleed } = this.parts.turbo
        if (boosting > this.boostLevel) this.boostLevel = spool > 0 ? Math.min(boosting, this.boostLevel + dt / spool) : boosting
        else this.boostLevel = bleed > 0 ? Math.max(boosting, this.boostLevel - dt / bleed) : boosting
    }

    updatePrePhysics(input: VehicleControls, ticker: Ticker): void {
        const { drive, wheels: settings } = this.spec
        const controls = this.disabled ? wrecked : input
        const mode = driveModes[this.mode]
        const { engine, turbo, shocks: shock } = this.parts

        // A shift in progress (or the clutch held in): nothing reaches the wheels
        const inGear = this.shifting <= 0 && !controls.clutch
        this.shifting = Math.max(0, this.shifting - ticker.delta)

        // Brake (folio): idle brake when coasting, reverse brake when changing direction. Coasting
        // in gear also brakes on the engine, firmer in 4L and growing with the block's torque.
        let brake = controls.braking
        const coasting = !controls.braking && Math.abs(controls.accelerating) < 0.1
        if (coasting) brake = drive.idleBrake * (inGear && !this.disabled ? 1 + (mode.engineBrake - 1) * engine.torque : 1)

        let engineAllowed = inGear
        if (this.planarSpeed > 0.5 && ((controls.accelerating > 0 && !this.goingForward) || (controls.accelerating < 0 && this.goingForward))) {
            brake = drive.reverseBrake
            engineAllowed = false
        }

        // 4L's limiter: the pull fades over the last 6 % before the redline speed and is cut at
        // it; past it (shifted down at speed, or rolling downhill) the engine brakes the car. A
        // binding centre scrubs speed off in turns (last frame's bind: the ground changes slowly).
        const redline = this.redlineSpeed('high')
        const steerAmount = Math.abs(controls.steering)
        const limit = mode.ratio > 1 ? (redline / mode.ratio) * (1 - bindCurve.drag * this.bind * steerAmount) : Infinity
        const limited = Number.isFinite(limit)
        const headroom = limited ? clamp((limit - this.speed) / (limit * 0.06), 0, 1) : 1
        const overRev = limited && inGear && !this.disabled ? clamp((this.speed - limit) / (limit * 0.5), 0, 1) : 0
        if (overRev > 0) brake = Math.max(brake, mode.overRev * overRev * engine.torque)
        this.limiting = limited && inGear && engineAllowed && Math.abs(controls.accelerating) > 0.1 && this.speed > limit * 0.95

        // Drift (data/drift.ts), read off the body as the last step left it: the rear axle's slip
        // angle lets the rear tyres go past their peak; the body's slip turns the fronts toward travel
        const linvel = this.body.linvel()
        const angvel = this.body.angvel()
        const along = linvel.x * this.forward.x + linvel.y * this.forward.y + linvel.z * this.forward.z
        const across = linvel.x * this.sideward.x + linvel.y * this.sideward.y + linvel.z * this.sideward.z
        const yawRate = angvel.x * this.upward.x + angvel.y * this.upward.y + angvel.z * this.upward.z
        const rearX = (this.wheels[2].basePosition.x + this.wheels[3].basePosition.x) / 2
        const rearAcross = across - yawRate * rearX
        const rolling = this.goingForward && Math.hypot(along, across) > 1 && !this.disabled
        const rearSlip = rolling ? THREE.MathUtils.radToDeg(Math.abs(Math.atan2(rearAcross, Math.abs(along)))) : 0
        const breakaway = THREE.MathUtils.smoothstep(rearSlip, drift.peak, drift.full)
        this.handbraking = !!controls.handbrake && rolling && this.speed > drift.minSpeed
        const rearDrive = this.isDriven(2) && !this.isDriven(0)
        const kinetic = drift.kinetic - (rearDrive ? drift.power * Math.max(0, controls.accelerating) : 0)
        const rearGrip = this.handbraking ? drift.handbrake : 1 - (1 - kinetic) * breakaway
        // The handbrake doesn't stop the car: everything rolls, as when coasting, but the rears let go
        if (this.handbraking) brake = drive.idleBrake
        this.slide += (Math.max(breakaway, this.handbraking ? 0.6 : 0) - this.slide) * Math.min(1, ticker.delta * 10)
        // Self-steer only against a slide (body slip with the yaw), never in grip cornering
        const bodySlip = rolling ? Math.atan2(across, Math.abs(along)) : 0
        const selfSteer = bodySlip * yawRate > 0 ? drift.selfSteer * bodySlip : 0
        // The catch: a slide still opening is damped before it comes round
        const opening = bodySlip * yawRate > 0 ? THREE.MathUtils.radToDeg(Math.abs(bodySlip) + Math.abs(yawRate) * drift.catch.lead) : 0
        const held = this.wheelsInContact >= 2 ? THREE.MathUtils.smoothstep(opening, drift.catch.from, drift.catch.to) : 0
        if (held > 0) {
            // About the car's up axis, where its inertia is 1
            const damping = -yawRate * (1 - Math.exp(-drift.catch.rate * held * ticker.deltaScaled))
            this.body.applyTorqueImpulse({ x: this.upward.x * damping, y: this.upward.y * damping, z: this.upward.z * damping }, true)
        }
        const reach = this.steeringAmplitude * drift.lock
        const steer = clamp(controls.steering * this.steeringAmplitude - selfSteer, -reach, reach)
        this.steerAngle = steer
        this.controller.setWheelSteering(0, steer)
        this.controller.setWheelSteering(1, steer)

        this.spool(this.updateCharges(controls.boosting, ticker.delta), ticker.delta)
        const boost = this.boostLevel
        const baseTopSpeed = lerp(drive.topSpeed * engine.top, drive.topSpeedBoost, boost)
        const boostForce = (1 + boost * drive.boostMultiplier * turbo.gain) * drive.engineForceAmplitude
        let engineSum = 0
        // Rapier's ray-cast vehicle turns engine force into an impulse of force × its own step, and
        // folio scales the force by the frame's deltaScaled too. Its step is clamped to 1/60 s, so up
        // to 60 Hz that is a constant push per second, but above 60 Hz the two shrink together: a
        // 120 Hz screen got half the engine. Normalised to folio's 60 Hz reference (same at ≤ 60 Hz).
        const vehicleStep = Math.min(1 / 60, ticker.deltaAverage)
        const driveStep = (ticker.scale / 60) * (ticker.delta / vehicleStep)

        // The engine's pull is shared by the driven wheels: two carry double each in 2H
        let drivenCount = 0
        let loadSum = 0
        this.wheels.forEach((wheel, index) => {
            wheel.driven = this.isDriven(index)
            if (wheel.driven) drivenCount++
            if (wheel.inContact) loadSum += this.controller.wheelSuspensionForce(index) ?? 0
        })
        const share = this.wheels.length / Math.max(drivenCount, 1)
        const wheelie = this.wheelieHold(angvel)
        const throttle = Math.abs(controls.accelerating)
        let bindSum = 0
        let spin = 0
        this.throttle = engineAllowed && headroom > 0 ? controls.accelerating : 0

        // The engine turns at road speed × the range's ratio; slow in high range, it lugs
        const engineSpeed = this.speed * mode.ratio
        const lugged = lugFactor(engine, this.speed, mode.ratio)
        const sideLimit = lerp(SIDE_STIFFNESS.parked, SIDE_STIFFNESS.rolling, THREE.MathUtils.smoothstep(this.speed, ...PARKED_SPEED))

        this.reliefRate = 0
        this.wheels.forEach((wheel, index) => {
            // Surface under this wheel × mounted tire
            wheel.surface = this.physics.surfaceAt(this.controller.wheelGroundObject(index), wheel.contactPoint)
            const surface = surfaces[wheel.surface]
            const hold = surface.grip * this.tire.grip[wheel.surface]
            wheel.flow = surface.flow * this.tire.flow[wheel.surface]
            const flow = Math.min(wheel.flow, 1.15)

            // A locked centre on ground that won't let the tyres slip: turning, the fronts scrub
            // and push wide (and the limiter above drags)
            const bind = wheel.inContact ? mode.bind * clamp((hold - bindCurve.from) / (bindCurve.full - bindCurve.from), 0, 1) : 0
            bindSum += bind
            wheel.grip = settings.frictionSlip * hold * (index < 2 ? 1 - bindCurve.push * bind * steerAmount : rearGrip)

            // Its share of the car's weight (Rapier's suspension force, relative to the others')
            const load = wheel.inContact && loadSum > 0 ? (this.wheels.length * (this.controller.wheelSuspensionForce(index) ?? 0)) / loadSum : 0
            wheel.load += (load - wheel.load) * Math.min(1, ticker.delta * 15)

            // Engine (folio's soft top speed), scaled by how freely this wheel rolls here. The
            // curve reads the engine's own speed, and lugs below it in high range.
            const topSpeed = baseTopSpeed * flow
            const overflowSpeed = Math.max(0, this.speed - topSpeed)
            const curve = engineCurve(engine, engineSpeed, wheel.flow) * lugged
            engineSum += curve

            // Traction: what this tyre is asked to carry against what it can (boost aside); the
            // rest spins away, and a spinning tyre lets go sideways too
            const ask = wheel.driven && engineAllowed ? (share * mode.force * curve * throttle) / (1 + overflowSpeed) : 0
            const capacity = traction.capacity * hold * wheel.load
            const held = ask > capacity ? capacity / ask : 1
            const slip = wheel.inContact ? 1 - held : 0
            if (wheel.driven) spin = Math.max(spin, slip)
            wheel.slip += (slip - wheel.slip) * Math.min(1, ticker.delta * 12)

            const pull = controls.accelerating * boostForce * curve * mode.force * share * held * headroom * wheelie
            const engineForce = wheel.driven && engineAllowed ? (pull / (1 + overflowSpeed) / this.load) * driveStep * flow : 0
            const sideGrip = (1 - 0.4 * slip) * (index >= 2 && this.handbraking ? drift.handbrake : 1)
            const side = settings.sideFrictionStiffness * this.tire.lateral * shock.lateral * sideGrip

            // Rapier ignores brake while engine force is applied, so bog-down drag only acts when coasting,
            // and on an undriven wheel being shoved through soft ground (2H's other axle)
            const plough = !wheel.driven && wheel.inContact && engineAllowed ? Math.max(0, traction.soft - flow) * traction.plough : 0
            const drag = coasting ? (1 - Math.min(flow, 1)) * drive.coastDrag : plough
            const wheelBrake = (brake + drag) * drive.brakeAmplitude * ticker.deltaScaled

            // The road's relief (?relief, world/map/relief.ts): the mount drops by the height under
            // the wheel, so spring and damper meet the bump; the slope under it pushes the wheel
            if (!this.physics.relief && wheel.relief) {
                // Relief switched off: the mount back where it belongs
                wheel.relief = 0
                this.controller.setWheelChassisConnectionPointCs(index, wheel.basePosition)
            } else if (this.physics.relief) {
                const relief = wheel.inContact ? this.physics.reliefAt(this.controller.wheelGroundObject(index), wheel.contactPoint, wheel) : null
                const height = relief?.height ?? 0
                const rise = relief && wheel.reliefLive ? (height - wheel.relief) / Math.max(ticker.deltaScaled, 1e-4) : 0
                this.reliefRate += Math.abs(height - wheel.relief)
                wheel.relief = height
                wheel.reliefLive = !!relief
                const base = wheel.basePosition
                this.controller.setWheelChassisConnectionPointCs(index, { x: base.x, y: base.y - height, z: base.z })
                if (relief) {
                    const force = this.controller.wheelSuspensionForce(index) ?? 0
                    const static_ = (this.mass * 9.81) / this.wheels.length
                    const damper = settings.suspensionRelaxation * shock.relaxation * RELIEF_DAMPING * rise * this.mass
                    const knock = clamp(damper, -force, RELIEF_KNOCK * static_) * vehicleStep
                    const push = -force * RELIEF_SLOPE * vehicleStep
                    const normal = this.controller.wheelContactNormal(index) ?? { x: 0, y: 1, z: 0 }
                    this.body.applyImpulseAtPoint(
                        { x: relief.slopeX * push + normal.x * knock, y: normal.y * knock, z: relief.slopeZ * push + normal.z * knock },
                        wheel.contactPoint,
                        true,
                    )
                }
            }

            const suspension = controls.suspensions[index] ?? 'low'
            this.controller.setWheelEngineForce(index, engineForce)
            this.controller.setWheelBrake(index, wheelBrake)
            this.controller.setWheelFrictionSlip(index, wheel.grip)
            this.controller.setWheelSideFrictionStiffness(index, Math.min(side, sideLimit))
            this.controller.setWheelSuspensionRestLength(index, settings.suspensionHeights[suspension] + shock.restLength)
            this.controller.setWheelSuspensionStiffness(index, settings.suspensionStiffness[suspension] * shock.stiffness)
        })

        this.engineFactor = engineSum / this.wheels.length
        this.bind = bindSum / this.wheels.length
        this.controller.updateVehicle(vehicleStep, undefined, WHEEL_RAY_GROUPS)

        // The tach: road speed through the range and the gear, flaring when the driven wheels spin,
        // and held over idle by a slipping clutch at a crawl (more in first, pulling away); clutch in
        // while the transfer case shifts, so it free-revs. Only 4L's top gear reaches the limiter;
        // anywhere else the needle stops just short of the red. With every driven wheel off the
        // ground they spin free: the engine flares on the throttle and winds down off it, then
        // lands back on the road speed.
        const freeWheel = inGear && !this.disabled && this.wheels.every((wheel) => !wheel.driven || !wheel.inContact)
        const ratios = gearbox.ratios[this.mode]
        this.updateGear(engineSpeed / redline, throttle, inGear && !freeWheel && !this.disabled, ticker.delta)
        const top = this.gear === ratios.length
        const road = Math.min((engineSpeed / redline) * ratios[this.gear - 1], limited && top ? Infinity : 0.98)
        const clutch = 0.12 + (this.gear === 1 ? 0.3 : 0.12) * throttle
        const revs = !inGear
            ? Math.max(0.12, throttle * (controls.clutch ? 0.8 : 0.55))
            : freeWheel
              ? Math.max(0.12, throttle > 0.1 ? 0.95 * throttle : road * 0.8)
              : Math.max(clutch, road + throttle * spin * Math.max(0, 0.9 - road))
        this.revs += (revs - this.revs) * Math.min(1, ticker.delta * (freeWheel ? 4 : 10))

        this.updateAdvice(inGear ? controls.accelerating : 0, limit, ticker.delta)
    }

    /** The share of the pull left while the car stands on its back wheels (1: the fronts are down, or all four are up). */
    private wheelieHold(angvel: { x: number; y: number; z: number }): number {
        const [right, left, ...rears] = this.wheels
        if (right.inContact || left.inContact || !rears.some((wheel) => wheel.inContact)) return 1
        // Against the road under the back wheels, so a climb or a kicker's lip isn't a wheelie
        const index = rears[0].inContact ? 2 : 3
        const normal = this.controller.wheelContactNormal(index) ?? { x: 0, y: 1, z: 0 }
        const rise = this.forward.x * normal.x + this.forward.y * normal.y + this.forward.z * normal.z
        const rate = angvel.x * this.sideward.x + angvel.y * this.sideward.y + angvel.z * this.sideward.z // + = nose up
        return 1 - THREE.MathUtils.smoothstep(rise + rate * WHEELIE.lead, WHEELIE.from, WHEELIE.full)
    }

    /**
     * The gearbox, shifted for you (data/drivetrain.ts gearbox). `roadRevs`: road speed against
     * the range's redline speed. `engaged`: driving on the ground in gear (no shifts otherwise).
     */
    private updateGear(roadRevs: number, throttle: number, engaged: boolean, dt: number): void {
        const ratios = gearbox.ratios[this.mode]
        const at = (gear: number) => roadRevs * ratios[gear - 1]
        if (this.gearMode !== this.mode) {
            // A new range: the tallest gear that keeps the engine turning
            this.gearMode = this.mode
            this.gear = 1
            for (let gear = ratios.length; gear > 1; gear--) {
                if (at(gear) < gearbox.down + 0.12) continue
                this.gear = gear
                break
            }
        }
        this.gearShift = Math.max(0, this.gearShift - dt)
        this.gearHold += dt
        this.gaining += ((this.speed - this.lastSpeed) / Math.max(dt, 1e-4) - this.gaining) * Math.min(1, dt * 3)
        this.lastSpeed = this.speed
        if (!this.goingForward || this.speed < 0.3) {
            this.gear = 1 // stopped, or reversing
            return
        }
        if (!engaged || this.gearHold < gearbox.holdUp) return
        const revs = at(this.gear)
        const up = lerp(gearbox.up[0], gearbox.up[1], throttle)
        const stalled = this.gaining < gearbox.gaining && this.gear < ratios.length && at(this.gear + 1) > gearbox.cruise
        if (this.gear < ratios.length && ((throttle > 0.1 && (revs > up || stalled)) || revs > 0.97)) this.shiftGear(1)
        else if (this.gear > 1 && this.gearHold > gearbox.holdDown && (revs < gearbox.down || (throttle > 0.9 && revs < gearbox.kick && at(this.gear - 1) < gearbox.kickTo))) this.shiftGear(-1)
    }

    private shiftGear(step: number): void {
        this.gear += step
        this.gearHold = 0
        this.gearShift = step > 0 ? gearbox.shift : gearbox.shift * 0.75
        this.gearDown = step < 0
    }

    /**
     * The HUD's hint, from what the car is doing rather than what it stands on. In 2H, slow and
     * the driven pair spinning, or slow facing up a climb: 4L would pull. In 4L, sitting on the
     * limiter on ground where two tyres could hold the pull: 2H would run away. A Mud-Terrain
     * that holds in the ford never hears it; an All-Terrain that spins does.
     */
    private updateAdvice(accelerating: number, limit: number, dt: number): void {
        let want: DriveMode | null = null
        const grounded = this.wheels.filter((wheel) => wheel.inContact)
        // Pushing forward (reversing out of trouble is no hint); facing uphill counts even rolling back
        if (grounded.length >= 2 && accelerating > 0.5 && !this.disabled && this.shifting <= 0) {
            if (this.mode === 'high') {
                const crawl = this.redlineSpeed('low')
                const driven = grounded.filter((wheel) => wheel.driven)
                const spin = driven.reduce((sum, wheel) => sum + wheel.slip, 0) / Math.max(driven.length, 1)
                if ((spin > 0.25 && this.speed < crawl * 0.8) || (this.forward.y > 0.14 && this.speed < crawl * 0.6)) want = 'low'
            } else if (this.limiting && this.speed > limit * 0.9) {
                // Would two tyres hold the pull here? (2H asks two of each)
                const hold = grounded.reduce((sum, wheel) => sum + surfaces[wheel.surface].grip * this.tire.grip[wheel.surface], 0) / grounded.length
                if (traction.capacity * hold > 2 * 0.75) want = 'high'
            }
        }
        if (want && want !== this.mode) {
            this.adviceTimer += dt
            if (this.adviceTimer > 0.6) this.advice = want
        } else {
            this.adviceTimer = Math.max(0, this.adviceTimer - dt * 2)
            if (this.adviceTimer <= 0) this.advice = null
        }
    }

    updatePostPhysics(ticker: Ticker): void {
        const translation = this.body.translation()
        tmpVector.set(translation.x, translation.y, translation.z)
        this.velocity.copy(tmpVector).sub(this.position)
        this.position.copy(tmpVector)
        this.quaternion.copy(this.body.rotation() as THREE.Quaternion)

        this.forward.set(1, 0, 0).applyQuaternion(this.quaternion)
        this.upward.set(0, 1, 0).applyQuaternion(this.quaternion)
        this.sideward.set(0, 0, 1).applyQuaternion(this.quaternion)

        const dt = Math.max(ticker.deltaScaled, 1e-5)
        this.speed = this.velocity.length() / dt
        this.forwardSpeed = this.velocity.dot(this.forward) / dt
        // The way it's going, read in its own plane: a fall or a bounce along its up axis isn't
        // travel. Read off the whole velocity, a hop's landing at a crawl came down "reversing"
        // (the drop outran the roll): the reverse brake bit and the engine cut as it landed.
        const lift = this.velocity.dot(this.upward) / dt
        this.planarSpeed = Math.sqrt(Math.max(0, this.speed * this.speed - lift * lift))
        if (this.planarSpeed > 0.2) this.goingForward = this.forwardSpeed / this.planarSpeed > 0.5
        this.upsideDownRatio = this.upward.y * -0.5 + 0.5

        let inContact = 0
        this.wheels.forEach((wheel, index) => {
            wheel.inContact = this.controller.wheelIsInContact(index)
            const point = this.controller.wheelContactPoint(index)
            if (point) wheel.contactPoint.set(point.x, point.y, point.z)
            wheel.suspensionLength = this.controller.wheelSuspensionLength(index) ?? wheel.suspensionLength
            if (wheel.inContact) inContact++
        })
        this.wheelsInContact = inContact
        this.trackFlips()

        // Off the ground, a hop lets go of any spin its last steps on it picked up: the springs and
        // the relief's knocks under the last wheels to leave (dirt, sand) turned it up to 26° in the air
        const hop = this.hop
        if (hop?.phase === 'rising') {
            hop.left -= dt
            if (inContact === 0) {
                hop.phase = 'flying'
                this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
            } else if (hop.left <= 0) this.endHop()
        } else if (hop && inContact > 0) this.endHop()
    }

    /** Folio's flip detection: a full barrel roll while airborne, landing on all four. */
    private trackFlips(): void {
        const euler = new THREE.Euler().setFromQuaternion(this.quaternion, 'ZYX')
        const x = new THREE.Euler().setFromQuaternion(this.quaternion, 'XYZ').x
        const state = this.flipState

        if (this.wheelsInContact === 0 && !state.inAir) {
            Object.assign(state, { inAir: true, previousZ: euler.z, accumulatedZ: 0, previousX: x, accumulatedX: 0 })
        }
        if (this.wheelsInContact >= 4) {
            if (state.inAir && Math.abs(state.accumulatedX) < 1 && Math.abs(state.accumulatedZ) > 5) this.flips++
            state.inAir = false
        } else if (state.inAir) {
            state.accumulatedZ += smallestAngle(state.previousZ, euler.z)
            state.previousZ = euler.z
            state.accumulatedX += smallestAngle(state.previousX, x)
            state.previousX = x
        }
    }

    /**
     * Hop: a kick along the chassis up axis through the centre of mass, a quarter of the jump for
     * each wheel in contact (a car on two wheels gets half a jump). The car leaves without its
     * spin and flies without the chassis' drag, so it lands as it left: level, pointing the way
     * it's going, at the speed it had, still driving. Returns false when airborne.
     *
     * Folio's spring-driven jump pushed at each wheel's hard point. That's level only with the
     * centre of mass midway between the axles, as on the Buggy: every other car's sits 7–15 cm
     * fore or aft, and on its unit inertia the push pitched it 40–90° in a hop, a full flip at
     * speed. A turn kept in the air swung the nose off the car's path: a hop at full lock came
     * down 50° sideways and scrubbed off half its speed.
     */
    jump(): boolean {
        if (this.wheelsInContact === 0) return false
        this.body.applyImpulse(this.upward.clone().multiplyScalar((this.mass * this.spec.wheels.jumpVelocity * this.wheelsInContact) / 4), true)
        this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
        this.body.setLinearDamping(0)
        this.hop = { phase: 'rising', left: HOP_RISE }
        return true
    }

    /** The hop's over (landed, or never left the ground): the drag is back. */
    private endHop(): void {
        this.hop = null
        this.body.setLinearDamping(LINEAR_DAMPING)
    }

    /** Folio's unflip: hop + torque that rights the car. */
    unflip(): void {
        const up = new THREE.Vector3(0, 1, 0)
        const sidewardDot = up.dot(this.sideward)
        const forwardDot = up.dot(this.forward)
        const upwardDot = up.dot(this.upward)

        this.body.applyImpulse({ x: 0, y: 5 * this.mass, z: 0 }, true)

        const torque =
            Math.abs(upwardDot) > Math.abs(sidewardDot) && Math.abs(upwardDot) > Math.abs(forwardDot)
                ? new THREE.Vector3(0.8 * this.mass, 0, 0)
                : new THREE.Vector3(sidewardDot * 0.4 * this.mass, 0, -forwardDot * 0.8 * this.mass * pitchInertia(this.mass, this.spec.wheels.offset.x))
        torque.applyQuaternion(this.quaternion)
        this.body.applyTorqueImpulse(torque, true)
    }

    /** Remove the chassis, its colliders and the wheel controller from the world (car swap). */
    dispose(): void {
        this.physics.world.removeVehicleController(this.controller)
        this.physics.world.removeRigidBody(this.body)
    }

    /** Turn the parked car in place (the showroom turntable): heading only, no velocity. */
    setYaw(yaw: number): void {
        this.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), true)
        this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    }

    moveTo(position: THREE.Vector3, yaw = 0): void {
        const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
        this.body.setTranslation(position, true)
        this.body.setRotation(rotation, true)
        this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
        this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
        this.position.copy(position)
        if (this.hop) this.endHop()
        // Its wheels touch nothing until the next step finds the ground here. Their contacts were
        // where the car stood before, and the relief pushes at the contact point: the first step
        // after a respawn pushed there, ~60 m off, and spun the car 7–13 rad/s on the spot.
        for (const wheel of this.wheels) {
            wheel.inContact = false
            wheel.reliefLive = false
        }
        this.wheelsInContact = 0
    }
}
