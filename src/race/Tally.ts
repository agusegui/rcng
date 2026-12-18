// What each car did in a race, for the cup's pay (src/data/economy.ts): the cars it wrecked, the
// times it was wrecked, first blood (the race's first wreck by a rival hand, as the announcer
// calls it) and the fastest lap, line to line. Counted from the green light; a restart or the
// paddock clears it.

import type { Combat } from '../combat/Combat'
import type { RacerId, Tally } from '../data/economy'
import type { Classified } from './Race'
import type { Standings } from './Standings'

export interface RaceSummary {
    tallies: Tally[]
    /** Each car's laps (seconds), by combatant id. */
    laps: Map<number, number[]>
    /** The race's quickest lap and whose it was. */
    fastest: { id: number; time: number } | null
}

export class RaceTally {
    /** Counting: lights out to the flag's results. */
    counting = false
    private readonly wrecks = new Map<number, number>()
    private readonly wrecked = new Map<number, number>()
    private firstBlood: number | null = null

    constructor(combat: Combat) {
        combat.events.on('wreck', (victim, by) => {
            if (!this.counting) return
            this.wrecked.set(victim.id, (this.wrecked.get(victim.id) ?? 0) + 1)
            if (!by || by === victim) return
            this.wrecks.set(by.id, (this.wrecks.get(by.id) ?? 0) + 1)
            this.firstBlood ??= by.id
        })
    }

    /** Back to the grid: nothing counted. */
    reset(): void {
        this.counting = false
        this.wrecks.clear()
        this.wrecked.clear()
        this.firstBlood = null
    }

    /** Close the race: every classified car's tally (`racerOf` names it; null leaves it unpaid). */
    close(rows: Classified[], standings: Standings, laps: number, racerOf: (id: number) => RacerId | null): RaceSummary {
        this.counting = false
        const times = new Map(rows.map((row) => [row.id, standings.lapTimes(row.id, laps)]))
        let fastest: RaceSummary['fastest'] = null
        for (const [id, list] of times) for (const time of list) if (!fastest || time < fastest.time) fastest = { id, time }
        const tallies: Tally[] = []
        for (const row of rows) {
            const racer = racerOf(row.id)
            if (!racer) continue
            tallies.push({
                racer,
                place: row.place,
                wrecks: this.wrecks.get(row.id) ?? 0,
                wrecked: this.wrecked.get(row.id) ?? 0,
                firstBlood: this.firstBlood === row.id,
                fastestLap: fastest?.id === row.id,
            })
        }
        return { tallies, laps: times, fastest }
    }
}
