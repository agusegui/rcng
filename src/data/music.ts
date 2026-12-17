// The soundtrack (audio/Music.ts): each lap's song, and the mix. The songs are the files in
// audio/music/, named here without the extension.

export interface LapMusic {
    /** The lap's song. */
    track: string
    /** Its song in meme mode (the voice reactions on, in the meme pack: N), if it has one. */
    meme?: string
}

export const music = {
    /** By map id. The proving grid plays the first lap's. */
    laps: {
        redMesa: { track: 'dust-and-dynamite', meme: 'la-concha-de-tu-madrea' },
        mars: { track: 'martian-shuffle' },
        moon: { track: 'siren-in-the-void' },
    } satisfies Record<string, LapMusic> as Record<string, LapMusic>,
    /**
     * Each song's integrated loudness (LUFS, ffmpeg's ebur128). Every song plays as loud as
     * `reference`: a louder one is turned down by the difference.
     */
    loudness: {
        'la-concha-de-tu-madrea': -15.3,
        'dust-and-dynamite': -15.4,
        'martian-shuffle': -14.2,
        'siren-in-the-void': -15.7,
    } as Record<string, number>,
    reference: -15.3,
    /** The level on the mix's master, at `reference`: about 7 dB under the voice reactions, above the engines' hum. */
    level: 0.4,
    /** Under a voice reaction it dips to this share (0.4 ≈ -8 dB), so the words come through. */
    duck: 0.4,
    /** Fades (time constants, s): in at the green light and out at the paddock; the dip is quicker. */
    fade: 0.3,
    duckTime: 0.08,
}
