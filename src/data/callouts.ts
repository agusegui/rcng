// Kill callouts: the announcer's essentials, since wrecks are few. combat/Announcer.ts decides
// when each one plays, combat/Sfx.ts sounds it and the HUD's message line shows it.
//
// - First blood: the race's first wreck, whoever did it, called for everyone.
// - A double or triple kill: a player's wrecks within `window` seconds of each other.
// - A killing spree: a player's third wreck without being wrecked.
//
// A recording of the line plays on its own, as recorded: drop it in src/audio/callouts/ named
// after the line's `recording` (first-blood.mp3, double-kill.ogg, ... any of mp3, ogg, wav, m4a).
// That folder stays out of git. Without one, the line is a synthesised stinger (a punch per hit,
// rising, then a low chord in the hall) and then the browser's own voice speaks it.

export type CalloutId = 'firstBlood' | 'double' | 'triple' | 'spree'

export interface Callout {
    /** On the message line (an inverted line: 17 characters at most). */
    text: string
    /** Spoken. */
    say: string
    /** Punches in the stinger, and how far up its chord sits (semitones). */
    hits: number
    lift: number
    /** The recording's name in src/audio/callouts/, without its extension. */
    recording: string
}

export const callouts: Record<CalloutId, Callout> = {
    firstBlood: { text: 'FIRST BLOOD', say: 'First blood!', hits: 1, lift: 0, recording: 'first-blood' },
    double: { text: 'DOUBLE KILL', say: 'Double kill!', hits: 2, lift: 2, recording: 'double-kill' },
    triple: { text: 'TRIPLE KILL', say: 'Triple kill!', hits: 3, lift: 4, recording: 'triple-kill' },
    spree: { text: 'KILLING SPREE', say: 'Killing spree!', hits: 2, lift: 5, recording: 'killing-spree' },
}

export const calloutRules = {
    /** Seconds between wrecks that still count as one double or triple kill. */
    window: 12,
    /** Wrecks without being wrecked for a killing spree. */
    spree: 3,
}

/** The spoken line: the first of these voices the browser has (by name), deep and unhurried. */
export const calloutVoice = {
    prefer: ['Daniel', 'Google UK English Male', 'Arthur', 'Oliver', 'Aaron', 'Fred', 'Alex'],
    pitch: 0.6,
    rate: 0.85,
    /** Speech isn't on the mix's master: this sets it against the game's sounds. */
    volume: 0.45,
    /** A recording's level on the master (a blast peaks at about the same). */
    recording: 0.8,
}
