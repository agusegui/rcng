// The fight's sounds, synthesised with WebAudio (no files): filtered noise bursts for the guns,
// a hiss for rockets, a low thump and rumble for blasts. Quiet by default; M mutes (remembered).
// Audio starts on the first key or click (browsers keep it locked until then). The cars' own
// voices (engines, whines, tyres) run on the same master: audio/CarAudio.ts. Kill callouts
// (data/callouts.ts) play their recording, or else a stinger in a hall and a spoken line.

import { hall } from '../audio/hall'
import { callouts, calloutVoice, type CalloutId } from '../data/callouts'
import type { SurfaceId } from '../data/surfaces'

const MUTE_KEY = 'rcng.mute'
/** Callout recordings in audio/callouts/, found at build time (and as they're added, in dev). */
const recordingUrls = import.meta.glob<string>('../audio/callouts/*.{mp3,ogg,wav,m4a}', { query: '?url', import: 'default', eager: true })

export class Sfx {
    private context: AudioContext | null = null
    private master: GainNode | null = null
    private noise: AudioBuffer | null = null
    private lastShot = 0
    private slideGain: GainNode | null = null
    private slideFilter: BiquadFilterNode | null = null
    /** The callouts' hall, made on the first one. */
    private room: ConvolverNode | null = null
    /** Callout recordings, decoded (audio/callouts/). */
    private readonly recordings = new Map<CalloutId, AudioBuffer>()
    muted = localStorage.getItem(MUTE_KEY) === '1' || new URLSearchParams(location.search).has('mute')

    constructor() {
        const unlock = () => {
            this.start()
            if (this.context?.state === 'suspended') void this.context.resume()
        }
        window.addEventListener('keydown', unlock)
        window.addEventListener('pointerdown', unlock)
    }

    private start(): void {
        if (this.context) return
        const context = new AudioContext()
        const master = context.createGain()
        master.gain.value = this.muted ? 0 : 0.32
        master.connect(context.destination)
        const noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
        const data = noise.getChannelData(0)
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
        this.context = context
        this.master = master
        this.noise = noise
        this.loadRecordings(context)
    }

    /** The running context and its master, for the car voices (null until the first key or click). */
    get bus(): { context: AudioContext; master: GainNode } | null {
        return this.context && this.master ? { context: this.context, master: this.master } : null
    }

    toggleMute(): boolean {
        this.muted = !this.muted
        localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0')
        if (this.master && this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.32, this.context.currentTime, 0.02)
        return this.muted
    }

    /** Filtered noise with an attack/decay envelope; `sweep` slides the filter to that frequency. */
    private burst(volume: number, duration: number, type: BiquadFilterType, frequency: number, q = 1, sweep?: number, delay = 0): void {
        const context = this.context
        if (!context || !this.master || !this.noise || this.muted || volume < 0.01) return
        const t = context.currentTime + delay
        const source = context.createBufferSource()
        source.buffer = this.noise
        source.playbackRate.value = 0.8 + Math.random() * 0.4
        const filter = context.createBiquadFilter()
        filter.type = type
        filter.frequency.setValueAtTime(frequency, t)
        if (sweep) filter.frequency.exponentialRampToValueAtTime(sweep, t + duration)
        filter.Q.value = q
        const gain = context.createGain()
        gain.gain.setValueAtTime(0, t)
        gain.gain.linearRampToValueAtTime(volume, t + 0.004)
        gain.gain.exponentialRampToValueAtTime(0.0005, t + duration)
        source.connect(filter).connect(gain).connect(this.master)
        source.start(t, Math.random() * 0.5)
        source.stop(t + duration + 0.05)
    }

    /** A low sine thump (blasts, drops). */
    private thump(volume: number, from: number, to: number, duration: number, delay = 0): void {
        const context = this.context
        if (!context || !this.master || this.muted || volume < 0.01) return
        const t = context.currentTime + delay
        const osc = context.createOscillator()
        osc.frequency.setValueAtTime(from, t)
        osc.frequency.exponentialRampToValueAtTime(to, t + duration)
        const gain = context.createGain()
        gain.gain.setValueAtTime(volume, t)
        gain.gain.exponentialRampToValueAtTime(0.0005, t + duration)
        osc.connect(gain).connect(this.master)
        osc.start(t)
        osc.stop(t + duration + 0.05)
    }

    /** `near`: 1 at the listener, 0 far away. */
    shot(kind: string, near: number): void {
        const now = this.context?.currentTime ?? 0
        if (now - this.lastShot < 0.03) return // the rotary would otherwise stack dozens a second
        this.lastShot = now
        const v = 0.55 * near
        if (kind === 'buzzsaw') this.burst(v * 0.8, 0.05, 'bandpass', 2400, 0.8)
        else this.burst(v, 0.07, 'bandpass', kind === 'twin' ? 1500 : 1800, 0.9, 700)
    }

    rocket(near: number): void {
        this.burst(0.5 * near, 0.5, 'bandpass', 900, 0.7, 3200)
        this.burst(0.3 * near, 0.25, 'lowpass', 400, 0.7)
    }

    drop(near: number): void {
        this.thump(0.35 * near, 180, 60, 0.12)
        this.burst(0.2 * near, 0.06, 'highpass', 2500)
    }

    boom(size: number, near: number): void {
        this.thump(0.9 * near, 120, 30, 0.7 + size * 0.15)
        this.burst(0.8 * near, 0.9 + size * 0.2, 'lowpass', 1400, 0.6, 120)
        this.burst(0.35 * near, 0.25, 'highpass', 1800, 0.6, undefined, 0.02)
    }

    hit(): void {
        this.burst(0.35, 0.04, 'highpass', 3500, 1.2)
    }

    clank(near: number): void {
        this.burst(0.4 * near, 0.12, 'bandpass', 900, 6)
    }

    /** A turbo charge lighting: a thud of shove and a rising whoosh. */
    turbo(): void {
        this.thump(0.3, 90, 45, 0.25)
        this.burst(0.3, 0.8, 'bandpass', 450, 1.4, 2600)
    }

    dry(): void {
        this.burst(0.25, 0.03, 'highpass', 5000, 2)
    }

    /**
     * The slide (data/drift.ts), every frame: a looped hiss that swells with how far the tail is
     * out, a soft squeal on tarmac and a gravel rush elsewhere. Each call holds it for 0.3 s, so it
     * falls silent by itself when the frames stop (a hidden tab).
     */
    slide(amount: number, surface: SurfaceId): void {
        const context = this.context
        if (!context || !this.master || !this.noise) return
        if (!this.slideGain || !this.slideFilter) {
            const source = context.createBufferSource()
            source.buffer = this.noise
            source.loop = true
            this.slideFilter = context.createBiquadFilter()
            this.slideFilter.type = 'bandpass'
            this.slideGain = context.createGain()
            this.slideGain.gain.value = 0
            source.connect(this.slideFilter).connect(this.slideGain).connect(this.master)
            source.start()
        }
        const t = context.currentTime
        const tarmac = surface === 'asphalt'
        const volume = surface === 'ice' ? 0 : amount * (tarmac ? 0.08 : 0.16)
        const gain = this.slideGain.gain
        gain.cancelScheduledValues(t)
        gain.setTargetAtTime(volume, t, 0.05)
        gain.setTargetAtTime(0, t + 0.3, 0.08)
        this.slideFilter.frequency.setTargetAtTime(tarmac ? 1300 : 600, t, 0.1)
        this.slideFilter.Q.setTargetAtTime(tarmac ? 3 : 0.8, t, 0.1)
    }

    /** A turbo's blow-off valve as the throttle shuts on boost: a short sigh. */
    blowOff(near: number): void {
        this.burst(0.16 * near, 0.32, 'bandpass', 2600, 0.9, 1200)
    }

    /** Landing a jump: the springs bottoming out, `strength` 0..1. */
    land(strength: number): void {
        this.thump(0.12 + 0.3 * strength, 95, 38, 0.16 + 0.1 * strength)
        this.burst(0.08 + 0.14 * strength, 0.1, 'lowpass', 900, 0.8)
    }

    /** The transfer case: a metal clunk, deeper going into low range. */
    shift(low: boolean): void {
        this.thump(0.3, low ? 120 : 170, low ? 55 : 90, 0.12)
        this.burst(0.3, 0.09, 'bandpass', low ? 700 : 1000, 5)
        this.burst(0.18, 0.06, 'bandpass', low ? 1100 : 1500, 6, undefined, low ? 0.32 : 0.2)
    }

    /**
     * A kill callout. Its recording, if one is in audio/callouts/, plays on its own as recorded.
     * Otherwise: a punch per hit, each a step higher, a low chord ringing in the hall, then the
     * line spoken.
     */
    callout(id: CalloutId): void {
        const context = this.context
        const master = this.master
        if (!context || !master || this.muted) return
        const recording = this.recordings.get(id)
        if (recording) {
            const source = context.createBufferSource()
            source.buffer = recording
            const gain = context.createGain()
            gain.gain.value = calloutVoice.recording
            source.connect(gain).connect(master)
            source.start()
            return
        }
        const line = callouts[id]
        const step = 0.13
        for (let i = 0; i < line.hits; i++) {
            const lift = 2 ** ((line.lift + 2 * i) / 12)
            this.thump(0.5, 140 * lift, 48 * lift, 0.4, 0.02 + i * step)
            this.burst(0.22, 0.16, 'lowpass', 1100 * lift, 0.7, 300, 0.02 + i * step)
        }
        // The chord: root, fifth and octave on soft saws, under a low lid
        const t = context.currentTime + 0.02 + (line.hits - 1) * step
        const room = this.hall(context, master)
        const lid = context.createBiquadFilter()
        lid.type = 'lowpass'
        lid.frequency.setValueAtTime(900, t)
        lid.frequency.exponentialRampToValueAtTime(300, t + 1.2)
        lid.Q.value = 0.7
        const gain = context.createGain()
        gain.gain.setValueAtTime(0, t)
        gain.gain.linearRampToValueAtTime(0.08, t + 0.03)
        gain.gain.exponentialRampToValueAtTime(0.0005, t + 1.4)
        lid.connect(gain)
        gain.connect(master)
        gain.connect(room)
        const root = 73.4 * 2 ** ((line.lift + 2 * (line.hits - 1)) / 12) // from D2
        for (const ratio of [1, 1.5, 2]) {
            const osc = context.createOscillator()
            osc.type = 'sawtooth'
            osc.frequency.value = root * ratio
            osc.connect(lid)
            osc.start(t)
            osc.stop(t + 1.5)
        }
        window.setTimeout(() => this.speak(line.say), (t - context.currentTime + 0.12) * 1000)
    }

    private hall(context: AudioContext, master: GainNode): ConvolverNode {
        if (this.room) return this.room
        const room = context.createConvolver()
        room.buffer = hall(context)
        const level = context.createGain()
        level.gain.value = 0.6
        room.connect(level).connect(master)
        return (this.room = room)
    }

    /** Decode whichever callout recordings are in audio/callouts/, once the audio starts. */
    private loadRecordings(context: AudioContext): void {
        for (const [id, line] of Object.entries(callouts) as [CalloutId, (typeof callouts)[CalloutId]][]) {
            const url = Object.entries(recordingUrls).find(([path]) => path.split('/').pop()!.replace(/\.[^.]+$/, '') === line.recording)?.[1]
            if (!url) continue
            fetch(url)
                .then((response) => response.arrayBuffer())
                .then((data) => context.decodeAudioData(data))
                .then((buffer) => this.recordings.set(id, buffer))
                .catch((error) => console.warn(`Callout recording ${line.recording} unreadable, synthesising it instead:`, error))
        }
    }

    /** The browser's own voice, deep and unhurried (data/callouts.ts `calloutVoice`). */
    private speak(text: string): void {
        if (this.muted || !('speechSynthesis' in window)) return
        const utterance = new SpeechSynthesisUtterance(text)
        const voices = speechSynthesis.getVoices()
        const voice =
            calloutVoice.prefer.map((name) => voices.find((v) => v.name.startsWith(name))).find(Boolean) ??
            voices.find((v) => v.lang.startsWith('en'))
        if (voice) utterance.voice = voice
        utterance.lang = voice?.lang ?? 'en-GB'
        utterance.pitch = calloutVoice.pitch
        utterance.rate = calloutVoice.rate
        utterance.volume = calloutVoice.volume
        speechSynthesis.cancel() // a newer callout never waits behind an older one
        speechSynthesis.speak(utterance)
    }
}
