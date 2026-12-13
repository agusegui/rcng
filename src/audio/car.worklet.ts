// A car's voice, synthesised sample by sample on the audio thread. audio/CarAudio.ts sends the
// engine's profile (data/voices.ts) when the build changes, and what the car is doing once a frame.
//
// - Engine: a deep, steady hum. The tach's revs set its pitch in the bass (a family's note at idle,
//   about an octave and a quarter higher at the redline), gliding down through each upshift. Six
//   soft harmonics under a low cutoff that opens a little with the throttle, and a faint rumble
//   beneath. Nothing moves from one firing to the next: no lope, no flutter, no subharmonics.
//   Loudness follows throttle and revs, smoothly.
// - Whines: narrow bands of noise (gears, blower, turbo), soft rather than pure tones.
// - Road: the tyres' rumble, and grit on gravel and snow.
// Output 0 is the dry sound; output 1 sends the engine alone to the hall (CarAudio's reverb).
// If no state arrives for `hold` seconds (the frames stopped), the voice fades out. At an engine
// gain of 0 the hum costs nothing.

import type { VoiceProfile, VoiceState } from '../data/voices'

declare const sampleRate: number
declare function registerProcessor(name: string, processor: unknown): void
declare class AudioWorkletProcessor {
    readonly port: MessagePort
}

const TAU = Math.PI * 2
const HARMONICS = 6
const WHINE_Q = 9
/** The hum at full throttle at the redline, before the mix. */
const LEVEL = 0.06
/** The rumble under it, against the hum. */
const RUMBLE = 0.35

let seed = 0x2545f491
/** xorshift32, 0..1. */
function random(): number {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
}

/** An RBJ biquad (direct form I). */
class Biquad {
    private b0 = 1
    private b1 = 0
    private b2 = 0
    private a1 = 0
    private a2 = 0
    private x1 = 0
    private x2 = 0
    private y1 = 0
    private y2 = 0

    private set(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): void {
        this.b0 = b0 / a0
        this.b1 = b1 / a0
        this.b2 = b2 / a0
        this.a1 = a1 / a0
        this.a2 = a2 / a0
    }

    lowpass(frequency: number, q: number): void {
        const w = (TAU * Math.min(frequency, sampleRate * 0.45)) / sampleRate
        const cos = Math.cos(w)
        const alpha = Math.sin(w) / (2 * q)
        this.set((1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha)
    }

    /** Peak gain 1 at `frequency`. */
    bandpass(frequency: number, q: number): void {
        const w = (TAU * Math.min(frequency, sampleRate * 0.45)) / sampleRate
        const alpha = Math.sin(w) / (2 * q)
        this.set(alpha, 0, -alpha, 1 + alpha, -2 * Math.cos(w), 1 - alpha)
    }

    run(x: number): number {
        const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
        this.x2 = this.x1
        this.x1 = x
        this.y2 = this.y1
        this.y1 = y
        return y
    }
}

/** One-pole smoothing coefficient for a time constant in seconds. */
const smoothing = (seconds: number) => 1 - Math.exp(-1 / (seconds * sampleRate))
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x))

const quiet: VoiceState = {
    revs: 0.12, bend: 1, load: 0, whines: [0, 0, 0, 0, 0, 0], road: 0, roadTone: 300, grit: 0, gain: 0, pan: 0, hold: 0.25,
}

class CarVoice extends AudioWorkletProcessor {
    private voice: VoiceProfile | null = null
    private state: VoiceState = quiet
    private age = 0
    private stopped = false

    // Smoothed controls
    private freq = 0
    private load = 0
    private loudness = 0
    private gain = 0
    private pan = 0
    private road = 0

    // The hum: its phase, and its harmonics' weights for this block
    private phase = 0
    private readonly amps = new Float64Array(HARMONICS + 1)
    private readonly rumbleFilter = new Biquad()

    // Whines, road
    private readonly whineFilters = [new Biquad(), new Biquad(), new Biquad()]
    private readonly whineHz = [0, 0, 0]
    private readonly whineGains = [0, 0, 0]
    private readonly roadFilter = new Biquad()
    private roadTone = 0
    private click = 0
    private clickTone = 0

    private readonly glide = smoothing(0.07)
    private readonly ease = smoothing(0.15)
    private readonly slow = smoothing(0.08)
    private readonly clickK = smoothing(1 / (TAU * 2500))

    constructor(options: { processorOptions?: { voice?: VoiceProfile; state?: VoiceState } }) {
        super()
        const init = options.processorOptions
        if (init?.voice) this.voice = init.voice
        if (init?.state) this.setState(init.state)
        this.rumbleFilter.lowpass(110, 0.6)
        this.port.onmessage = (event: MessageEvent<{ voice?: VoiceProfile; state?: VoiceState; stop?: boolean }>) => {
            if (event.data.voice) this.voice = event.data.voice
            if (event.data.state) this.setState(event.data.state)
            if (event.data.stop) this.stopped = true
        }
    }

    private setState(state: VoiceState): void {
        this.state = state
        this.age = 0
    }

    /** The harmonics' weights: a soft roll-off, under a low cutoff that opens a little on the throttle. */
    private shape(voice: VoiceProfile): void {
        const tilt = 1.5 - 0.5 * voice.warmth // enough of the 2nd to 4th to carry on small speakers
        const cutoff = 170 + 230 * this.load + 80 * voice.warmth
        let power = 0
        for (let n = 1; n <= HARMONICS; n++) {
            const r = (n * this.freq) / cutoff
            const amp = n ** -tilt / Math.sqrt(1 + r * r * r * r)
            this.amps[n] = amp
            power += amp * amp
        }
        const norm = 1 / Math.sqrt(power + 1e-12)
        for (let n = 1; n <= HARMONICS; n++) this.amps[n] *= norm
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
        if (this.stopped) return false
        const dry = outputs[0]
        const send = outputs[1]
        const samples = dry[0].length
        const voice = this.voice
        const state = this.state
        this.age += samples
        const live = this.age < state.hold * sampleRate

        // Block rate: the hum's pitch target and weights, the whines' and road's filters
        const climb = clamp((state.revs - 0.12) / 0.88, 0, 1.1)
        const freqTarget = voice ? voice.note * 2 ** (voice.span * climb) * state.bend : 0
        if (!this.freq) this.freq = freqTarget
        const gainTarget = live && voice ? state.gain : 0
        const engineOn = voice !== null && (gainTarget > 0 || this.gain > 1e-5)
        if (voice && engineOn) this.shape(voice)
        const loudnessTarget = (0.35 + 0.65 * state.load) * (0.55 + 0.45 * Math.min(1, climb))
        for (let w = 0; w < 3; w++) {
            const hz = state.whines[w * 2]
            if (hz > 20 && Math.abs(hz - this.whineHz[w]) > this.whineHz[w] * 0.01) {
                this.whineHz[w] = hz
                this.whineFilters[w].bandpass(hz, WHINE_Q)
            }
        }
        // White noise through a band keeps a share of its power: bring the band back to a sine's level
        const whineNorm = this.whineHz.map((hz) => (hz > 20 ? Math.sqrt(sampleRate / (2 * (hz / WHINE_Q))) * 1.2 : 0))
        if (state.roadTone !== this.roadTone) {
            this.roadTone = state.roadTone
            this.roadFilter.lowpass(state.roadTone, 0.8)
        }
        const angle = ((clamp(this.pan, -1, 1) + 1) * Math.PI) / 4
        const panL = Math.cos(angle) * Math.SQRT2
        const panR = Math.sin(angle) * Math.SQRT2

        for (let i = 0; i < samples; i++) {
            this.freq += (freqTarget - this.freq) * this.glide
            this.load += (state.load - this.load) * this.ease
            this.loudness += (loudnessTarget - this.loudness) * this.ease
            this.gain += (gainTarget - this.gain) * this.slow
            this.pan += (state.pan - this.pan) * this.slow
            this.road += ((live ? state.road : 0) - this.road) * this.slow

            // The hum: its harmonics by the sine recursion, and the rumble under it
            let engine = 0
            if (engineOn) {
                this.phase += this.freq / sampleRate
                if (this.phase >= 1) this.phase -= 1
                const s1 = Math.sin(TAU * this.phase)
                const twice = 2 * Math.cos(TAU * this.phase)
                let prev = 0
                let s = s1
                let tone = 0
                for (let n = 1; n <= HARMONICS; n++) {
                    tone += this.amps[n] * s
                    const next = twice * s - prev
                    prev = s
                    s = next
                }
                const rumble = this.rumbleFilter.run(random() * 2 - 1) * 6
                engine = (tone + RUMBLE * rumble) * this.loudness * LEVEL * this.gain
            }

            // Whines: narrow bands of noise
            let whine = 0
            const noise = random() * 2 - 1
            for (let w = 0; w < 3; w++) {
                this.whineGains[w] += ((live ? state.whines[w * 2 + 1] : 0) - this.whineGains[w]) * this.slow
                if (this.whineGains[w] < 1e-5 || !whineNorm[w]) continue
                whine += this.whineGains[w] * whineNorm[w] * this.whineFilters[w].run(noise)
            }

            // Road: rumble, and grit clicks (a few ms of noise each, not too bright)
            let road = 0
            if (this.road > 1e-5) {
                if (random() < state.grit / sampleRate) this.click = 0.4 + random() * 0.6
                this.click *= 0.994
                this.clickTone += ((random() * 2 - 1) * this.click - this.clickTone) * this.clickK
                road = this.road * (this.roadFilter.run(random() * 2 - 1) * 2.2 + this.clickTone * 0.8)
            }

            const l = engine * panL + whine + road
            const r = engine * panR + whine + road
            // A soft ceiling, never a hard edge
            dry[0][i] = l / (1 + 0.25 * Math.abs(l))
            if (dry[1]) dry[1][i] = r / (1 + 0.25 * Math.abs(r))
            if (send) {
                send[0][i] = engine * panL
                if (send[1]) send[1][i] = engine * panR
            }
        }
        return true
    }
}

registerProcessor('car-voice', CarVoice)
