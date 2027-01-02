// The cup's money: one schema for every racer at the line, player or rival.
//
//   vault ─► the paddock (buy, fit, sell back) ─► the race ─► the purse + bonuses ─► vault ─► …
//
// - A cup is the four laps in order (The Desk → Red Mesa → Mars → Moon). Each race pays everyone who ran it:
//   a purse by place, so last still buys something, plus bonuses for what they did (wrecks, first
//   blood, the fastest lap, a clean race). Places score cup points; after the Moon the cup's top
//   three are paid a cup bonus and the next cup starts. Money and parts carry on, cup after cup.
// - A vault is a racer's: credits, the parts bought for each car (stock is always theirs), each
//   car's build in the cup, what they've won and their cup finishes. A part is bought once per car
//   and swapped freely after; sold back, it returns half its price and its slot goes back to stock.
// - Rivals have vaults too. They're paid by the same rules and, after each race, buy down a plan of
//   their own: their signature weapons first, then the engine.
// - That's Tournament. Free Range is none of it: every part is open, any lap, nothing is paid, and
//   builds are the free garage's (`rcng.build.<car>`). The cup's builds live in its own save
//   (`rcng.cup`), so the two never mix. The paddock's MODE step picks one (`?free` holds Free Range
//   for one visit).

import { armors, bombs, guns, rockets } from './arsenal'
import { stockBuild, tirePrices, type Build } from './build'
import { families, type EngineBuild } from './engines'
import { customPaintPrice, liveries } from './paint'
import { shocks, turbos } from './parts'
import type { TireId } from './tires'
import type { VehicleId } from './vehicles'

export type GameMode = 'free' | 'cup'
const MODE_KEY = 'rcng.mode'

/** The mode picked in the paddock, or null before anyone has. */
export function savedMode(): GameMode | null {
    try {
        const saved = localStorage.getItem(MODE_KEY)
        return saved === 'free' || saved === 'cup' ? saved : null
    } catch {
        return null
    }
}

/** False without storage (the address has to carry it). */
export function saveMode(mode: GameMode): boolean {
    try {
        localStorage.setItem(MODE_KEY, mode)
        return true
    } catch {
        return false
    }
}

/** Free Range: every part open, no money. Fixed for the page: a change of mode reloads it. */
export const FREE = new URLSearchParams(location.search).has('free') || savedMode() === 'free'
export const gameMode: GameMode = FREE ? 'free' : 'cup'
export const modeNames: Record<GameMode, string> = { free: 'Free Range', cup: 'Tournament' }

export const economy = {
    /** A new vault's credits: two or three cheap parts. */
    start: 2500,
    /** Paid by finishing place, 1st to 4th. */
    purse: [3000, 2000, 1400, 1000],
    bonus: {
        /** Each car this racer wrecked. */
        wreck: 300,
        /** The race's first wreck. */
        firstBlood: 500,
        /** The race's quickest lap, line to line. */
        fastestLap: 600,
        /** Never wrecked. */
        clean: 400,
    },
    /** Cup points by place. */
    points: [10, 6, 4, 2],
    /** Paid after the last round to the cup's top three. */
    cupBonus: [5000, 3000, 2000],
    /** What a part sells back for, as a share of its price. */
    sellBack: 0.5,
} as const

/** The cup's laps, in order (MapDef ids). */
export const cupLaps = ['desk', 'redMesa', 'mars', 'moon'] as const

// ------------------------------------------------------------------ parts

/** Every slot a part can be bought for (the builder's categories but the car and the lap). */
export type Slot = 'paint' | 'tire' | 'block' | 'cams' | 'intake' | 'turbo' | 'shocks' | 'gun' | 'rockets' | 'bombs' | 'armor'
export const slots: Slot[] = ['paint', 'tire', 'block', 'cams', 'intake', 'turbo', 'shocks', 'gun', 'rockets', 'bombs', 'armor']

/** The part a build has in `slot`. */
export function partIn(build: Build, slot: Slot): string {
    if (slot === 'paint') return build.livery
    if (slot === 'block' || slot === 'cams' || slot === 'intake') return build.engine[slot]
    return build[slot]
}

/** `build` with `id` in `slot`. */
export function withPart(build: Build, slot: Slot, id: string): Build {
    if (slot === 'paint') return { ...build, livery: id }
    if (slot === 'block' || slot === 'cams' || slot === 'intake') return { ...build, engine: { ...build.engine, [slot]: id } as EngineBuild }
    return { ...build, [slot]: id }
}

/** A part's price for `car` (0 = stock, always owned). */
export function priceOf(car: VehicleId, slot: Slot, id: string): number {
    switch (slot) {
        case 'paint':
            return id === 'custom' ? customPaintPrice : (liveries(car).find((l) => l.id === id)?.price ?? 0)
        case 'tire':
            return tirePrices[id as TireId] ?? 0
        case 'block':
            return families[car].blocks[id as keyof (typeof families)[VehicleId]['blocks']]?.price ?? 0
        case 'cams':
            return families[car].cams[id as keyof (typeof families)[VehicleId]['cams']]?.price ?? 0
        case 'intake':
            return families[car].intakes[id as keyof (typeof families)[VehicleId]['intakes']]?.price ?? 0
        case 'turbo':
            return turbos[id]?.price ?? 0
        case 'shocks':
            return shocks[id]?.price ?? 0
        case 'gun':
            return guns[id]?.price ?? 0
        case 'rockets':
            return rockets[id]?.price ?? 0
        case 'bombs':
            return bombs[id]?.price ?? 0
        case 'armor':
            return armors[id]?.price ?? 0
    }
}

/** What a part sells back for. */
export const sellPrice = (car: VehicleId, slot: Slot, id: string) => Math.floor((priceOf(car, slot, id) * economy.sellBack) / 10) * 10

// ------------------------------------------------------------------ vaults

/** Who's racing: a seat ('p1'…'p4') or a regular rival (their name, lower-case, e.g. 'dune-baron'). */
export type RacerId = string
export const rivalRacer = (name: string): RacerId => name.toLowerCase().replace(/\s+/g, '-')

export interface Vault {
    /** Credits in hand. */
    cr: number
    /** Parts bought, per car and slot. Stock parts aren't listed: they're always yours. */
    owned: Partial<Record<VehicleId, Partial<Record<Slot, string[]>>>>
    /** Each car's build in the cup (owned parts only). */
    builds: Partial<Record<VehicleId, Build>>
    /** Credits won, all cups. */
    earned: number
    /** Cup finishes on the podium: which cup, and the place. */
    trophies: { cup: number; place: number }[]
}

export const newVault = (): Vault => ({ cr: economy.start, owned: {}, builds: {}, earned: 0, trophies: [] })

export function owns(vault: Vault, car: VehicleId, slot: Slot, id: string): boolean {
    return FREE || priceOf(car, slot, id) === 0 || (vault.owned[car]?.[slot]?.includes(id) ?? false)
}

/** A car's build from the vault, with anything no longer owned back to stock. */
export function vaultBuild(vault: Vault, car: VehicleId): Build {
    const stock = stockBuild(car)
    let build: Build = { ...stock, ...vault.builds[car], engine: { ...stock.engine, ...vault.builds[car]?.engine } }
    for (const slot of slots) if (!owns(vault, car, slot, partIn(build, slot))) build = withPart(build, slot, partIn(stock, slot))
    return build
}

export type Purchase = { slot: Slot; id: string; price: number }

/** Buy a part for a car (it isn't fitted here). False if it's owned already or the credits don't reach. */
export function buy(vault: Vault, car: VehicleId, slot: Slot, id: string): boolean {
    const price = priceOf(car, slot, id)
    if (owns(vault, car, slot, id) || vault.cr < price) return false
    vault.cr -= price
    const owned = (vault.owned[car] ??= {})
    ;(owned[slot] ??= []).push(id)
    return true
}

/** Sell a part back for half; if it was fitted, its slot goes back to stock. Returns the build after. */
export function sell(vault: Vault, car: VehicleId, slot: Slot, id: string): Build | null {
    const list = vault.owned[car]?.[slot]
    const index = list?.indexOf(id) ?? -1
    if (!list || index < 0) return null
    list.splice(index, 1)
    vault.cr += sellPrice(car, slot, id)
    const build = vaultBuild(vault, car)
    vault.builds[car] = build
    return build
}

/** Put the vault's build for a car (anything not owned falls back to stock). */
export function fit(vault: Vault, car: VehicleId, build: Build): Build {
    vault.builds[car] = build
    const owned = vaultBuild(vault, car)
    vault.builds[car] = owned
    return owned
}

/** Credits a vault's parts are worth at the shop (stock parts are free), for the vault readout. */
export function partsValue(vault: Vault): number {
    let total = 0
    for (const [car, bySlot] of Object.entries(vault.owned) as [VehicleId, Partial<Record<Slot, string[]>>][])
        for (const [slot, ids] of Object.entries(bySlot) as [Slot, string[]][]) for (const id of ids) total += priceOf(car, slot, id)
    return total
}

// ------------------------------------------------------------------ the race's pay

/** What one racer did in a race, as the result closed. */
export interface Tally {
    racer: RacerId
    /** Finishing place, 1-based. */
    place: number
    /** Cars this racer wrecked. */
    wrecks: number
    /** Times this racer was wrecked. */
    wrecked: number
    firstBlood: boolean
    fastestLap: boolean
}

export type PrizeId = 'purse' | 'wreck' | 'firstBlood' | 'fastestLap' | 'clean' | 'cup'

export interface Prize {
    id: PrizeId
    /** How many (wrecks), where it counts. */
    count: number
    amount: number
}

export interface Payout {
    racer: RacerId
    place: number
    prizes: Prize[]
    total: number
    /** Cup points scored. */
    points: number
}

/** Everyone's pay for a race, in finishing order. */
export function payouts(tallies: Tally[]): Payout[] {
    return [...tallies]
        .sort((a, b) => a.place - b.place)
        .map((t) => {
            const prizes: Prize[] = [{ id: 'purse', count: 1, amount: economy.purse[t.place - 1] ?? economy.purse.at(-1)! }]
            if (t.wrecks) prizes.push({ id: 'wreck', count: t.wrecks, amount: t.wrecks * economy.bonus.wreck })
            if (t.firstBlood) prizes.push({ id: 'firstBlood', count: 1, amount: economy.bonus.firstBlood })
            if (t.fastestLap) prizes.push({ id: 'fastestLap', count: 1, amount: economy.bonus.fastestLap })
            if (!t.wrecked) prizes.push({ id: 'clean', count: 1, amount: economy.bonus.clean })
            const total = prizes.reduce((sum, p) => sum + p.amount, 0)
            return { racer: t.racer, place: t.place, prizes, total, points: economy.points[t.place - 1] ?? 0 }
        })
}

export const prizeLabels: Record<PrizeId, string> = {
    purse: 'Purse',
    wreck: 'Wrecks',
    firstBlood: 'First blood',
    fastestLap: 'Fastest lap',
    clean: 'Clean race',
    cup: 'Cup',
}

// ------------------------------------------------------------------ the cup

export interface CupState {
    /** 1, 2, 3, … */
    number: number
    /** The round to race next: 0..cupLaps.length − 1. */
    round: number
    /** Points so far this cup. */
    points: Record<RacerId, number>
    /** Each racer's finishing place in each round raced so far. */
    places: Record<RacerId, number[]>
}

/** A line of the cup's table. */
export interface CupLine {
    racer: RacerId
    points: number
    /** Places by round (a round not raced is missing). */
    places: number[]
}

/** One finished race of the cup, kept for the paddock and the standings. */
export interface RoundResult {
    cup: number
    round: number
    lap: string
    payouts: Payout[]
    /** The cup's final bonus, on its last round. */
    cupPayouts: Payout[]
    /** The cup's table after this round. */
    table: CupLine[]
}

export interface Career {
    v: 1
    cup: CupState
    vaults: Record<RacerId, Vault>
    /** Display names for every racer seen (a seat's is its player label). */
    names: Record<RacerId, string>
    last: RoundResult | null
}

const KEY = 'rcng.cup'

const newCup = (number: number): CupState => ({ number, round: 0, points: {}, places: {} })

export const newCareer = (): Career => ({ v: 1, cup: newCup(1), vaults: {}, names: {}, last: null })

export function loadCareer(): Career {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Career | null
        if (saved?.v === 1 && saved.cup && saved.vaults) return { ...newCareer(), ...saved, cup: { ...newCup(saved.cup.number), ...saved.cup } }
    } catch {
        // corrupt: a new career
    }
    return newCareer()
}

export function saveCareer(career: Career): void {
    if (FREE) return
    localStorage.setItem(KEY, JSON.stringify(career))
}

/** A racer's vault, opened with the start money the first time they line up. */
export function vaultOf(career: Career, racer: RacerId): Vault {
    return (career.vaults[racer] ??= newVault())
}

/**
 * A player leaves the screen (seat `index` of `count`): the seats behind move up one (P3 becomes
 * P2), and their records move with them, so no one sits down to another player's vault or points.
 * The leaver's go to the back seat, where the next to join (often them again) picks them up.
 */
export function leaveSeat(career: Career, index: number, count: number): void {
    const ids = Array.from({ length: count }, (_, i) => `p${i + 1}`)
    const from = [...ids.slice(0, index), ...ids.slice(index + 1), ids[index]] // whose record each seat takes
    const tables: Record<RacerId, unknown>[] = [career.vaults, career.names, career.cup.points, career.cup.places]
    for (const table of tables) {
        const moved = from.map((id) => table[id])
        ids.forEach((id, i) => {
            if (moved[i] === undefined) delete table[id]
            else table[id] = moved[i]
        })
    }
}

/** The lap this cup races next. */
export const cupLap = (career: Career): string => cupLaps[career.cup.round]

/**
 * Pay a finished race into the vaults and score it for the cup. On the last round the cup's top
 * three take the cup bonus and a trophy, and the next cup starts. Returns what was paid.
 */
export function settleRound(career: Career, lap: string, tallies: Tally[]): RoundResult {
    const cup = career.cup
    const paid = payouts(tallies)
    for (const payout of paid) {
        const vault = vaultOf(career, payout.racer)
        vault.cr += payout.total
        vault.earned += payout.total
        cup.points[payout.racer] = (cup.points[payout.racer] ?? 0) + payout.points
        ;(cup.places[payout.racer] ??= []).push(payout.place)
    }
    const lastPlace = new Map(paid.map((p) => [p.racer, p.place]))
    const table = cupStandings(career, lastPlace)
    const result: RoundResult = { cup: cup.number, round: cup.round, lap, payouts: paid, cupPayouts: [], table }
    if (cup.round === cupLaps.length - 1) {
        result.cupPayouts = table
            .slice(0, economy.cupBonus.length)
            .map(({ racer, points }, i) => {
                const amount = economy.cupBonus[i]
                const vault = vaultOf(career, racer)
                vault.cr += amount
                vault.earned += amount
                vault.trophies.push({ cup: cup.number, place: i + 1 })
                return { racer, place: i + 1, prizes: [{ id: 'cup', count: 1, amount }], total: amount, points }
            })
        career.cup = newCup(cup.number + 1)
    } else cup.round++
    career.last = result
    return result
}

/** The cup's table: points, then the better finish in the latest round (`lastPlace`, by racer). */
export function cupStandings(career: Career, lastPlace = new Map(career.last?.payouts.map((p) => [p.racer, p.place]) ?? [])): CupLine[] {
    return Object.entries(career.cup.points)
        .map(([racer, points]) => ({ racer, points, places: career.cup.places[racer] ?? [] }))
        .sort((a, b) => b.points - a.points || (lastPlace.get(a.racer) ?? 9) - (lastPlace.get(b.racer) ?? 9))
}

// ------------------------------------------------------------------ rivals' shopping

/** A rival's signature kit (the loadout it's known for). */
export interface RivalKit {
    gun: string
    rockets: string
    bombs: string
    armor: string
}

/** The engine and chassis, tier by tier, after the signature kit. */
const tail: [Slot, string][] = [
    ['cams', 'rally'],
    ['intake', 'twin'],
    ['turbo', 'twin'],
    ['shocks', 'coilover'],
    ['block', 'b2'],
    ['cams', 'race'],
    ['intake', 'stacks'],
    ['turbo', 'single'],
    ['shocks', 'bypass'],
    ['block', 'b3'],
    ['turbo', 'antilag'],
    ['shocks', 'adaptive'],
]

/** What a rival saves up for, in order: its signature weapons and armour, cheapest first, then the tail. */
export function rivalPlan(car: VehicleId, kit: RivalKit): [Slot, string][] {
    const signature = (Object.entries(kit) as [Slot, string][]).filter(([slot, id]) => priceOf(car, slot, id) > 0)
    signature.sort((a, b) => priceOf(car, ...a) - priceOf(car, ...b))
    return [...signature, ...tail]
}

/**
 * After a race a rival buys down its plan while the credits reach, and fits each part. It saves up
 * for the next one rather than skip it: a rival is known by what it drives.
 */
export function rivalShop(vault: Vault, car: VehicleId, plan: [Slot, string][]): Purchase[] {
    const bought: Purchase[] = []
    let build = vaultBuild(vault, car)
    for (const [slot, id] of plan) {
        if (owns(vault, car, slot, id)) {
            // Owned (or a tier it already passed): make sure the better part is fitted
            if (priceOf(car, slot, id) > priceOf(car, slot, partIn(build, slot))) build = withPart(build, slot, id)
            continue
        }
        if (!buy(vault, car, slot, id)) break
        bought.push({ slot, id, price: priceOf(car, slot, id) })
        build = withPart(build, slot, id)
    }
    fit(vault, car, build)
    return bought
}
