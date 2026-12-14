// Kill callouts (data/callouts.ts): first blood for the race's first wreck, shown to everyone,
// then the players' own runs: a double or triple kill (wrecks close together) and a killing spree
// (three wrecks without being wrecked). Rivals' runs aren't called.

import { Emitter } from '../core/Emitter'
import { calloutRules, type CalloutId } from '../data/callouts'
import type { Combat } from './Combat'
import type { Combatant } from './Combatant'

interface Run {
    /** Wrecks in the current burst, and when the last one was (s). */
    burst: number
    at: number
    /** Wrecks since this car was last wrecked. */
    streak: number
}

export class Announcer {
    readonly events = new Emitter<{ callout: [id: CalloutId, by: Combatant] }>()
    private blooded = false
    private readonly runs = new Map<Combatant, Run>()

    constructor(combat: Combat) {
        combat.events.on('wreck', (victim, by) => this.wreck(victim, by))
    }

    /** A new race: first blood is up for grabs again, every run starts over. */
    reset(): void {
        this.blooded = false
        this.runs.clear()
    }

    private wreck(victim: Combatant, by: Combatant | null): void {
        this.runs.delete(victim)
        if (!by || by === victim) return
        const now = performance.now() / 1000
        const run = this.runs.get(by) ?? { burst: 0, at: -Infinity, streak: 0 }
        run.burst = now - run.at < calloutRules.window ? run.burst + 1 : 1
        run.at = now
        run.streak++
        this.runs.set(by, run)

        let id: CalloutId | null = null
        if (!this.blooded) {
            this.blooded = true
            id = 'firstBlood'
        } else if (!by.isPlayer) return
        else if (run.burst === 3) id = 'triple'
        else if (run.burst === 2) id = 'double'
        else if (run.streak === calloutRules.spree) id = 'spree'
        if (id) this.events.emit('callout', id, by)
    }
}
