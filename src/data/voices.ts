// Car voices: what audio/car.worklet.ts synthesises for each engine, and how loud everything sits.
// No recordings. The engine is a deep, steady hum under the driving rather than an imitation of
// an exhaust: two imitations (sharp firing pulses, then engine orders with a lope and a burble)
// came out harsh and then flatulent. What's left is the useful part: the revs as a pitch.
//
// - The family sets the hum's note at idle and how far it climbs to the redline (in octaves): the
//   Truck V8 lowest, the rotary highest and widest. Bigger blocks sit a little lower.
// - Cams and intakes add a little warmth (more of the low harmonics).
// - A blower whines with the revs, a turbo hisses with its boost and sighs when the throttle
//   shuts.
//
// The revs are the tach's (VehiclePhysics.revs), through the gearbox it shows
// (data/drivetrain.ts), so the hum glides down through each upshift.

import { families, type BlockId, type CamId, type EngineBuild, type IntakeId } from './engines'
import type { TurboSpec } from './parts'
import type { SurfaceId } from './surfaces'
import type { VehicleId } from './vehicles'

/** Everything the worklet needs to voice one engine. */
export interface VoiceProfile {
    /** The hum's fundamental at idle (Hz). */
    note: number
    /** Octaves it climbs from idle to the redline. */
    span: number
    /** 0..1: more of the low harmonics. */
    warmth: number
    /** Blower whine (0 = no blower). */
    blower: number
    /** Turbo hiss (0 = none). */
    whistle: number
    /** Anti-lag: no blow-off sigh. */
    antilag: boolean
    /** Rpm at the redline (the family's), for the blower's pitch. */
    redline: number
}

/** What the car is doing, sent once a frame. */
export interface VoiceState {
    /** The tach's revs (0.12 idle, 1 redline, a little past it on the limiter). */
    revs: number
    /** Pitch bend: Doppler for a passing rival. */
    bend: number
    /** 0..1 throttle. */
    load: number
    /** Three whines (Hz, gain): gears, blower, turbo. */
    whines: [number, number, number, number, number, number]
    /** Tyre rumble: gain, tone (Hz) and grit clicks per second. */
    road: number
    roadTone: number
    grit: number
    /** The engine overall, after distance. */
    gain: number
    /** −1 left .. 1 right. */
    pan: number
    /** Seconds this state holds before the voice fades (the frames stopped: a hidden tab). */
    hold: number
}

/** Each family's hum: its note at idle (Hz) and its climb (octaves). */
const hums: Record<VehicleId, { note: number; span: number }> = {
    buggy01: { note: 42, span: 1.25 }, // iron and honest
    safari02: { note: 45, span: 1.3 }, // air-cooled
    wedge03: { note: 50, span: 1.45 }, // the rotary wants revs
    trail04: { note: 36, span: 1.2 }, // deep and slow
    hatch05: { note: 47, span: 1.35 }, // eager
    ridge06: { note: 39, span: 1.2 }, // low and gruff
}

/** Bigger blocks sit a little lower. */
const blockSize: Record<BlockId, number> = { b1: 1, b2: 0.94, b3: 0.89 }
const camWarmth: Record<CamId, number> = { street: 0.2, rally: 0.35, race: 0.5 }
const intakeWarmth: Record<IntakeId, number> = { carb: 0, twin: 0.1, stacks: 0.2 }
const whistles: Record<string, number> = { twin: 0.7, single: 1, antilag: 0.85 }

export function voiceProfile(car: VehicleId, engine: EngineBuild, turbo: TurboSpec): VoiceProfile {
    const hum = hums[car]
    return {
        note: hum.note * blockSize[engine.block],
        span: hum.span,
        warmth: Math.min(1, camWarmth[engine.cams] + intakeWarmth[engine.intake]),
        blower: turbo.kind === 'Supercharger' ? 1 : 0,
        whistle: whistles[turbo.id] ?? 0,
        antilag: turbo.id === 'antilag',
        redline: families[car].redline,
    }
}

/** The tyres on each ground: rumble gain, its tone (Hz) and grit clicks per second at speed. */
export const roadVoices: Record<SurfaceId, { gain: number; tone: number; grit: number }> = {
    asphalt: { gain: 0.6, tone: 260, grit: 0 },
    dirt: { gain: 1, tone: 600, grit: 40 },
    sand: { gain: 0.7, tone: 1100, grit: 8 },
    mud: { gain: 0.9, tone: 190, grit: 6 },
    snow: { gain: 0.8, tone: 800, grit: 60 },
    ice: { gain: 0.25, tone: 420, grit: 0 },
}

/** Levels (into the Sfx master) and how rivals carry. Tunable live in ?debug → Sound. */
export const mix = {
    engine: 1, // the player's hum (a steady bass, set to sit far under everything else; 0 = off)
    reverb: 0.5, // the engine's hall, after the dry hum
    garage: 0.55, // × in the paddock: idling on the deck
    rivals: 0.75, // × a rival's, right beside you
    hearing: 14, // m: a rival this far off is at half volume
    doppler: 0.6, // × the real pitch bend of a car passing
    road: 0.08, // tyre rumble at speed
    gear: 0.012, // 4L's transfer-case whine
    gearPitch: 110, // Hz per unit of road speed
    blower: 0.01, // the Roots blower's whine
    whistle: 0.008, // the turbo's hiss at full boost
}
