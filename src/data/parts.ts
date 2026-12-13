// The parts catalogue: forced induction and shocks. Engines are per car (engines.ts), tires
// live in tires.ts.
//
// Every part is a set of multipliers on the car's own spec (vehicles.ts), so one part
// fits every car and the stock part of each slot is the identity: a stock build drives
// exactly like the bare spec. Upgrades are trade-offs, not strict improvements — each
// one wins somewhere on the Red Mesa lap and loses somewhere else.
//
// Models: each car's turbos are modelled into its own engine bay with that car's engines
// (/models/engines/<car>.glb, node `<car>_turbo_<id>`), and the exhaust plumbing (headers,
// downpipe, charge pipe, tail tips) is run between them at runtime (vehicle/Plumbing.ts).
// Turbo thumbnails are renders of those meshes, per car; the shocks' are crops of the Paper
// board "Parts — Shocks" (Nano Banana 3). See art/garage/build_thumbs.sh.
// Prices are in credits for the shop to come.

export type PartSlot = 'turbo' | 'shocks'
export type Tier = 1 | 2 | 3

export interface PartBase {
    id: string
    code: string
    name: string
    tagline: string
    tier: Tier
    /** Credits. 0 = stock. */
    price: number
    /** Card image; turbos have one per car instead (`/ui/parts/<car>-turbo-<id>.jpg`). */
    thumb?: string
}

export type TurboMount = 'top' | 'side'

/**
 * Boost: force ×(1 + boostMultiplier × gain × level). `gain` scales the car's own
 * boostMultiplier; `level` spools toward 1 at 1/`spool` per second while a charge burns
 * (turboCharges) and bleeds off at 1/`bleed` per second after it ends.
 */
export interface TurboSpec extends PartBase {
    gain: number
    /** Seconds from 0 to full boost; 0 = instant. */
    spool: number
    /** Seconds from full boost back to 0; 0 = instant. */
    bleed: number
    /** Display only. */
    psi: number
    kind: string
    /** `top`: a blower on the intake (the intake comes off); `side`: a turbo on the headers. */
    mount: TurboMount
    /** The exhaust tips it comes with, at the car's tail (Plumbing.ts). */
    tips: string
}

export interface ShockSpec extends PartBase {
    /** Spring rate multiplier (all suspension states). */
    stiffness: number
    /**
     * Rest-length change (m): + lifts the car. Spring rate changes the static sag too, so
     * this is tuned in-sim until the parked body moves by `rideHeight` (2026-12-12).
     */
    restLength: number
    /** Display: measured static ride-height change (m). */
    rideHeight: number
    compression: number
    relaxation: number
    /** Side-friction multiplier: less body roll keeps the tire flatter. */
    lateral: number
    /** Coil colour on the rig; null keeps the car's own. */
    coil: string | null
}

/**
 * Turbo charges (VehiclePhysics): boost isn't a pedal any more. Each press lights one charge,
 * which burns for `burst` seconds once the turbo has spooled (a laggy turbo's charge lasts
 * longer, so asking early pays) and then bleeds off at the turbo's own rate. A lap holds
 * `perLap`, refilled when it is completed at the line. Where there is no lap (the proving
 * grid) one charge comes back every `regen` seconds instead. Times are real seconds.
 */
export const turboCharges = { perLap: 3, burst: 2, regen: 10 }

export const turbos: Record<string, TurboSpec> = {
    blower: {
        id: 'blower',
        code: 'T1',
        name: 'Roots Blower',
        tagline: 'Belt-driven: boost the instant you ask for it.',
        tier: 1,
        price: 0,
        gain: 1,
        spool: 0,
        bleed: 0,
        psi: 7,
        kind: 'Supercharger',
        mount: 'top',
        tips: 'chrome tips',
    },
    twin: {
        id: 'twin',
        code: 'T2',
        name: 'Twin Scroll',
        tagline: 'A touch more shove for a breath of lag.',
        tier: 2,
        price: 1500,
        gain: 1.2,
        spool: 0.3,
        bleed: 0.25,
        psi: 12,
        kind: 'Turbo',
        mount: 'side',
        tips: 'twin-wall tips',
    },
    single: {
        id: 'single',
        code: 'T3',
        name: 'Big Single',
        tagline: 'Enormous on the straights. Ask early — it takes a second to wake.',
        tier: 3,
        price: 3200,
        gain: 1.55,
        spool: 1.0,
        bleed: 0.3,
        psi: 22,
        kind: 'Turbo',
        mount: 'side',
        tips: 'cannon tip',
    },
    antilag: {
        id: 'antilag',
        code: 'T4',
        name: 'Anti-Lag',
        tagline: 'Stays lit between corners: lift, turn, and the boost is still there.',
        tier: 3,
        price: 4800,
        gain: 1.35,
        spool: 0.4,
        bleed: 1.6,
        psi: 18,
        kind: 'Turbo + ALS',
        mount: 'side',
        tips: 'blued tips',
    },
}

export const shocks: Record<string, ShockSpec> = {
    rally: {
        id: 'rally',
        code: 'S1',
        name: 'Rally Dampers',
        tagline: 'Balanced travel. Does everything, nothing brilliantly.',
        tier: 1,
        price: 0,
        thumb: '/ui/parts/shock-rally.jpg',
        stiffness: 1,
        restLength: 0,
        rideHeight: 0,
        compression: 1,
        relaxation: 1,
        lateral: 1,
        coil: null,
    },
    coilover: {
        id: 'coilover',
        code: 'S2',
        name: 'Street Coilovers',
        tagline: 'Low and flat on tarmac. Bounces off whoops and hard landings.',
        tier: 2,
        price: 1200,
        thumb: '/ui/parts/shock-coilover.jpg',
        stiffness: 1.7,
        restLength: -0.17,
        rideHeight: -0.08,
        compression: 1.25,
        relaxation: 1.35,
        lateral: 1.12,
        coil: '#f2c318',
    },
    bypass: {
        id: 'bypass',
        code: 'S3',
        name: 'Long-Travel Bypass',
        tagline: 'Soaks up whoops and landings. Rolls like a boat in fast corners.',
        tier: 2,
        price: 2400,
        thumb: '/ui/parts/shock-bypass.jpg',
        stiffness: 0.72,
        restLength: 0.19,
        rideHeight: 0.08,
        compression: 0.8,
        relaxation: 0.75,
        lateral: 0.9,
        coil: '#2f63c8',
    },
    adaptive: {
        id: 'adaptive',
        code: 'S4',
        name: 'Adaptive Reservoir',
        tagline: 'Firm when cornering, forgiving on impact. Costs like it.',
        tier: 3,
        price: 5200,
        thumb: '/ui/parts/shock-adaptive.jpg',
        stiffness: 1.25,
        restLength: -0.075,
        rideHeight: -0.02,
        compression: 1.5,
        relaxation: 1.1,
        lateral: 1.08,
        coil: '#f0662a',
    },
}

export type TurboId = keyof typeof turbos
export type ShockId = keyof typeof shocks

export const turboOrder: TurboId[] = ['blower', 'twin', 'single', 'antilag']
export const shockOrder: ShockId[] = ['rally', 'coilover', 'bypass', 'adaptive']
