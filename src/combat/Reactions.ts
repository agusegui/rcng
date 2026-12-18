// The fight's moments as a player's seat hears them (data/reactions.ts), spotted from Combat's
// hits and wrecks, and its weapons: a player's bomb dropping, a lock, homing rockets leaving, a
// seeker coming for a player, or missing them. A hit gives each seat one moment at most (the one
// that matters most), and a moment waits out its cooldown per seat. The kill callouts are
// combat/Announcer.ts's, the race's calls race/RaceCalls.ts's.

import { Emitter } from '../core/Emitter'
import { moments, reactionRules, type MomentId } from '../data/reactions'
import type { Combat } from './Combat'
import type { Combatant } from './Combatant'

/** Hull lost in quick succession: hits within `reactionRules.window` of the first add up. */
interface Burst {
    from: number
    sum: number
    called: boolean
}

export class Reactions {
    readonly events = new Emitter<{ moment: [id: MomentId, seat: Combatant] }>()
    /** Bursts dealt (attacker → target) and taken (by target). */
    private readonly dealt = new Map<string, Burst>()
    private readonly taken = new Map<Combatant, Burst>()
    /** Cars whose low hull has been called this life. */
    private readonly low = new Set<Combatant>()
    /** When each seat last heard each moment. */
    private readonly heard = new Map<string, number>()

    constructor(combat: Combat) {
        combat.events.on('hit', (target, by, amount) => this.hit(target, by, amount))
        combat.events.on('wreck', (victim, by) => this.wreck(victim, by))
        combat.events.on('respawn', (c) => this.low.delete(c))
        combat.events.on('fire', (by, slot, target) => this.fire(by, slot, target))
        combat.events.on('lock', (by) => by.isPlayer && this.call('locked', by, performance.now() / 1000))
        combat.events.on('miss', (target) => target.isPlayer && this.call('missed', target, performance.now() / 1000))
    }

    /** A new race: every car whole, nothing heard yet. */
    reset(): void {
        this.dealt.clear()
        this.taken.clear()
        this.low.clear()
        this.heard.clear()
    }

    private hit(target: Combatant, by: Combatant | null, amount: number): void {
        const now = performance.now() / 1000
        // Going low happens once a life, a big hit any time: when one hit does both, low is heard
        const low = target.hull > 0 && target.hull < reactionRules.low * target.maxHull && !this.low.has(target)
        if (low && (target.isPlayer || by?.isPlayer)) this.low.add(target)
        if (target.isPlayer) {
            const big = this.big(this.taken, target, target, amount, now)
            if (low) this.call('you-low', target, now)
            else if (big) this.call('took-a-hit', target, now)
        }
        if (by && by !== target && by.isPlayer) {
            const big = this.big(this.dealt, `${by.id}>${target.id}`, target, amount, now)
            if (low) this.call('they-low', by, now)
            else if (big) this.call('great-shot', by, now)
        }
    }

    private wreck(victim: Combatant, by: Combatant | null): void {
        const now = performance.now() / 1000
        this.low.delete(victim)
        if (victim.isPlayer) this.call('got-wrecked', victim, now)
        if (by && by !== victim && by.isPlayer) this.call('wrecked-them', by, now)
    }

    /** A player's bomb or homing rockets going out; homing rockets leaving locked on a player. */
    private fire(by: Combatant, slot: 'rockets' | 'bombs', target: Combatant | null): void {
        const now = performance.now() / 1000
        if (by.isPlayer && slot === 'bombs') this.call('bombs-away', by, now)
        if (by.isPlayer && target) this.call('seeker-away', by, now)
        if (target?.isPlayer && target !== by) this.call('seeker-behind', target, now)
    }

    /** Adds a hit to its burst: true the moment the burst becomes a big hit on `target`. */
    private big<K>(bursts: Map<K, Burst>, key: K, target: Combatant, amount: number, now: number): boolean {
        let burst = bursts.get(key)
        if (!burst || now - burst.from > reactionRules.window) bursts.set(key, (burst = { from: now, sum: 0, called: false }))
        burst.sum += amount
        if (burst.called || burst.sum < reactionRules.bigHit * target.maxHull) return false
        return (burst.called = true)
    }

    private call(id: MomentId, seat: Combatant, now: number): void {
        const key = `${id}:${seat.id}`
        if (now - (this.heard.get(key) ?? -Infinity) < moments[id].cooldown) return
        this.heard.set(key, now)
        this.events.emit('moment', id, seat)
    }
}
