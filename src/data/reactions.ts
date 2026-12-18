// What the voices say, and when. Three groups, each moment a folder of clips in a pack,
// src/audio/voice/<pack>/<group>/<moment>/<voice>-<n>.mp3 (or ogg, wav, m4a): one plays at random,
// never the same one twice running, and a moment with none stays quiet.
//
//   announcer   the race, told to everyone: Are you ready when the cars line up, the count with
//               the red lights and a shout with the green, the second lap and the final lap
//               (race/RaceCalls.ts)
//   shoutouts   the fight's big calls: the kill callouts (data/callouts.ts, combat/Announcer.ts)
//               and a player's weapons going out, or a seeker coming for them (combat/Reactions.ts)
//   commentary  a player's moments: big hits, wrecks, low hull, a dodged seeker, a pass, the lead
//               (combat/Reactions.ts, race/RaceCalls.ts)
//
// Packs: `official` is the game's two voices, heard by everyone: a raspy rock MC (`rock`) and a
// cyborg metal alien (`cyborg`), mixed line by line. `meme` is the home-made voice notes, a layer
// on top for a link that asks: ?meme (or ?voices=meme). Red Mesa's soundtrack follows meme mode
// (data/music.ts). combat/Sfx.ts plays them, one line at a time; scripts/voice-lines.mjs cuts
// recordings into clips. Clips come dry: the space around them (a room, sometimes an echo) is
// laid on as each one plays.

export type Group = 'announcer' | 'shoutouts' | 'commentary'

export type MomentId =
    | 'ready'
    | 'three'
    | 'two'
    | 'one'
    | 'go'
    | 'lap-two'
    | 'final-lap'
    | 'first-blood'
    | 'double'
    | 'triple'
    | 'spree'
    | 'bombs-away'
    | 'seeker-away'
    | 'locked'
    | 'seeker-behind'
    | 'great-shot'
    | 'took-a-hit'
    | 'they-low'
    | 'you-low'
    | 'wrecked-them'
    | 'got-wrecked'
    | 'missed'
    | 'overtake'
    | 'lead'

/** What can follow a clip (audio/VoiceSpace.ts): nothing, a slapback, a canyon's repeats, a left-right delay. */
export type Echo = 'none' | 'slap' | 'canyon' | 'pingPong'

export interface Moment {
    group: Group
    /** A line cuts off a lower one that's still playing; it's dropped under an equal or higher one. */
    priority: number
    /** Seconds before the same seat hears it again. */
    cooldown: number
    /** Under an equal or higher line, waits for the voice to be free (`voice.wait`) instead of being dropped. */
    waits?: boolean
    /** Always this echo: the announcer is on the public address, a slapback off the stands. */
    echo?: Echo
}

const announcer = { group: 'announcer', cooldown: 0, echo: 'slap' } as const

export const moments: Record<MomentId, Moment> = {
    // ---------------------------------------------------------------- the lap announcer
    /** The cars line up on the grid. */
    ready: { ...announcer, priority: 5 },
    /** The red lights, one by one, and the green. */
    three: { ...announcer, priority: 10 },
    two: { ...announcer, priority: 10 },
    one: { ...announcer, priority: 10 },
    go: { ...announcer, priority: 10 },
    /** The first player into the second lap (a race of three or more). */
    'lap-two': { ...announcer, priority: 7, waits: true },
    /** The first player into the last lap. */
    'final-lap': { ...announcer, priority: 8, waits: true },

    // ---------------------------------------------------------------- battle shoutouts
    /** The race's first wreck, whoever did it. */
    'first-blood': { group: 'shoutouts', priority: 6, cooldown: 0, waits: true },
    /** A player's double or triple kill, and killing spree (data/callouts.ts). */
    double: { group: 'shoutouts', priority: 6, cooldown: 0, waits: true },
    triple: { group: 'shoutouts', priority: 7, cooldown: 0, waits: true },
    spree: { group: 'shoutouts', priority: 6, cooldown: 0, waits: true },
    /** A player drops a bomb. */
    'bombs-away': { group: 'shoutouts', priority: 2, cooldown: 12 },
    /** A player's homing rockets leave with a lock. */
    'seeker-away': { group: 'shoutouts', priority: 2, cooldown: 10 },
    /** A player's homing pods lock on (as the HUD's lock marker closes). */
    locked: { group: 'shoutouts', priority: 2, cooldown: 10 },
    /** Someone's homing rockets leave locked on a player. */
    'seeker-behind': { group: 'shoutouts', priority: 5, cooldown: 8 },

    // ---------------------------------------------------------------- commentary
    /** The player lands a big hit: a rocket pair, a bomb, a hard ram (`reactionRules.bigHit`). */
    'great-shot': { group: 'commentary', priority: 3, cooldown: 4 },
    /** The player takes one. */
    'took-a-hit': { group: 'commentary', priority: 2, cooldown: 5 },
    /** A car the player hits is into its last quarter: finish it. */
    'they-low': { group: 'commentary', priority: 2, cooldown: 8 },
    /** The player's own hull is into its last quarter (once a life). */
    'you-low': { group: 'commentary', priority: 3, cooldown: 0 },
    /** The player wrecks a car (a kill callout for the same wreck says it instead). */
    'wrecked-them': { group: 'commentary', priority: 4, cooldown: 0 },
    /** The player is wrecked. */
    'got-wrecked': { group: 'commentary', priority: 4, cooldown: 0 },
    /** Rockets locked on the player go off without touching them. */
    missed: { group: 'commentary', priority: 3, cooldown: 10 },
    /** The player gains a place and holds it. */
    overtake: { group: 'commentary', priority: 2, cooldown: 10 },
    /** The player takes the lead and holds it. */
    lead: { group: 'commentary', priority: 4, cooldown: 15 },
}

/**
 * Lines said as one run, in order. They stay in the voice the run started in, and each one cuts
 * the one before, whatever their priority. A line at or before the last one heard starts a new run.
 */
export const chains: MomentId[][] = [['ready', 'three', 'two', 'one', 'go']]

export const reactionRules = {
    /** A big hit: this share of the car's hull or more... */
    bigHit: 0.2,
    /** ...within this many seconds (a rocket's direct hit and its blast, both rockets of a pair). */
    window: 0.4,
    /** Low: under this share of the hull. */
    low: 0.25,
}

export type Pack = 'official' | 'meme'

/** How a pack's lines play, new each time (audio/VoiceSpace.ts). */
export interface PackStyle {
    /** How often each echo follows a line (weights), unless the moment has its own. */
    echoes: Record<Echo, number>
    /**
     * Each play's pitch, in semitones from the clip's (its speed follows, as on a turntable):
     * mostly within `spread`, and now and then (`wild.chance`) a jump of `from`–`to`, up to a
     * chipmunk or down to a slowed-down growl.
     */
    pitch: { spread: number; wild: { chance: number; from: number; to: number } }
}

export const voice = {
    /** Clips are found in every pack; meme mode's are fetched only for a link that asks (?meme). */
    packs: {
        /** The game's voices, as recorded: a room, sometimes a slapback or a canyon. */
        official: {
            echoes: { none: 5, slap: 3, canyon: 1.5, pingPong: 0 },
            pitch: { spread: 0, wild: { chance: 0, from: 0, to: 0 } },
        },
        /** The voice notes: echoes of every kind, and a turntable's wobble. */
        meme: {
            echoes: { none: 4, slap: 2.5, canyon: 2, pingPong: 1.5 },
            pitch: { spread: 2, wild: { chance: 0.15, from: 4, to: 7 } },
        },
    } satisfies Record<Pack, PackStyle>,
    /** Meme mode: the share of a moment's lines the voice notes say, when they have one for it. */
    memeShare: 0.5,
    /** A clip's level on the mix's master (a blast peaks at about the same). */
    level: 0.8,
    /** The room around every clip: its send level (0.9 puts it about 12 dB under the voice). */
    room: 0.9,
    /** Seconds a waiting line holds for the voice to be free before it's let go. */
    wait: 2.5,
}
