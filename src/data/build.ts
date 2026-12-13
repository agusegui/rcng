// A car's build: what's bolted on and how it's painted. One build per car, kept in
// localStorage, so swapping cars brings back each one's own setup.
//
// The stats here are for the builder screen: readable indices derived from the same
// multipliers the physics uses (VehiclePhysics), normalised over every possible build
// of that car. "Track fit" weighs them by what a lap is made of — how much tarmac, dirt,
// whoops, sand and mud — so the screen can say which build suits which challenge.

import { clamp } from '../core/maths'
import {
    armorOrder,
    armors,
    bombDps,
    bombOrder,
    bombs,
    gunDps,
    gunOrder,
    guns,
    maxHull,
    rocketDps,
    rocketOrder,
    rockets,
    type ArmorId,
    type BombId,
    type GunId,
    type Loadout,
    type RocketId,
} from './arsenal'
import { customPaintPrice, liveries, type PaintColors } from './paint'
import { engineTune, enginePrice, everyEngine, readEngine, stockEngine, type EngineBuild } from './engines'
import { shockOrder, shocks, turboOrder, turbos, type ShockId, type TurboId } from './parts'
import type { SurfaceId } from './surfaces'
import { tireOrder, tires, type TireId } from './tires'
import type { VehicleId, VehicleSpec } from './vehicles'

export interface Build {
    tire: TireId
    /** The car's own engine, part by part (engines.ts). */
    engine: EngineBuild
    turbo: TurboId
    shocks: ShockId
    /** A livery id from paint.ts, or 'custom'. */
    livery: string
    custom: PaintColors
    /** The arsenal (arsenal.ts): every car carries a gun, rockets and bombs; armour is optional. */
    gun: GunId
    rockets: RocketId
    bombs: BombId
    armor: ArmorId
}

export const stockBuild = (car: VehicleId): Build => {
    const stock = liveries(car)[0]
    return {
        tire: 'allTerrain',
        engine: { ...stockEngine },
        turbo: 'blower',
        shocks: 'rally',
        livery: stock.id,
        custom: { body: stock.body, accent: stock.accent, stripe: stock.stripe },
        gun: 'rattler',
        rockets: 'darts',
        bombs: 'pucks',
        armor: 'bare',
    }
}

/** The weapons and armour a build carries. */
export const buildLoadout = (build: Build): Loadout => ({
    gun: guns[build.gun],
    rockets: rockets[build.rockets],
    bombs: bombs[build.bombs],
    armor: armors[build.armor],
})

const key = (car: VehicleId) => `rcng.build.${car}`

export function loadBuild(car: VehicleId): Build {
    const build = stockBuild(car)
    try {
        const saved = JSON.parse(localStorage.getItem(key(car)) ?? 'null') as Partial<Build> | null
        if (saved) {
            if (saved.tire && saved.tire in tires) build.tire = saved.tire
            build.engine = readEngine(saved.engine) // pre-family saves held one engine id: stock
            if (saved.turbo && saved.turbo in turbos) build.turbo = saved.turbo
            if (saved.shocks && saved.shocks in shocks) build.shocks = saved.shocks
            if (saved.livery && (saved.livery === 'custom' || liveries(car).some((l) => l.id === saved.livery))) build.livery = saved.livery
            if (saved.custom) build.custom = { ...build.custom, ...saved.custom }
            // Saves from before the arsenal carry none of it: stock weapons, no armour
            if (saved.gun && saved.gun in guns) build.gun = saved.gun
            if (saved.rockets && saved.rockets in rockets) build.rockets = saved.rockets
            if (saved.bombs && saved.bombs in bombs) build.bombs = saved.bombs
            if (saved.armor && saved.armor in armors) build.armor = saved.armor
        }
    } catch {
        // corrupt entry: stock build
    }
    return build
}

export function saveBuild(car: VehicleId, build: Build): void {
    localStorage.setItem(key(car), JSON.stringify(build))
}

/** The paint to apply, or null for the car's own factory texture. */
export function buildPaint(car: VehicleId, build: Build): PaintColors | null {
    if (build.livery === 'custom') return build.custom
    const livery = liveries(car).find((l) => l.id === build.livery)
    return !livery || livery.price === 0 ? null : livery
}

/** What the fitted parts would cost in the shop (stock parts are free). */
export function buildValue(car: VehicleId, build: Build): number {
    const paint = build.livery === 'custom' ? customPaintPrice : (liveries(car).find((l) => l.id === build.livery)?.price ?? 0)
    const arsenal = guns[build.gun].price + rockets[build.rockets].price + bombs[build.bombs].price + armors[build.armor].price
    return enginePrice(car, build.engine) + turbos[build.turbo].price + shocks[build.shocks].price + tirePrice(build.tire) + paint + arsenal
}

/** Tires predate the shop; priced here so every slot reads the same. */
export const tirePrices: Record<TireId, number> = { street: 600, allTerrain: 0, mudTerrain: 900, sandPaddle: 1100 }
export const tirePrice = (id: TireId) => tirePrices[id]

// ------------------------------------------------------------------ stats

export type StatId = 'launch' | 'topEnd' | 'response' | 'cornering' | 'rough' | 'firepower' | 'hull'

export const statLabels: Record<StatId, string> = {
    launch: 'Launch',
    topEnd: 'Top end',
    response: 'Boost response',
    cornering: 'Cornering',
    rough: 'Rough ground',
    firepower: 'Firepower',
    hull: 'Hull',
}

/** Stats that come from the arsenal alone: normalised over the arsenal's own combinations. */
const arsenalStats: StatId[] = ['firepower', 'hull']

const tireScore = (id: TireId, surface: SurfaceId) => tires[id].grip[surface] * 0.65 + tires[id].flow[surface] * 0.35

/** Raw indices (unitless, bigger = better). */
function rawStats(spec: VehicleSpec, build: Build): Record<StatId, number> {
    const engine = engineTune(spec.id, build.engine)
    const turbo = turbos[build.turbo]
    const shock = shocks[build.shocks]
    const tire = tires[build.tire]
    const armor = armors[build.armor]
    const boost = spec.drive.boostMultiplier * turbo.gain
    // Boost you actually get in the first half-second of a launch / exit
    const early = turbo.spool > 0 ? Math.min(1, 0.5 / turbo.spool) : 1
    return {
        // Armour's weight divides the engine's force (VehiclePhysics.load)
        launch: (spec.drive.engineForceAmplitude * engine.torque * (1 + boost * early * 0.5) * tireScore(build.tire, 'dirt')) / armor.load,
        topEnd: (spec.drive.engineForceAmplitude * engine.power * (1 + boost) * engine.top * tire.flow.asphalt) / armor.load,
        response: (1 / (1 + turbo.spool * 1.6)) * (1 + Math.min(turbo.bleed, 2) * 0.35),
        cornering: spec.drive.steeringAmplitude * engine.steer * tire.grip.asphalt * tire.lateral * shock.lateral,
        rough: (1 / Math.sqrt(shock.stiffness)) * (0.7 + 0.3 * shock.compression) * (1 + shock.rideHeight * 2) * tireScore(build.tire, 'sand'),
        firepower: gunDps(guns[build.gun]) + rocketDps(rockets[build.rockets]) + bombDps(bombs[build.bombs]),
        // Effective hull: what it takes to wreck the car once armour has shrugged off its share
        hull: maxHull(spec.id, armor) / (1 - armor.reduction),
    }
}

/**
 * Every build of a car, for normalisation. 1,728 driving combos (bare, stock weapons): cheap,
 * done once per car. Armour only divides launch and top end, so its effect is folded into
 * their ranges instead of multiplying the combos; the arsenal stats get their own pass.
 */
function* everyBuild(car: VehicleId): Generator<Build> {
    const base = stockBuild(car)
    for (const tire of tireOrder) for (const engine of everyEngine()) for (const turbo of turboOrder) for (const shock of shockOrder) {
        yield { ...base, tire, engine, turbo, shocks: shock }
    }
}

function* everyArsenal(car: VehicleId): Generator<Build> {
    const base = stockBuild(car)
    for (const gun of gunOrder) for (const rocket of rocketOrder) for (const bomb of bombOrder) for (const armor of armorOrder) {
        yield { ...base, gun, rockets: rocket, bombs: bomb, armor }
    }
}

const ranges = new Map<VehicleId, Record<StatId, [number, number]>>()

function statRange(spec: VehicleSpec): Record<StatId, [number, number]> {
    let range = ranges.get(spec.id)
    if (range) return range
    range = {} as Record<StatId, [number, number]>
    const widen = (id: StatId, value: number) => {
        const r = (range![id] ??= [Infinity, -Infinity])
        r[0] = Math.min(r[0], value)
        r[1] = Math.max(r[1], value)
    }
    const heaviest = Math.max(...armorOrder.map((id) => armors[id].load))
    for (const build of everyBuild(spec.id)) {
        for (const [id, value] of Object.entries(rawStats(spec, build)) as [StatId, number][]) {
            if (arsenalStats.includes(id)) continue
            widen(id, value)
            if (id === 'launch' || id === 'topEnd') widen(id, value / heaviest)
        }
    }
    for (const build of everyArsenal(spec.id)) {
        const raw = rawStats(spec, build)
        for (const id of arsenalStats) widen(id, raw[id])
    }
    ranges.set(spec.id, range)
    return range
}

/** 0.12..1 per stat across every possible build of this car (bars never vanish). */
export function buildStats(spec: VehicleSpec, build: Build): Record<StatId, number> {
    const raw = rawStats(spec, build)
    const range = statRange(spec)
    const out = {} as Record<StatId, number>
    for (const id of Object.keys(raw) as StatId[]) {
        const [min, max] = range[id]
        out[id] = 0.12 + 0.88 * clamp((raw[id] - min) / Math.max(max - min, 1e-6), 0, 1)
    }
    return out
}

// ------------------------------------------------------------------ track fit

/** What a lap is made of, by distance. `whoops` is dirt with rollers on it. */
export type Terrain = 'asphalt' | 'dirt' | 'whoops' | 'sand' | 'mud'
export type TrackMix = Partial<Record<Terrain, number>>

export const terrainLabels: Record<Terrain, string> = { asphalt: 'Tarmac', dirt: 'Dirt', whoops: 'Whoops', sand: 'Sand', mud: 'Mud' }

/**
 * How well a build answers each kind of ground (relative scale, stock ≈ 1). Heuristic,
 * not a simulation: speed-share decides whether torque or power matters there, the tire
 * decides grip and flotation, and the shocks decide roll (tarmac) or soak (whoops).
 */
export function terrainRating(car: VehicleId, build: Build, terrain: Terrain): number {
    const engine = engineTune(car, build.engine)
    const turbo = turbos[build.turbo]
    const shock = shocks[build.shocks]
    const surface: SurfaceId = terrain === 'whoops' ? 'dirt' : terrain
    const speedShare = { asphalt: 0.85, dirt: 0.6, whoops: 0.45, sand: 0.3, mud: 0.15 }[terrain]
    const pull = Math.sqrt(engine.torque * (1 - speedShare) + engine.power * engine.top * speedShare)
    const boost = 1 + (turbo.gain - 1) * speedShare * 0.5 - turbo.spool * (1 - speedShare) * 0.12 + Math.min(turbo.bleed, 2) * 0.03
    const soak = 1 / Math.sqrt(shock.stiffness)
    const weight = 1 / Math.sqrt(armors[build.armor].load)
    const chassis = {
        asphalt: shock.lateral * (1 - shock.rideHeight * 0.6) * engine.steer ** 0.5,
        dirt: (0.5 + 0.5 * shock.lateral) * engine.steer ** 0.35, // the esses
        whoops: 0.35 + 0.65 * soak * (0.8 + 0.2 * shock.compression),
        sand: 0.8 + 0.2 * soak,
        mud: 1 + shock.rideHeight * 0.8,
    }[terrain]
    return tireScore(build.tire, surface) * pull * boost * chassis * weight
}

/** Weighted rating over a lap, relative to the stock build on that lap (1 = stock). */
export function trackFit(car: VehicleId, build: Build, mix: TrackMix): { total: number; byTerrain: Partial<Record<Terrain, number>> } {
    const stock = stockBuild(car)
    let total = 0
    let stockTotal = 0
    const byTerrain: Partial<Record<Terrain, number>> = {}
    for (const [terrain, share] of Object.entries(mix) as [Terrain, number][]) {
        const rating = terrainRating(car, build, terrain)
        const base = terrainRating(car, stock, terrain)
        byTerrain[terrain] = rating / base
        total += share * rating
        stockTotal += share * base
    }
    return { total: total / Math.max(stockTotal, 1e-6), byTerrain }
}
