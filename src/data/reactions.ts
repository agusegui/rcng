// Voice reactions: a clip for a moment in the fight, heard from a player's seat. Each moment is a
// folder of clips in the voice pack, src/audio/voice/<pack>/<moment>/ (any mp3, ogg, wav or m4a):
// one plays at random, never the same one twice running, and a moment with none stays quiet.
// combat/Reactions.ts spots the moments, combat/Sfx.ts plays them.
//
// Packs: `safe`, proper sounds for playing in public (the default; no clips yet, so it's quiet),
// and `meme`, the home-made voices and noises, only for a link that asks: ?meme (or ?voices=meme).
// The meme pack is meme mode, and Red Mesa's soundtrack follows it (data/music.ts).
// scripts/voice-lines.mjs turns voice notes into clips. Clips come dry: the space around them (a
// room, sometimes an echo) is laid on as each one plays.

export type MomentId = 'great-shot' | 'took-a-hit' | 'they-low' | 'you-low' | 'wrecked-them' | 'got-wrecked'

export interface Moment {
    /** A clip cuts off a lower one that's still playing; it's dropped under an equal or higher one. */
    priority: number
    /** Seconds before the same seat hears it again. */
    cooldown: number
}

export const moments: Record<MomentId, Moment> = {
    /** The player lands a big hit: a rocket pair, a bomb, a hard ram (`reactionRules.bigHit`). */
    'great-shot': { priority: 3, cooldown: 4 },
    /** The player takes one. */
    'took-a-hit': { priority: 2, cooldown: 5 },
    /** A car the player hits is into its last quarter: finish it. */
    'they-low': { priority: 2, cooldown: 8 },
    /** The player's own hull is into its last quarter (once a life). */
    'you-low': { priority: 3, cooldown: 0 },
    /** The player wrecks a car. */
    'wrecked-them': { priority: 4, cooldown: 0 },
    /** The player is wrecked. */
    'got-wrecked': { priority: 4, cooldown: 0 },
}

export const reactionRules = {
    /** A big hit: this share of the car's hull or more... */
    bigHit: 0.2,
    /** ...within this many seconds (a rocket's direct hit and its blast, both rockets of a pair). */
    window: 0.4,
    /** Low: under this share of the hull. */
    low: 0.25,
}

/** What can follow a clip (audio/VoiceSpace.ts): nothing, a slapback, a canyon's repeats, a left-right delay. */
export type Echo = 'none' | 'slap' | 'canyon' | 'pingPong'

export const voice = {
    /** The pack when the URL doesn't name one: the public's. Memes are opt-in (?meme). */
    pack: 'safe',
    /** A clip's level on the mix's master (a blast peaks at about the same). */
    level: 0.8,
    /** The space every clip plays in (audio/VoiceSpace.ts). Clips come dry; this is new each play. */
    space: {
        /** The room around every clip: its send level (0.9 puts it about 12 dB under the voice). */
        room: 0.9,
        /** How often each echo follows a clip (weights). */
        echoes: { none: 4, slap: 2.5, canyon: 2, pingPong: 1.5 } satisfies Record<Echo, number>,
        /**
         * Each play's pitch, in semitones from the clip's (its speed follows, as on a turntable):
         * mostly within `spread`, and now and then (`wild.chance`) a jump of `from`–`to`, up to a
         * chipmunk or down to a slowed-down growl.
         */
        pitch: { spread: 2, wild: { chance: 0.15, from: 4, to: 7 } },
    },
}
