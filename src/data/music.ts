// The soundtrack's mix (audio/Music.ts). The tracks themselves are the files in audio/music/,
// played in file-name order.

export const music = {
    /**
     * Its level on the mix's master. The first track is about -15 LUFS: at 0.4 it sits about 7 dB
     * under the voice reactions, above the engines' hum.
     */
    level: 0.4,
    /** Under a voice reaction it dips to this share (0.4 ≈ -8 dB), so the words come through. */
    duck: 0.4,
    /** Fades (time constants, s): in at the green light and out at the paddock; the dip is quicker. */
    fade: 0.3,
    duckTime: 0.08,
}
