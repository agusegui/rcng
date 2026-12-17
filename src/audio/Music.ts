// The soundtrack: the tracks in audio/music/ (in file-name order), streamed through an <audio>
// element into the mix's master, so M mutes it with everything else. It starts from the top at the
// green light (on the proving grid, as you drive out), plays the list round until the grid or the
// paddock, and dips under a voice reaction. Y turns it off and on (remembered).

import type { Sfx } from '../combat/Sfx'
import { music as tuning } from '../data/music'

const MUSIC_KEY = 'rcng.music'
/** The tracks, found at build time (and as they're added, in dev). */
const tracks = Object.entries(import.meta.glob<string>('./music/*.{mp3,ogg,m4a}', { query: '?url', import: 'default', eager: true }))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, url]) => new URL(url, location.href).href)

export class Music {
    /** Y: the soundtrack on or off. Off leaves the cars and the fight playing. */
    on = localStorage.getItem(MUSIC_KEY) !== 'off'
    private readonly element: HTMLAudioElement | null = tracks.length ? new Audio() : null
    private gain: GainNode | null = null
    /** On the road with music wanted (since the green light): it plays unless it's off. */
    private rolling = false
    /** The track playing (an index into `tracks`); -1 before the first green light. */
    private index = -1

    constructor(private readonly sfx: Sfx) {
        const element = this.element
        if (!element) return
        element.preload = 'auto'
        element.loop = tracks.length === 1
        element.src = tracks[0]
        element.addEventListener('ended', () => this.select(this.index + 1))
        // The first key or click: the element joins the mix (silent), and a play inside that gesture
        // lets the later ones (the green light, seconds on) start in browsers that want a gesture
        const unlock = () => {
            if (!this.connect()) return
            window.removeEventListener('keydown', unlock)
            window.removeEventListener('pointerdown', unlock)
            if (!this.rolling) element.play().then(() => void (this.rolling || element.pause()), () => {})
        }
        window.addEventListener('keydown', unlock)
        window.addEventListener('pointerdown', unlock)
    }

    /** The green light: the next track, from the top. */
    start(): void {
        if (!this.element) return
        this.rolling = true
        this.select(this.index + 1)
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

    /** Once a frame: the level follows (in, out, under a voice), and a track faded out pauses. */
    update(): void {
        const element = this.element
        const gain = this.gain
        if (!element || !gain) return
        const playing = this.rolling && this.on
        const talking = this.sfx.talking
        const target = playing ? tuning.level * (talking ? tuning.duck : 1) : 0
        gain.gain.setTargetAtTime(target, gain.context.currentTime, playing && talking ? tuning.duckTime : tuning.fade)
        if (playing && element.paused) element.play().catch(() => {})
        if (!playing && !element.paused && gain.gain.value < 0.003) element.pause()
    }

    private select(index: number): void {
        const element = this.element
        if (!element) return
        this.index = index % tracks.length
        if (element.src !== tracks[this.index]) element.src = tracks[this.index] // the next frame's update plays it
    }

    /** Into the mix, once the audio runs (the first key or click). */
    private connect(): boolean {
        if (this.gain) return true
        const bus = this.sfx.bus
        if (!bus || !this.element) return false
        this.gain = bus.context.createGain()
        this.gain.gain.value = 0
        bus.context.createMediaElementSource(this.element).connect(this.gain).connect(bus.master)
        return true
    }
}
