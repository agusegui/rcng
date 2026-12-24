// The fight's sounds, synthesised with WebAudio (no files): filtered noise bursts for the guns,
// a hiss for rockets, a low thump and rumble for blasts. Quiet by default; M mutes everything (the
// soundtrack too, audio/Music.ts) and N just the voices (both remembered).
// Audio starts on the first key or click (browsers keep it locked until then). The cars' own
// voices (engines, whines, tyres) run on the same master: audio/CarAudio.ts. The voices (the lap
// announcer, battle shoutouts and commentary: data/reactions.ts) play clips from the packs.

import { VoiceSpace, type Line } from '../audio/VoiceSpace'
import { chains, moments, voice, type MomentId, type Pack } from '../data/reactions'
import type { SurfaceId } from '../data/surfaces'

const MUTE_KEY = 'rcng.mute'
const VOICES_KEY = 'rcng.voices'
/** Voice clips, audio/voice/<pack>/<group>/<moment>/<voice>-<n>.*: found at build time (and as they're added, in dev). */
const clipUrls = import.meta.glob<string>('../audio/voice/*/*/*/*.{mp3,ogg,wav,m4a}', { query: '?url', import: 'default', eager: true })
/** Meme mode's layer, the voice notes, only for a link that asks: ?meme (or ?voices=meme). */
const params = new URLSearchParams(location.search)
const MEME = params.has('meme') || params.get('voices') === 'meme'

/** A line in a pack: its voice (`rock`, `cyborg`; `notes` for the voice notes) and take (`rock-2`, the file's name). */
interface Clip {
    buffer: AudioBuffer
    pack: Pack
    voice: string
    take: string
}

export class Sfx {
    private context: AudioContext | null = null
    private master: GainNode | null = null
    private noise: AudioBuffer | null = null
    private lastShot = 0
    private slideGain: GainNode | null = null
    private slideFilter: BiquadFilterNode | null = null
    /** Every pack's lines by moment, decoded, and the one each moment played last. */
    private readonly clips = new Map<MomentId, Clip[]>()
    private readonly lastClip = new Map<MomentId, Clip>()
    /** The line playing: its moment, and how much it matters. */
    private speaking: { id: MomentId; priority: number; line: Line } | null = null
    /** A line waiting for the voice to be free (`waits`), until a context time. */
    private waiting: { id: MomentId; until: number } | null = null
    /** The last chain line heard (data/reactions.ts `chains`): its chain, its place in it, and the line. */
    private chainLine: { chain: MomentId[]; step: number; clip: Clip } | null = null
    /** The room and echoes the voices play in (made with the audio). */
    private space: VoiceSpace | null = null
    muted = localStorage.getItem(MUTE_KEY) === '1' || new URLSearchParams(location.search).has('mute')
    /** The voices on (N): off leaves the engines and the fight's sounds playing. */
    voices = localStorage.getItem(VOICES_KEY) !== 'off'

    /** Paused: every sound holds where it is, the song too. */
    private paused = false

    constructor() {
        const unlock = () => {
            this.start()
            if (this.context?.state === 'suspended' && !this.paused) void this.context.resume()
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
        this.space = new VoiceSpace(context, master)
        this.loadClips(context)
    }

    /** Meme mode: the voices on, with the voice notes' layer (Red Mesa's soundtrack follows it). */
    get meme(): boolean {
        return this.voices && MEME
    }

    /** A voice line is playing (the soundtrack dips under it). */
    get talking(): boolean {
        return this.speaking !== null
    }

    /** The running context and its master, for the car voices (null until the first key or click). */
    get bus(): { context: AudioContext; master: GainNode } | null {
        return this.context && this.master ? { context: this.context, master: this.master } : null
    }

    pause(paused: boolean): void {
        this.paused = paused
        if (paused) void this.context?.suspend()
        else void this.context?.resume()
    }

    toggleMute(): boolean {
        this.muted = !this.muted
        localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0')
        if (this.master && this.context) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.32, this.context.currentTime, 0.02)
        return this.muted
    }

    /** N: the voices on or off. Off cuts the line playing. */
    toggleVoices(): boolean {
        this.voices = !this.voices
        localStorage.setItem(VOICES_KEY, this.voices ? 'on' : 'off')
        if (!this.voices) {
            this.speaking?.line.stop()
            this.speaking = null
            this.waiting = null
        }
        return this.voices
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
     * A voice line for a moment (data/reactions.ts), played in the voices' space (a room, sometimes
     * an echo). It cuts off a lower line still playing, and under an equal or higher one it's
     * dropped, or waits its turn if the moment `waits`. A chain's line cuts the one before it.
     */
    say(id: MomentId): void {
        const context = this.context
        if (!context || !this.space || this.muted || !this.voices) return
        const moment = moments[id]
        const chain = chains.find((lines) => lines.includes(id)) ?? null
        const speaking = this.speaking
        const next = chain && speaking && chain.indexOf(speaking.id) >= 0 && chain.indexOf(speaking.id) < chain.indexOf(id)
        if (speaking && speaking.priority >= moment.priority && !next) {
            const waiting = this.waiting
            if (moment.waits && (!waiting || moments[waiting.id].priority < moment.priority)) this.waiting = { id, until: context.currentTime + voice.wait }
            return
        }
        const clip = this.pick(id, chain)
        if (!clip) return
        speaking?.line.stop()
        this.lastClip.set(id, clip)
        if (chain) this.chainLine = { chain, step: chain.indexOf(id), clip }
        const line = this.space.play(clip.buffer, voice.packs[clip.pack], moment.echo)
        const playing = { id, priority: moment.priority, line }
        line.source.onended = () => {
            if (this.speaking !== playing) return
            this.speaking = null
            const waiting = this.waiting
            this.waiting = null
            if (waiting && context.currentTime < waiting.until) this.say(waiting.id)
        }
        this.speaking = playing
    }

    /**
     * The line for a moment: the voice notes' in meme mode `memeShare` of the time they have one
     * (always, when the game's voices have none), else the game's voices; a chain's line in the
     * voice its run started in (the same take, when there is one); never the same line twice running.
     */
    private pick(id: MomentId, chain: MomentId[] | null): Clip | null {
        const lines = this.clips.get(id) ?? []
        const notes = this.meme ? lines.filter((clip) => clip.pack === 'meme') : []
        const official = lines.filter((clip) => clip.pack === 'official')
        let pool = notes.length && (!official.length || Math.random() < voice.memeShare) ? notes : official
        const run = this.chainLine
        if (chain && run?.chain === chain && run.step < chain.indexOf(id)) {
            const voiced = pool.filter((clip) => clip.voice === run.clip.voice)
            const take = voiced.filter((clip) => clip.take === run.clip.take)
            if (take.length) return take[0]
            if (voiced.length) pool = voiced
        }
        if (pool.length > 1) pool = pool.filter((clip) => clip !== this.lastClip.get(id))
        return pool[Math.floor(Math.random() * pool.length)] ?? null
    }

    /** Decode the voices' clips (audio/voice/<pack>/<group>/<moment>/), once the audio starts: the voice notes only in meme mode. */
    private loadClips(context: AudioContext): void {
        for (const [path, url] of Object.entries(clipUrls)) {
            const [pack, , id, file] = path.split('/').slice(-4)
            if (!(pack in voice.packs) || !(id in moments) || (pack === 'meme' && !MEME)) continue
            fetch(url)
                .then((response) => response.arrayBuffer())
                .then((data) => context.decodeAudioData(data))
                .then((buffer) => {
                    const pool = this.clips.get(id as MomentId) ?? []
                    const take = file.replace(/\.\w+$/, '')
                    pool.push({ buffer, pack: pack as Pack, voice: take.replace(/-\d+$/, ''), take })
                    this.clips.set(id as MomentId, pool)
                })
                .catch((error) => console.warn(`Voice clip ${path} unreadable:`, error))
        }
    }
}
