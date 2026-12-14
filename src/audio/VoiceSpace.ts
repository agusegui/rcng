// The space the voice reactions play in (data/reactions.ts `voice.space`). The clips come dry; here
// they get a touch of warmth and a short room around every one, so a voice sits in the world
// rather than in your ear, and sometimes an echo after it: a slapback off a near wall, a canyon's
// repeats dying away darker, or a delay bouncing left and right. Each play picks its echo and its
// pitch as it starts (speed goes with it, as on a turntable), so no two plays are alike.

import { voice, type Echo } from '../data/reactions'
import { room } from './hall'

type Tail = Exclude<Echo, 'none'>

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
        const walls = level(voice.space.room)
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

    /** Plays `clip` in the space, `echo` after it (one by the weights unless given). */
    play(clip: AudioBuffer, echo: Echo = this.pick()): AudioBufferSourceNode {
        const source = this.context.createBufferSource()
        source.buffer = clip
        source.detune.value = this.pitch() * 100
        const level = this.context.createGain()
        level.gain.value = voice.level
        source.connect(level).connect(this.input)
        if (echo !== 'none') level.connect(this.echoes[echo])
        source.start()
        return source
    }

    /** Semitones off the clip's pitch for one play (data/reactions.ts `voice.space.pitch`). */
    private pitch(): number {
        const { spread, wild } = voice.space.pitch
        const side = Math.random() < 0.5 ? -1 : 1
        if (Math.random() < wild.chance) return side * (wild.from + Math.random() * (wild.to - wild.from))
        return side * Math.random() * spread
    }

    private pick(): Echo {
        const weights = Object.entries(voice.space.echoes) as [Echo, number][]
        let roll = Math.random() * weights.reduce((sum, [, weight]) => sum + weight, 0)
        for (const [echo, weight] of weights) if ((roll -= weight) < 0) return echo
        return 'none'
    }
}
