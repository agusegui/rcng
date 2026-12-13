// Drive modes: every car has a transfer case, and the driver shifts it on the move (X / R3).
//
//   2H  Normal    High range, and only the car's own axle is driven: the rear, or the front on
//                 the transverse cars (Hatch 05, Ridge 06). The gearing is tall, so the engine turns
//                 slowly for its speed. This is the quick, smooth mode for firm ground. On loose
//                 ground two tyres do all the pulling, and a tyre that spins loses grip sideways too.
//   4L  4x4 Low   Low range, all four wheels driven, centre locked. The gearing is short: strong
//                 pull at crawling speed for climbs, sand and mud. The engine reaches its limiter
//                 early, though, and on grippy ground the locked centre binds in turns.
//
// Two things decide which mode wins where, and both run through the parts already fitted
// (VehiclePhysics):
// - Lugging (the engine). In 2H the engine turns slowly at crawling speed, below its torque, and
//   pulls only about half its force from a standstill. A steep climb taken slowly in 2H bogs
//   down. 4L spins the engine `ratio` times faster, so it pulls nearly fully from walking pace.
//   How deep the lug goes depends on the engine's character (Nm per hp): the truck V8 pulls from
//   idle, while the rotary and race cams need revs. The limiter sits at the engine's redline
//   over `ratio`, so an engine with more top end runs faster in 4L too. Coasting in 4L brings
//   engine braking, which grows with the block's torque, and down a hill the limiter holds the
//   car: hill descent.
// - Traction (the tyres). Each driven tyre can carry `traction` × its hold (surface grip ×
//   tyre grip) × its share of the car's weight, counted in what one wheel of the old all-wheel
//   drive carried. In 2H two tyres carry double, so on sand and mud they spin, and a spinning
//   tyre loses side grip as well. The tyre decides how long 2H holds: Mud-Terrains keep 2H in
//   the ford longer than Streets, Sand Paddles keep it on the wash, and a big-block's torque
//   spins two tyres off the line on anything looser than tarmac. In 4L, grippy rubber on grippy ground binds the
//   locked centre (`bind`): Streets on tarmac scrub and push wide, Sand Paddles barely notice.
//
// Once rolling on tarmac, 2H drives as the old all-wheel tuning did: two tyres can hold the
// stock pull there, and the turbo's extra shove isn't traction-limited (it stays the arcade
// burst it was tuned as).

import { clamp, lerp } from '../core/maths'
import type { EngineTune } from './engines'

export type DriveMode = 'high' | 'low'
/** The axle 2H drives. */
export type DrivenAxle = 'rear' | 'front'

export interface DriveModeSpec {
    id: DriveMode
    /** The badge on the HUD. */
    code: string
    name: string
    tagline: string
    /** All four wheels driven (centre locked), or only the car's own axle. */
    allWheel: boolean
    /**
     * Engine revs per road speed, relative to 2H (the transfer case's reduction). The engine
     * curve and the tach read speed × ratio, and the limiter cuts in at redline speed ÷ ratio.
     */
    ratio: number
    /** Pull multiplier: the reduction's torque, held to what four tyres can carry. */
    force: number
    /** Coasting brake, as a multiple of the car's idle brake: engine braking through the gears. */
    engineBrake: number
    /** Brake (the car's brake units) once the engine is pushed past its redline. */
    overRev: number
    /** 0..1: how hard the locked centre binds on grippy ground. 0 = an open centre. */
    bind: number
    /** Seconds the drive is cut while the transfer case shifts into this mode (real time). */
    shift: number
}

export const driveModes: Record<DriveMode, DriveModeSpec> = {
    high: {
        id: 'high',
        code: '2H',
        name: 'Normal',
        tagline: 'High range, two wheels driven. Quick and smooth on firm ground.',
        allWheel: false,
        ratio: 1,
        force: 1,
        engineBrake: 1,
        overRev: 0,
        bind: 0,
        shift: 0.3,
    },
    low: {
        id: 'low',
        code: '4L',
        name: '4x4 Low',
        tagline: 'Low range, all four driven. Climbs, sand and mud; slow everywhere else.',
        allWheel: true,
        ratio: 2.4,
        force: 1.6,
        engineBrake: 1.6,
        overRev: 0.08,
        bind: 1,
        shift: 0.5,
    },
}

export const otherMode = (mode: DriveMode): DriveMode => (mode === 'high' ? 'low' : 'high')

/**
 * The gearbox the tach and the engine's sound run through. It changes nothing in the pull: the
 * drive is one smooth curve over road speed, tuned and raced as it is. An engine that only rose
 * with speed sounded flat, though, so the revs climb and drop through gears, shifted for you:
 * late under full throttle, early once the car stops gaining speed, down as it slows, and kicked
 * down for a corner exit. Ratios are relative to the range's road revs (speed against its
 * redline speed). 2H's top is an overdrive, so the engine settles mid-range at speed and a turbo
 * charge pushes it up; 4L's top gear meets the limiter.
 */
export const gearbox = {
    ratios: { high: [2.6, 1.75, 1.3, 1.02, 0.82], low: [1.6, 1.25, 1] } as Record<DriveMode, number[]>,
    /** Upshift above these revs: light throttle .. full. */
    up: [0.6, 0.88] as [number, number],
    /** Downshift below these revs. */
    down: 0.36,
    /** Full throttle below these revs: kick down, if the lower gear stays under `kickTo`. */
    kick: 0.45,
    kickTo: 0.8,
    /** No longer gaining speed (`gaining`, speed units per second): upshift if the next gear still turns over `cruise`. */
    cruise: 0.55,
    gaining: 0.6,
    /** Seconds in a gear before the next upshift or downshift, and an upshift's throttle dip (a downshift blips instead). */
    holdUp: 0.25,
    holdDown: 0.45,
    shift: 0.16,
}

/**
 * Where the revs run out, relative to the car: in 2H the engine reaches its redline at the
 * car's top speed on boost (× the engine's top end). The tach reads speed against it.
 */
export const redlineSpeed = (topSpeedBoost: number, engineTop: number) => topSpeedBoost * engineTop

/**
 * How much the locked centre binds on this ground with this tyre (0..1, before the mode's
 * `bind`): nothing below `from` (surface grip × tyre grip), full at `full`. At full lock a full
 * bind takes `push` of the front tyres' grip (they scrub wide) and `drag` off the limiter speed.
 */
export const bindCurve = { from: 0.7, full: 1.2, push: 0.3, drag: 0.25 }

/**
 * Traction. `capacity`: what a driven tyre can carry, in units of one wheel's share of the stock
 * pull (the old all-wheel drive asked 1 of each), × the tyre's hold on this ground and its share
 * of the load (1 = a quarter of the car's weight). 2H asks 2 of its pair, 4L asks `force` of all
 * four. `plough`: a wheel that isn't driven gets shoved through soft ground and drags (brake ×
 * how far its flow sits below `soft`): the 2H car's other axle in sand and mud, not on hard-pack.
 * In 4L every wheel pulls its own way.
 */
export const traction = { capacity: 2.4, plough: 0.08, soft: 0.85 }

/**
 * Lugging: with the engine barely turning it gives `floor` of its pull (for an engine of
 * `character` Nm per hp; a torquier one more, a peakier one less, within `range`), rising to all of
 * it once it turns at `share` of its band. The clutch lets it run `creep` ahead of the wheels, so
 * from a standstill high range starts at about half its pull, and low range, `ratio` × as fast,
 * at nearly all of it.
 */
export const lug = { floor: 0.2, character: 1.4, range: [0.1, 0.45] as [number, number], share: 0.2, creep: 0.5 }

/** The share of its pull an engine gives at this road speed through a range of this ratio. */
export function lugFactor(engine: EngineTune, speed: number, ratio: number): number {
    const character = engine.hp > 0 ? engine.nm / engine.hp : lug.character
    const floor = clamp((lug.floor * character) / lug.character, lug.range[0], lug.range[1])
    const t = clamp(((speed + lug.creep) * ratio) / (engine.band * lug.share), 0, 1)
    return lerp(floor, 1, t * (2 - t))
}
