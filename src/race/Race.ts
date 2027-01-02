// Lap logic, after folio-2025's circuit: checkpoints are ordered and only the next one
// counts, so cutting across the infield never completes a lap. Progress comes from the
// track's samples (distance from the start line), which also drives respawn points,
// wrong-way detection and the minimap.
//
//   grid ─(throttle / Enter)─► countdown (3 reds, then green) ─► running ─► …laps ─► finished
//
// The race is shared: the lights, the clock, who's home and the result. Each player at the screen
// has a run of their own (LapRun): laps, sectors, gates, wrong way, best laps. One player, one run;
// split screen, one per seat.
//
// The flag: a player's race ends when their run closes lap `laps`. Its lap clock stops, the race
// clock runs on to time everyone else home. Rivals are classified by their own progress round the
// track (Standings, fed through `classify`): a car whose progress reaches `laps` laps has taken the
// flag. The result is final once every car is home, or `STRAGGLERS` seconds after the first player
// home; cars still out then (players too) are placed by progress, with a projected time. Enter goes
// back to the grid.

import * as THREE from 'three/webgpu'
import { Emitter } from '../core/Emitter'
import type { Track } from '../world/map/Track'

export type RaceState = 'grid' | 'countdown' | 'running' | 'finished'

interface Gate {
    distance: number
    /** Index into sectors if this gate closes a sector (sector i ends where i+1 starts). */
    sectorEnd: number | null
}

export interface LapRecord {
    time: number
    sectors: number[]
}

/** A car home: who, and its race time (seconds from the green). */
export interface Finisher {
    id: number
    time: number
}

/** A player's race, told at the flag. */
export interface RaceResult {
    /** 1-based, among the cars home so far (it can't change after: everyone later is behind). */
    place: number
    /** Seconds from the green to the flag. */
    time: number
    laps: LapRecord[]
    best: LapRecord
}

/** One line of the final classification. */
export interface Classified {
    id: number
    place: number
    /** Race time, for a car that took the flag; null for one still out when the result closed. */
    time: number | null
    /** `time`, or for a car still out, when it would have finished at its average pace so far. */
    projected: number
    /** Whole laps short of the full distance when the result closed (0 for every finisher). */
    lapsDown: number
    finished: boolean
}

/** A car's progress round the race, for `classify`: metres since the start line, across laps. */
export interface CarProgress {
    id: number
    progress: number | null
}

export type MessageTone = 'go' | 'warn' | 'best' | 'info'

/** The race's own: told to every seat. */
export type RaceEvents = {
    state: [RaceState]
    lights: [number, boolean]
    message: [string, MessageTone]
    /** Any car took the flag (a player too): who, and its place. */
    finisher: [Finisher, number]
    /** The result is final. */
    results: [Classified[]]
}

/** One player's run: told to that seat. */
export type RunEvents = {
    lap: [LapRecord, boolean]
    sector: [number, number, number | null]
    message: [string, MessageTone]
    profile: [string]
    /** This player took the flag. */
    finish: [RaceResult]
}

const COUNTDOWN_STEP = 0.8
const LIGHTS = 3
/** Seconds after the first player's flag that the result waits for the rest. */
const STRAGGLERS = 30
/**
 * The cool-down lap's cruise for every car home, in `VehiclePhysics.speed` units (the HUD shows
 * speed ×2 ×3.6: about 65 km/h). Slow enough to be out of the race, quick enough not to block it.
 */
export const COOL_DOWN_SPEED = 9

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'TH' : (['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH')}`

export class Race {
    readonly events = new Emitter<RaceEvents>()
    state: RaceState = 'grid'
    /** Laps in a race (the HUD counts them down); closing the last one is the flag. */
    readonly laps = 3
    /** Real-time seconds since the green: runs on after the players' flags, to time the rest home. */
    clock = 0
    /** Cars home, in the order they took the flag. */
    finishers: Finisher[] = []
    /** The final classification (empty until the result closes). */
    classification: Classified[] = []
    readonly gates: Gate[]
    /** The players' runs, one per seat (seat order). */
    readonly runs: LapRun[] = []
    /** The race clock when the first player took the flag (null: none home yet). */
    private firstFlag: number | null = null
    private countdown = 0

    constructor(
        readonly track: Track,
        readonly mapId: string,
    ) {
        // Gates: every sector boundary, plus evenly spaced ones that aren't crowding a
        // boundary; the finish line is last.
        const distances = track.sectorStarts.slice(1).map((d) => Math.round(d))
        const spacing = track.length / 8
        for (let k = 1; k < 8; k++) {
            // A gate is also where the car is put back: never in a gap nor its run-up, and well past
            // it (a car that drops in drives out of the rift and rejoins further on)
            const d = Math.round(track.safeDistance(k * spacing, 80, 60))
            if (distances.every((other) => Math.abs(other - d) > 30)) distances.push(d)
        }
        distances.sort((a, b) => a - b)
        this.gates = distances.map((distance) => ({ distance, sectorEnd: this.sectorEndingAt(distance) }))
        this.gates.push({ distance: track.length, sectorEnd: track.sectorStarts.length - 1 })
    }

    private sectorEndingAt(distance: number): number | null {
        const index = this.track.sectorStarts.findIndex((s, i) => i > 0 && Math.round(s) === distance)
        return index > 0 ? index - 1 : null
    }

    // ------------------------------------------------------------------ players

    /** A seat joins: `id` is its combatant, `profile` its car (best laps are kept per car). */
    addRun(id: number, profile: string): LapRun {
        const run = new LapRun(this, id, profile)
        this.runs.push(run)
        return run
    }

    /** A seat leaves. */
    removeRun(run: LapRun): void {
        const index = this.runs.indexOf(run)
        if (index >= 0) this.runs.splice(index, 1)
    }

    /** Is this car (combatant id) a player's? */
    isPlayer(id: number): boolean {
        return this.runs.some((run) => run.id === id)
    }

    // ------------------------------------------------------------------ control

    /** Back to the grid (Enter). */
    reset(): void {
        this.setState('grid')
        this.clock = 0
        this.finishers = []
        this.classification = []
        this.firstFlag = null
        for (const run of this.runs) run.reset()
        this.events.emit('lights', 0, false)
    }

    /** Called on throttle at the grid, or Enter. */
    arm(): void {
        if (this.state !== 'grid') return
        this.countdown = 0
        this.setState('countdown')
    }

    /** True while the cars must be held on the grid. */
    get holding(): boolean {
        return this.state === 'grid' || this.state === 'countdown'
    }

    /** Has this car (combatant id) taken the flag? */
    hasFinished(id: number): boolean {
        return this.finishers.some((finisher) => finisher.id === id)
    }

    // ------------------------------------------------------------------ update

    /** Once a frame, before the runs: the lights and the clock. */
    update(dt: number): void {
        if (this.state === 'countdown') this.updateCountdown(dt)
        if (this.state === 'running' || this.state === 'finished') this.clock += dt
    }

    /**
     * Every frame, after the runs: every car's progress (Standings). A rival reaching the full
     * distance takes the flag; a player's flag is their run's last lap (gated, so a cut lap doesn't
     * count), never their progress. The result closes once everyone is home, or `STRAGGLERS`
     * seconds after the first player home.
     */
    classify(cars: CarProgress[]): void {
        if (this.state !== 'running' && this.state !== 'finished') return
        const distance = this.laps * this.track.length
        for (const car of cars) {
            if (this.isPlayer(car.id) || car.progress === null || car.progress < distance) continue
            this.recordFinisher(car.id)
        }
        if (this.firstFlag === null || this.classification.length) return
        const out = cars.filter((car) => !this.hasFinished(car.id))
        if (out.length && this.clock - this.firstFlag < STRAGGLERS) return
        this.close(out, distance)
    }

    private updateCountdown(dt: number): void {
        this.countdown += dt
        const lit = Math.min(LIGHTS, Math.floor(this.countdown / COUNTDOWN_STEP) + 1)
        if (this.countdown < LIGHTS * COUNTDOWN_STEP) {
            this.events.emit('lights', lit, false)
            return
        }
        this.events.emit('lights', LIGHTS, true)
        this.events.emit('message', 'GO', 'go')
        this.clock = 0
        this.finishers = []
        this.classification = []
        this.firstFlag = null
        for (const run of this.runs) run.start()
        this.setState('running')
        // Lights off a moment later
        setTimeout(() => this.state === 'running' && this.events.emit('lights', 0, false), 1500)
    }

    /** A run closed its last lap: that player is home. The race is over for the players once all are. */
    flag(run: LapRun): number {
        const place = this.recordFinisher(run.id)
        if (this.firstFlag === null) this.firstFlag = this.clock
        if (this.runs.every((other) => other.done)) this.setState('finished')
        return place
    }

    /** A car home (once): its place. */
    private recordFinisher(id: number): number {
        const index = this.finishers.findIndex((finisher) => finisher.id === id)
        if (index >= 0) return index + 1
        const finisher = { id, time: this.clock }
        this.finishers.push(finisher)
        this.events.emit('finisher', finisher, this.finishers.length)
        return this.finishers.length
    }

    /**
     * The result closes: everyone home in flag order, then the cars still out by progress. A player
     * still out is placed with them, and their run ends there.
     */
    private close(out: CarProgress[], distance: number): void {
        const rows: Classified[] = this.finishers.map((finisher, i) => ({
            id: finisher.id,
            place: i + 1,
            time: finisher.time,
            projected: finisher.time,
            lapsDown: 0,
            finished: true,
        }))
        const clock = Math.max(this.clock, 1e-3)
        for (const car of [...out].sort((a, b) => (b.progress ?? -Infinity) - (a.progress ?? -Infinity))) {
            const progress = car.progress ?? 0
            const short = Math.max(0, distance - progress)
            // Its average pace so far (the grid sits a few metres behind the line, close enough)
            const pace = Math.max(progress / clock, 1)
            rows.push({
                id: car.id,
                place: rows.length + 1,
                time: null,
                projected: Math.max(clock, this.clock + short / pace),
                lapsDown: Math.floor(short / this.track.length),
                finished: false,
            })
        }
        this.classification = rows
        for (const run of this.runs) if (!run.done) run.cutOff(rows.find((row) => row.id === run.id)?.place ?? rows.length)
        if (this.state !== 'finished') this.setState('finished')
        this.events.emit('results', rows)
    }

    private setState(state: RaceState): void {
        this.state = state
        this.events.emit('state', state)
    }
}

/**
 * One player's race: the laps, sectors and gates their car has driven, wrong way, and their car's
 * best lap on this map. Fed the car's position every frame.
 */
export class LapRun {
    readonly events = new Emitter<RunEvents>()
    lap = 0
    /** Real-time seconds into the current lap (it stops at the flag). */
    lapTime = 0
    /** This race's laps so far, in order. */
    records: LapRecord[] = []
    /** This player's race, once they've taken the flag. */
    result: RaceResult | null = null
    lastLap: LapRecord | null = null
    best: LapRecord | null = null
    /** Best time of each sector (session + saved), for deltas. */
    bestSectors: (number | null)[]
    currentSectors: number[] = []
    /** Metres from the start line (0..length). */
    distance = 0
    /** Sample index the car is nearest to. */
    sampleIndex = 0
    wrongWay = false
    nextGate = 0
    /** Took the flag (or was placed when the result closed): on the cool-down lap. */
    done = false

    /** Seconds spent under the road, off the thing it runs over (TrackDef.sunk). */
    sunkFor = 0

    private missedWarned = -1
    private sectorStartTime = 0
    private wrongWayTimer = 0
    private lastGateDistance: number
    private storageKey: string

    constructor(
        private readonly race: Race,
        /** The player's combatant, as it appears among the finishers and in the classification. */
        readonly id: number,
        profile: string,
    ) {
        this.storageKey = `rcng.best.${race.mapId}.${profile}`
        this.bestSectors = race.track.sectorStarts.map(() => null)
        this.lastGateDistance = race.track.length - 9
        this.load()
    }

    /** Switch whose best lap and sectors are shown (car swap). */
    setProfile(profile: string): void {
        this.storageKey = `rcng.best.${this.race.mapId}.${profile}`
        this.best = null
        this.lastLap = null
        this.bestSectors = this.race.track.sectorStarts.map(() => null)
        this.load()
        this.reset()
        this.events.emit('profile', profile)
    }

    /** Back to the grid. */
    reset(): void {
        this.lap = 0
        this.lapTime = 0
        this.records = []
        this.result = null
        this.done = false
        this.nextGate = 0
        this.missedWarned = -1
        this.currentSectors = []
        this.lastGateDistance = this.race.track.length - 9
        this.wrongWay = false
        this.wrongWayTimer = 0
    }

    /** The green light: lap 1. */
    start(): void {
        this.lap = 1
        this.lapTime = 0
        this.records = []
        this.result = null
        this.done = false
        this.sectorStartTime = 0
        this.currentSectors = []
        this.nextGate = 0
    }

    /** Where to respawn: the last gate passed this lap, or the grid. */
    respawnDistance(): number {
        return this.lastGateDistance
    }

    update(dt: number, position: THREE.Vector3, velocity: THREE.Vector3): void {
        this.updateProgress(position, velocity, dt)
        if (this.race.state === 'running' && !this.done) this.lapTime += dt
    }

    private updateProgress(position: THREE.Vector3, velocity: THREE.Vector3, dt: number): void {
        const track = this.race.track
        // Local search follows the car; fall back to a global search after teleports
        let hit = track.nearestLocal(position.x, position.z, this.sampleIndex, 10)
        if (hit.distanceSq > 30 * 30) hit = track.nearest(position.x, position.z, 120) ?? hit
        const sample = track.samples[hit.index]
        const previous = this.distance
        const current = (sample.distance + THREE.MathUtils.clamp(hit.along, -track.spacing, track.spacing) + track.length) % track.length
        this.sampleIndex = hit.index
        this.distance = current

        // Wrong way: moving against the track for a while (not while down a hole under the road, a
        // rift the car is driving out of)
        const along = velocity.x * sample.tangent.x + velocity.z * sample.tangent.z
        const sunk = position.y < sample.position.y - track.sunk
        this.sunkFor = sunk ? this.sunkFor + dt : 0
        this.wrongWayTimer = along < -1.5 && !sunk ? this.wrongWayTimer + dt : Math.max(0, this.wrongWayTimer - dt * 2)
        const wrong = this.wrongWayTimer > 1.2
        if (wrong !== this.wrongWay) {
            this.wrongWay = wrong
            if (wrong) this.events.emit('message', 'WRONG WAY', 'warn')
        }

        if (this.race.state !== 'running' || this.done) return
        const gate = this.race.gates[this.nextGate]
        const onRoad = Math.abs(hit.lateral) < sample.width / 2 + 8
        let delta = current - previous
        if (delta < -track.length / 2) delta += track.length
        if (delta > track.length / 2) delta -= track.length
        if (!onRoad || delta <= 0 || delta > 12) return

        const finish = gate.distance >= track.length
        // Past the gate without crossing it (a cut, or a jump over it): tell the player once
        const past = (current - gate.distance + track.length) % track.length
        if (past > 25 && past < 150 && this.missedWarned !== this.nextGate) {
            this.missedWarned = this.nextGate
            this.events.emit('message', 'MISSED CHECKPOINT', 'warn')
        }
        const crossed = finish ? previous > track.length - 15 && current < 15 : previous < gate.distance && current >= gate.distance
        if (!crossed) return

        this.lastGateDistance = finish ? 0 : gate.distance
        if (gate.sectorEnd !== null) this.closeSector(gate.sectorEnd)
        if (finish) this.closeLap()
        else this.nextGate++
    }

    private closeSector(index: number): void {
        const time = this.lapTime - this.sectorStartTime
        this.sectorStartTime = this.lapTime
        this.currentSectors[index] = time
        const best = this.bestSectors[index]
        this.events.emit('sector', index, time, best)
        if (best === null || time < best) this.bestSectors[index] = time
    }

    private closeLap(): void {
        const record: LapRecord = { time: this.lapTime, sectors: [...this.currentSectors] }
        const isBest = !this.best || record.time < this.best.time
        this.lastLap = record
        this.records.push(record)
        if (isBest) {
            this.best = record
            this.save()
        }
        this.events.emit('lap', record, isBest)
        if (isBest) this.events.emit('message', 'BEST LAP', 'best')
        this.lap++
        this.lapTime = 0
        this.sectorStartTime = 0
        this.currentSectors = []
        this.nextGate = 0
        this.missedWarned = -1
        if (this.lap > this.race.laps) this.takeFlag()
    }

    /** The last lap closed: this player's race is over. Everyone else is timed home on the clock. */
    private takeFlag(): void {
        this.lap = this.race.laps + 1
        this.lapTime = 0
        this.done = true
        const place = this.race.flag(this)
        const best = this.records.reduce((a, b) => (b.time < a.time ? b : a))
        this.result = { place, time: this.race.clock, laps: [...this.records], best }
        this.events.emit('finish', this.result)
        this.events.emit('message', `FINISH ${ordinal(place)}`, place === 1 ? 'best' : 'go')
    }

    /** Still out when the result closed: placed by progress, and on the cool-down lap from here. */
    cutOff(place: number): void {
        this.done = true
        this.events.emit('message', `FINISH ${ordinal(place)}`, 'info')
    }

    private load(): void {
        try {
            // Best laps used to be per map only, set with Buggy 01 (the only car then): hand them to it.
            const legacy = `rcng.best.${this.race.mapId}`
            if (this.storageKey.endsWith('.buggy01') && localStorage.getItem(this.storageKey) === null && localStorage.getItem(legacy) !== null) {
                localStorage.setItem(this.storageKey, localStorage.getItem(legacy)!)
                localStorage.removeItem(legacy)
            }
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null') as LapRecord | null
            if (saved && typeof saved.time === 'number') {
                this.best = saved
                saved.sectors.forEach((time, i) => (this.bestSectors[i] = time ?? null))
            }
        } catch {
            // ignore corrupt storage
        }
    }

    private save(): void {
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(this.best))
        } catch {
            // storage may be unavailable (private mode)
        }
    }
}

/**
 * A car's best lap on a map from storage (seconds), or null: what the garage's lap step shows.
 * Read-only; a best lap kept under the old per-map key counts for Buggy 01, the only car then.
 */
export function bestLap(mapId: string, profile: string): number | null {
    try {
        const key = `rcng.best.${mapId}.${profile}`
        const raw = localStorage.getItem(key) ?? (profile === 'buggy01' ? localStorage.getItem(`rcng.best.${mapId}`) : null)
        const saved = JSON.parse(raw ?? 'null') as LapRecord | null
        return saved && typeof saved.time === 'number' ? saved.time : null
    } catch {
        return null
    }
}
