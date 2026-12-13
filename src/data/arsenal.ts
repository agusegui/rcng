// The arsenal: add-ons for racing little wars. Four slots, like the engine's parts:
//
//   gun      a swivel gun on the car's roof / cage / rack / bed: hold to fire, a magazine
//            and a reload. Fast tracer rounds, a little auto-aim, small hits that add up.
//   rockets  a pod pair firing ahead: few rounds, slow to rearm, a blast that throws cars.
//   bombs    a dispenser at the tail: drop one behind you; it arms, then goes off when a
//            car comes close (or when shot).
//   armour   bolt-on kits: more hull and a share of every hit shrugged off, for weight —
//            the engine's force is divided by `load`, so armour trades pace for life.
//
// One part fits every car: the units are shared (public/models/arsenal/weapons.glb) and
// each car carries them on its own brackets at its own hardpoints (vehicles.ts `arms`,
// public/models/arsenal/<car>.glb). Armour kits are per car, built to its body.
//
// Timing: rates, reloads and rearm times are real seconds (what the player feels); speeds
// and ranges are in the physics' own units (it runs at the ticker's 2× time scale), so a
// round and a car share one clock. See src/combat/.

import type { PartBase } from './parts'
import type { VehicleId } from './vehicles'

export type ArmSlot = 'gun' | 'rockets' | 'bombs' | 'armor'

export interface GunSpec extends PartBase {
    /** Rounds per second (all barrels together). */
    rate: number
    /** Hull per hit, before armour. */
    damage: number
    /** Cone half-angle (degrees) the rounds scatter in. */
    spread: number
    magazine: number
    /** Seconds to swap the magazine once it's empty. */
    reload: number
    /** Round speed (m/s, physics time). */
    speed: number
    /** Metres a round flies before it's spent. */
    range: number
    /** The swivel tracks a target within ± this many degrees of dead ahead. */
    arc: number
    /** Seconds the barrels take to come up to speed (rotary). */
    spinUp: number
    /** Muzzles fire in turn (twin). */
    barrels: number
}

export interface RocketSpec extends PartBase {
    /** Rounds in the pods when full: one per tube, both pods (fired left, right, left…). */
    ammo: number
    /** Seconds to load one round back in. */
    rearm: number
    /** Seconds between two shots. */
    refire: number
    /** Hull on a direct hit; the blast does up to `blastDamage` with fall-off. */
    damage: number
    blastDamage: number
    /** Blast radius (m). */
    blast: number
    /** Throw: velocity change (m/s) given to a car at the blast centre. */
    throw: number
    speed: number
    range: number
    /** Turn rate toward a locked target (rad/s, physics time); 0 = flies straight. */
    homing: number
    /** Lock cone half-angle (degrees). */
    lock: number
    /** The round model in weapons.glb. */
    round: string
}

export type BombKind = 'puck' | 'barrel' | 'cluster'

export interface BombSpec extends PartBase {
    kind: BombKind
    ammo: number
    rearm: number
    /** Seconds from the drop until it can go off (the dropper drives clear). */
    arm: number
    /** It goes off when a car comes this close (m). */
    trigger: number
    /** Goes off by itself after this many seconds (barrels: a short fuse). */
    fuse: number
    damage: number
    blast: number
    throw: number
    /** Cluster: bomblets it splits into (each its own small bomb). */
    bomblets: number
}

export interface ArmorSpec extends PartBase {
    /** Hull added to the car's own. */
    hull: number
    /** Share of every hit it shrugs off (0..1). */
    reduction: number
    /** Weight: the engine's force is divided by this. */
    load: number
    /** How many of the car's armour pieces show (`<car>_armor_1` … `_3`, cumulative). */
    pieces: number
}

/** Bare hull by car: light buggy, heavy truck. */
export const hulls: Record<VehicleId, number> = { buggy01: 90, safari02: 100, wedge03: 95, trail04: 115, hatch05: 95, ridge06: 105 }

export const guns: Record<string, GunSpec> = {
    rattler: {
        id: 'rattler',
        code: 'G1',
        name: 'Rattler',
        tagline: 'Wood stock, curved mag, a swivel post. Chatters all day.',
        tier: 1,
        price: 0,
        rate: 9,
        damage: 3.5,
        spread: 1.4,
        magazine: 30,
        reload: 1.8,
        speed: 140,
        range: 75,
        arc: 14,
        spinUp: 0,
        barrels: 1,
    },
    twin: {
        id: 'twin',
        code: 'G2',
        name: 'Twin Rattler',
        tagline: 'Two of them behind a riveted shield. Twice the noise.',
        tier: 2,
        price: 1800,
        rate: 15,
        damage: 3.5,
        spread: 2.0,
        magazine: 60,
        reload: 2.4,
        speed: 140,
        range: 75,
        arc: 12,
        spinUp: 0,
        barrels: 2,
    },
    buzzsaw: {
        id: 'buzzsaw',
        code: 'G3',
        name: 'Buzzsaw',
        tagline: 'Six barrels and a drum. Takes a breath to spin, then it never stops.',
        tier: 3,
        price: 4200,
        rate: 26,
        damage: 3,
        spread: 3.0,
        magazine: 150,
        reload: 3.2,
        speed: 150,
        range: 70,
        arc: 10,
        spinUp: 0.45,
        barrels: 6,
    },
}

export const rockets: Record<string, RocketSpec> = {
    darts: {
        id: 'darts',
        code: 'R1',
        name: 'Darts',
        tagline: 'Two slim tubes, red noses, straight as a ruler.',
        tier: 1,
        price: 0,
        ammo: 4,
        rearm: 3,
        refire: 0.3,
        damage: 16,
        blastDamage: 12,
        blast: 3.2,
        throw: 5,
        speed: 60,
        range: 90,
        homing: 0,
        lock: 0,
        round: 'round_dart',
    },
    hornets: {
        id: 'hornets',
        code: 'R2',
        name: 'Hornet Pods',
        tagline: 'Four cells a side. They lean toward whoever is ahead.',
        tier: 2,
        price: 2600,
        ammo: 8,
        rearm: 2.2,
        refire: 0.18,
        damage: 11,
        blastDamage: 8,
        blast: 3,
        throw: 4,
        speed: 55,
        range: 85,
        homing: 1.2,
        lock: 14,
        round: 'round_hornet',
    },
    seekers: {
        id: 'seekers',
        code: 'R3',
        name: 'Seekers',
        tagline: 'Two big glass-nosed birds. Lock on, let go, look away.',
        tier: 3,
        price: 5200,
        ammo: 2,
        rearm: 5.5,
        refire: 0.6,
        damage: 32,
        blastDamage: 24,
        blast: 4.5,
        throw: 8,
        speed: 46,
        range: 120,
        homing: 3.2,
        lock: 26,
        round: 'round_seeker',
    },
}

export const bombs: Record<string, BombSpec> = {
    pucks: {
        id: 'pucks',
        code: 'B1',
        name: 'Pucks',
        tagline: 'Flat discs with a red light. Sit on the line and wait.',
        tier: 1,
        price: 0,
        kind: 'puck',
        ammo: 3,
        rearm: 4,
        arm: 0.7,
        trigger: 1.7,
        fuse: 40,
        damage: 26,
        blast: 3.4,
        throw: 7,
        bomblets: 0,
    },
    barrels: {
        id: 'barrels',
        code: 'B2',
        name: 'Barrels',
        tagline: 'Striped drums on a short fuse. They roll where the road goes.',
        tier: 2,
        price: 2200,
        kind: 'barrel',
        ammo: 2,
        rearm: 5.5,
        arm: 0.5,
        trigger: 2.2,
        fuse: 3.5,
        damage: 40,
        blast: 5,
        throw: 10,
        bomblets: 0,
    },
    cluster: {
        id: 'cluster',
        code: 'B3',
        name: 'Cluster Can',
        tagline: 'Pops open behind you and scatters four little ones across the road.',
        tier: 3,
        price: 4400,
        kind: 'cluster',
        ammo: 2,
        rearm: 6.5,
        arm: 0.45,
        trigger: 1.5,
        fuse: 30,
        damage: 17,
        blast: 2.8,
        throw: 6,
        bomblets: 4,
    },
}

export const armors: Record<string, ArmorSpec> = {
    bare: {
        id: 'bare',
        code: 'A0',
        name: 'Bare',
        tagline: 'Nothing bolted on. Light, quick, and over in a hurry.',
        tier: 1,
        price: 0,
        hull: 0,
        reduction: 0,
        load: 1,
        pieces: 0,
    },
    grilles: {
        id: 'grilles',
        code: 'A1',
        name: 'Grille Kit',
        tagline: 'Mesh over the lamps and a stouter bar up front.',
        tier: 1,
        price: 900,
        hull: 20,
        reduction: 0.06,
        load: 1.03,
        pieces: 1,
    },
    plates: {
        id: 'plates',
        code: 'A2',
        name: 'Riveted Plates',
        tagline: 'Steel on the doors and sills. You will feel it off the line.',
        tier: 2,
        price: 2400,
        hull: 45,
        reduction: 0.14,
        load: 1.08,
        pieces: 2,
    },
    juggernaut: {
        id: 'juggernaut',
        code: 'A3',
        name: 'Juggernaut',
        tagline: 'Plates everywhere and a ram on the nose. Slow, and very hard to stop.',
        tier: 3,
        price: 4800,
        hull: 85,
        reduction: 0.22,
        load: 1.15,
        pieces: 3,
    },
}

export type GunId = keyof typeof guns
export type RocketId = keyof typeof rockets
export type BombId = keyof typeof bombs
export type ArmorId = keyof typeof armors

export const gunOrder: GunId[] = ['rattler', 'twin', 'buzzsaw']
export const rocketOrder: RocketId[] = ['darts', 'hornets', 'seekers']
export const bombOrder: BombId[] = ['pucks', 'barrels', 'cluster']
export const armorOrder: ArmorId[] = ['bare', 'grilles', 'plates', 'juggernaut']

/** What a car carries into a fight. */
export interface Loadout {
    gun: GunSpec
    rockets: RocketSpec
    bombs: BombSpec
    armor: ArmorSpec
}

/** Hull points with this armour on this car. */
export const maxHull = (car: VehicleId, armor: ArmorSpec) => hulls[car] + armor.hull

/** Damage per second a gun keeps up over a long burst, magazine changes included. */
export function gunDps(gun: GunSpec): number {
    const burst = gun.magazine / gun.rate
    return (gun.damage * gun.magazine) / (burst + gun.reload + gun.spinUp)
}

/** A rocket pod's (or bomb dispenser's) sustained hull per second, rounds that hit. */
export const rocketDps = (r: RocketSpec) => (r.damage + r.blastDamage * 0.5) / r.rearm
export const bombDps = (b: BombSpec) => (b.damage * Math.max(1, b.bomblets * 0.6)) / b.rearm
