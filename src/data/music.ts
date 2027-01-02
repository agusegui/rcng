// The soundtrack (audio/Music.ts): each lap's song, the radio's stations, and the mix. The songs
// are the files in audio/music/, named here without the extension. Their lengths, loudness and
// shapes are measured by scripts/music-data.mjs.

export interface LapMusic {
    /** The lap's song: its LOCAL station. */
    track: string
    /** Its song in meme mode (?meme, with the voices on: N), if it has one: LOCAL then. */
    meme?: string
    /** The lap on the radio's lines: RED MESA, MARS. */
    label: string
}

export interface Song {
    name: string
    /** On the dock's row: DUST. */
    short: string
    /** Seconds. */
    length: number
    /** Integrated loudness (LUFS, ffmpeg's ebur128): every song plays as loud as `reference`. */
    loudness: number
    /** Its loudness over the song, as columns of lit cells (1–8): 16 on a card, 26 on the sheet. */
    card: number[]
    sheet: number[]
}

/**
 * What the radio plays on a lap: LOCAL (the lap's own song), one song on loop (by name), ALL (the
 * radio's songs, shuffled) or OFF.
 */
export type Station = 'local' | 'all' | 'off' | (string & {})

export const music = {
    /** By map id. The proving grid plays the first lap's. */
    laps: {
        redMesa: { track: 'dust-and-dynamite', meme: 'la-concha-de-tu-madrea', label: 'Red Mesa' },
        mars: { track: 'martian-shuffle', label: 'Mars' },
        moon: { track: 'siren-in-the-void', label: 'Moon' },
        // No song of its own yet: the first lap's
        desk: { track: 'dust-and-dynamite', label: 'The Desk' },
    } satisfies Record<string, LapMusic> as Record<string, LapMusic>,
    /** The radio's songs, in card order (the laps'). A meme song is a card only in meme mode. */
    radio: ['dust-and-dynamite', 'martian-shuffle', 'siren-in-the-void'],
    songs: {
        'dust-and-dynamite': { name: 'Dust and Dynamite', short: 'Dust', length: 154.4, loudness: -15.4, card: [5, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 8, 8, 7, 8, 6], sheet: [4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 6, 6, 7, 7, 8, 7, 7, 7, 8, 6, 6] },
        'la-concha-de-tu-madrea': { name: 'La Concha', short: 'Concha', length: 51.2, loudness: -15.3, card: [5, 6, 7, 7, 7, 7, 7, 5, 7, 6, 7, 8, 8, 7, 7, 8], sheet: [4, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 3, 6, 5, 5, 6, 7, 7, 7, 7, 7, 5, 6, 8, 6] },
        'martian-shuffle': { name: 'Martian Shuffle', short: 'Martian', length: 182, loudness: -14.2, card: [3, 4, 6, 5, 5, 6, 5, 6, 7, 7, 7, 6, 8, 8, 8, 8], sheet: [2, 3, 4, 5, 5, 5, 5, 5, 5, 6, 4, 6, 6, 7, 7, 7, 7, 6, 4, 8, 8, 8, 7, 8, 6, 8] },
        'siren-in-the-void': { name: 'Siren in the Void', short: 'Siren', length: 197.5, loudness: -15.7, card: [5, 6, 6, 6, 6, 5, 5, 5, 6, 6, 7, 7, 7, 7, 8, 7], sheet: [4, 5, 6, 6, 6, 6, 6, 6, 5, 5, 5, 6, 4, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 8, 7, 7] },
    } as Record<string, Song>,
    /** ALL's shape: the radio's songs back to back. */
    all: { card: [5, 5, 6, 7, 6, 5, 6, 7, 7, 8, 5, 5, 5, 6, 6, 7], sheet: [4, 5, 5, 6, 6, 6, 7, 4, 5, 5, 6, 6, 7, 6, 8, 8, 6, 5, 5, 5, 4, 5, 6, 6, 6, 7] },
    /** A louder song is turned down to this (LUFS). */
    reference: -15.3,
    /** The level on the mix's master, at `reference`: about 7 dB under the voices, above the engines' hum. */
    level: 0.4,
    /** Under a voice line it dips to this share (0.4 ≈ -8 dB), so the words come through. */
    duck: 0.4,
    /** Fades (time constants, s): in at the green light and out at the paddock; the dip is quicker. */
    fade: 0.3,
    duckTime: 0.08,
}
