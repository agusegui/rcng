// Kill callouts on the message line: the announcer's essentials, since wrecks are few.
// combat/Announcer.ts decides when each one shows, and the voices shout it as it does: each
// callout is a battle shoutout (data/reactions.ts).
//
// - First blood: the race's first wreck, whoever did it, shown to everyone.
// - A double or triple kill: a player's wrecks within `window` seconds of each other.
// - A killing spree: a player's third wreck without being wrecked.

import type { MomentId } from './reactions'

export type CalloutId = 'firstBlood' | 'double' | 'triple' | 'spree'

/** On the message line (an inverted line: 17 characters at most). */
export const callouts: Record<CalloutId, string> = {
    firstBlood: 'FIRST BLOOD',
    double: 'DOUBLE KILL',
    triple: 'TRIPLE KILL',
    spree: 'KILLING SPREE',
}

/** The shoutout the voices give each one. */
export const calloutVoices: Record<CalloutId, MomentId> = {
    firstBlood: 'first-blood',
    double: 'double',
    triple: 'triple',
    spree: 'spree',
}

export const calloutRules = {
    /** Seconds between wrecks that still count as one double or triple kill. */
    window: 12,
    /** Wrecks without being wrecked for a killing spree. */
    spree: 3,
}
