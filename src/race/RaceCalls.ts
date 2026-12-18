// The lap announcer and the running order's calls (data/reactions.ts): Are you ready once the
// cars sit on the grid, three, two, one with the red lights and a shout with the green, then the
// second lap and the final lap as the first player starts each. On the road, a player who gains
// a place and holds it: into the lead, or a pass. The voices say them (combat/Sfx.ts).

import { Emitter } from '../core/Emitter'
import { moments, type MomentId } from '../data/reactions'
import type { Race } from './Race'
import type { Standings } from './Standings'

/** The red lights' calls, in order. */
const COUNT: MomentId[] = ['three', 'two', 'one']
/** Seconds on the grid before the announcer asks. */
const ASK = 0.6
/** Seconds after the green before passes count (the start's jostle). */
const SETTLE = 3
/** Seconds a new place must hold to be called (side by side, it swaps back and forth). */
const HOLD = 1.2

interface Place {
    /** The place last settled, and the one seen now, since when (s). */
    held: number
    seen: number
    since: number
}

export class RaceCalls {
    readonly events = new Emitter<{ moment: [id: MomentId] }>()
    /** Red lights called so far (4 once the green is). */
    private lit = 0
    /** When the cars lined up, until the announcer has asked (s). */
    private gridAt: number | null = null
    private greenAt = 0
    /** Laps called this race. */
    private readonly laps = new Set<number>()
    /** Each player's place (by combatant id), and when each heard each call last. */
    private readonly places = new Map<number, Place>()
    private readonly heard = new Map<string, number>()

    constructor(private readonly race: Race) {
        race.events.on('state', (state) => state === 'grid' && this.reset())
        race.events.on('lights', (count, green) => this.lights(count, green))
    }

    /** The cars are back on the grid: a new race to call. */
    private reset(): void {
        this.lit = 0
        this.gridAt = performance.now() / 1000
        this.laps.clear()
        this.places.clear()
        this.heard.clear()
    }

    private lights(count: number, green: boolean): void {
        if (green) {
            if (this.lit < 4) this.events.emit('moment', 'go')
            this.lit = 4
            this.gridAt = null
            this.greenAt = performance.now() / 1000
        } else if (count === 0) this.lit = 0
        else if (count > this.lit) {
            this.lit = count
            this.gridAt = null
            this.events.emit('moment', COUNT[count - 1])
        }
    }

    /** A player closed lap `closed`: the next one is called the first time any player starts it. */
    lap(closed: number): void {
        const next = closed + 1
        if (next > this.race.laps || this.laps.has(next)) return
        this.laps.add(next)
        if (next === this.race.laps) this.events.emit('moment', 'final-lap')
        else if (next === 2) this.events.emit('moment', 'lap-two')
    }

    /** Every frame on the road: the question on the grid, then the players' places (`players`: combatant ids still racing). */
    update(players: readonly number[], standings: Standings): void {
        const now = performance.now() / 1000
        if (this.race.state === 'grid' && this.gridAt !== null && now - this.gridAt > ASK) {
            this.gridAt = null
            this.events.emit('moment', 'ready')
        }
        if (this.race.state !== 'running' || now - this.greenAt < SETTLE || standings.order.length < 2) return
        for (const id of players) {
            const current = standings.positionOf(id)
            if (current === null) continue
            const place = this.places.get(id)
            if (!place) {
                this.places.set(id, { held: current, seen: current, since: now })
                continue
            }
            if (current !== place.seen) {
                place.seen = current
                place.since = now
                continue
            }
            if (current === place.held || now - place.since < HOLD) continue
            const gained = current < place.held
            place.held = current
            if (gained) this.call(current === 1 ? 'lead' : 'overtake', id, now)
        }
    }

    private call(id: MomentId, player: number, now: number): void {
        const key = `${id}:${player}`
        if (now - (this.heard.get(key) ?? -Infinity) < moments[id].cooldown) return
        this.heard.set(key, now)
        this.events.emit('moment', id)
    }
}
