// The space the voices play in (data/reactions.ts `voice`). The clips come dry; here they get a
// touch of warmth and a short room around every one, so a voice sits in the world rather than in
// your ear, and sometimes an echo after it: a slapback off a near wall, a canyon's repeats dying
// away darker, or a delay bouncing left and right. Each play picks its echo and its pitch as it
// starts, by its pack's style (speed goes with the pitch, as on a turntable), so no two plays of a
// voice note are alike; the game's own voices keep theirs.

import { voice, type Echo, type PackStyle } from '../data/reactions'
import { room } from './hall'

type Tail = Exclude<Echo, 'none'>

/** A line playing: `stop` fades it out quickly (a hard stop clicks). */
export interface Line {
    source: AudioBufferSourceNode
    stop(): void
}

export class VoiceSpace {
    /** Where a clip goes in: the warmth, then out dry and into the room. */
    private readonly input: AudioNode
    /** Where a clip's echo goes in. */
    private readonly echoes: Record<Tail, AudioNode>

    constructor(
        private readonly context: BaseAudioContext,
        out: AudioNode,
    ) {
        const c = context
        const filter = (type: BiquadFilterType, frequency: number, gain = 0) => {
            const node = c.createBiquadFilter()
            node.type = type
            node.frequency.value = frequency
            node.gain.value = gain
            return node
        }
        const level = (value: number) => {
            const node = c.createGain()
            node.gain.value = value
            return node
        }
        const delay = (seconds: number) => {
            const node = c.createDelay(2)
            node.delayTime.value = seconds
            return node
        }

        // A little more body, a little less edge
        const warm = filter('lowshelf', 200, 2)
        const soft = filter('highshelf', 5000, -3)
        warm.connect(soft).connect(out)
        const reverb = c.createConvolver()
        reverb.buffer = room(c)
        const walls = level(voice.room)
        walls.connect(reverb).connect(out)
        soft.connect(walls)
        this.input = warm

        // Slapback: one repeat off a wall about 20 m away, thin and quieter
        const slap = delay(0.11)
        slap.connect(filter('highpass', 300)).connect(filter('lowpass', 3500)).connect(level(0.4)).connect(out)

        // Canyon: repeats every 0.38 s, each one darker and 7.5 dB down, in the room too
        const canyon = delay(0.38)
        const dark = filter('lowpass', 1800)
        canyon.connect(dark).connect(level(0.42)).connect(canyon)
        const canyonOut = dark.connect(level(0.5))
        canyonOut.connect(out)
        canyonOut.connect(walls)

        // Ping-pong: left, then right, 0.26 s apart, darkening as it goes
        const left = delay(0.26)
        const right = delay(0.26)
        const sides = c.createChannelMerger(2)
        left.connect(sides, 0, 0)
        left.connect(right)
        right.connect(sides, 0, 1)
        right.connect(filter('lowpass', 2600)).connect(level(0.38)).connect(left)
        sides.connect(level(0.45)).connect(out)

        this.echoes = { slap, canyon, pingPong: left }
    }

    /** Plays `clip` in the space in its pack's `style`: `echo` after it (one by the style's weights unless given). */
    play(clip: AudioBuffer, style: PackStyle, echo: Echo = this.pick(style)): Line {
        const context = this.context
        const source = context.createBufferSource()
        source.buffer = clip
        source.detune.value = this.pitch(style) * 100
        const level = context.createGain()
        level.gain.value = voice.level
        source.connect(level).connect(this.input)
        if (echo !== 'none') level.connect(this.echoes[echo])
        source.start()
        return {
            source,
            // The echo already on its way rings on
            stop: () => {
                level.gain.setTargetAtTime(0, context.currentTime, 0.012)
                source.stop(context.currentTime + 0.06)
            },
        }
    }

    /** Semitones off the clip's pitch for one play. */
    private pitch(style: PackStyle): number {
        const { spread, wild } = style.pitch
        const side = Math.random() < 0.5 ? -1 : 1
        if (Math.random() < wild.chance) return side * (wild.from + Math.random() * (wild.to - wild.from))
        return side * Math.random() * spread
    }

    private pick(style: PackStyle): Echo {
        const weights = Object.entries(style.echoes) as [Echo, number][]
        let roll = Math.random() * weights.reduce((sum, [, weight]) => sum + weight, 0)
        for (const [echo, weight] of weights) if ((roll -= weight) < 0) return echo
        return 'none'
    }
}
