// The soundtrack: each lap's song (data/music.ts; the files are in audio/music/), streamed through
// an <audio> element into the mix's master, so M mutes it with everything else. It starts from the
// top at the green light (on the proving grid, as you drive out), loops until the grid or the
// paddock, and dips under a voice reaction. Red Mesa has a meme song for meme mode (N: the voice
// reactions on, in the meme pack); N mid-race swaps it in or out. Y turns the music off and on
// (remembered).

import type { Sfx } from '../combat/Sfx'
import { music as tuning } from '../data/music'

const MUSIC_KEY = 'rcng.music'
/** The songs by name (the file's, without the extension), found at build time. */
const songs = new Map(
    Object.entries(import.meta.glob<string>('./music/*.{mp3,ogg,m4a}', { query: '?url', import: 'default', eager: true })).map(([path, url]) => [
        path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, ''),
        new URL(url, location.href).href,
    ]),
)

export class Music {
    /** Y: the soundtrack on or off. Off leaves the cars and the fight playing. */
    on = localStorage.getItem(MUSIC_KEY) !== 'off'
    private readonly element = new Audio()
    private gain: GainNode | null = null
    /** On the road with music wanted (since the green light): it plays unless it's off. */
    private rolling = false
    /** The lap (a map id) whose song plays. */
    private lap: string | null = null
    /** The song loaded (a name in `songs`), and the gain that brings it to the reference loudness. */
    private song: string | null = null
    private trim = 1

    constructor(private readonly sfx: Sfx) {
        const element = this.element
        element.preload = 'auto'
        element.loop = true
        // The first key or click: the element joins the mix (silent), and a play inside that gesture
        // lets the later ones (the green light, seconds on) start in browsers that want a gesture
        const unlock = () => {
            if (!this.connect()) return
            window.removeEventListener('keydown', unlock)
            window.removeEventListener('pointerdown', unlock)
            if (!this.rolling && element.src) element.play().then(() => void (this.rolling || element.pause()), () => {})
        }
        window.addEventListener('keydown', unlock)
        window.addEventListener('pointerdown', unlock)
    }

    /** The lap being raced: its song loads now, ready for the lights. */
    setLap(id: string): void {
        this.lap = id
        this.load()
    }

    /** The green light: the lap's song, from the top. */
    start(): void {
        this.rolling = true
        this.load()
        this.element.currentTime = 0
    }

    /** Back on the grid, or in the paddock: it fades out and pauses. */
    stop(): void {
        this.rolling = false
    }

    toggle(): boolean {
        this.on = !this.on
        localStorage.setItem(MUSIC_KEY, this.on ? 'on' : 'off')
        return this.on
    }

    /** Once a frame: the level follows (in, out, under a voice), and a song faded out pauses. */
    update(): void {
        const element = this.element
        const gain = this.gain
        if (!gain) return
        // Meme mode turned on or off mid-race: the other song, from the top, faded in
        if (this.load() && this.rolling) {
            gain.gain.cancelScheduledValues(gain.context.currentTime)
            gain.gain.setValueAtTime(0, gain.context.currentTime)
            element.currentTime = 0
        }
        const playing = this.rolling && this.on && this.song !== null
        const talking = this.sfx.talking
        const target = playing ? tuning.level * this.trim * (talking ? tuning.duck : 1) : 0
        gain.gain.setTargetAtTime(target, gain.context.currentTime, playing && talking ? tuning.duckTime : tuning.fade)
        if (playing && element.paused) element.play().catch(() => {})
        if (!playing && !element.paused && gain.gain.value < 0.003) element.pause()
    }

    /** The song the lap wants now (meme mode can change it). True when it's a different one, now loaded. */
    private load(): boolean {
        const lap = this.lap ? tuning.laps[this.lap] : undefined
        const name = lap ? (this.sfx.meme && lap.meme) || lap.track : null
        const url = name ? songs.get(name) : undefined
        if (!name || !url || name === this.song) return false
        this.song = name
        this.trim = 10 ** ((tuning.reference - (tuning.loudness[name] ?? tuning.reference)) / 20)
        this.element.src = url
        return true
    }

    /** Into the mix, once the audio runs (the first key or click). */
    private connect(): boolean {
        if (this.gain) return true
        const bus = this.sfx.bus
        if (!bus) return false
        this.gain = bus.context.createGain()
        this.gain.gain.value = 0
        bus.context.createMediaElementSource(this.element).connect(this.gain).connect(bus.master)
        return true
    }
}
