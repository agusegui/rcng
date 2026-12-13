// The pod's message line: one 20-character line of LCD that carries every event. What it
// shows is decided in this order:
//
//   1. standing conditions   wrecked, the start lights, wrong way (held while true)
//   2. timed events          GO, MISSED CP, sector splits, lap times
//   3. the idle line         the gap to the car ahead (or behind, leading), best lap, how to start
//
// Tone is how it's drawn: info and best plain, warn inverted in red, go inverted in the car's
// colour. An inverted line is tracked wider: keep those to 17 characters.

export type Tone = 'info' | 'best' | 'warn' | 'go'

export interface Message {
    text: string
    tone: Tone
    /** The start lights instead of text: how many reds are lit (0..3). */
    lights?: number
}

/** The line's budget at 9 px Doto across 112 px of glass. */
export const MESSAGE_CHARS = 20

const weight: Record<Tone, number> = { info: 0, best: 1, go: 2, warn: 2 }

export class MessageQueue {
    private message: Message | null = null
    private until = 0
    private since = 0

    /** Show `text` for `seconds`. A plain line never cuts off a louder one in its first moments. */
    push(text: string, tone: Tone, seconds: number, time: number): void {
        const current = this.active(time)
        if (current && weight[tone] < weight[current.tone] && time - this.since < 0.8) return
        this.message = { text: text.slice(0, MESSAGE_CHARS), tone }
        this.since = time
        this.until = time + seconds
    }

    clear(): void {
        this.message = null
    }

    active(time: number): Message | null {
        if (this.message && time >= this.until) this.message = null
        return this.message
    }
}

export function formatTime(seconds: number | null | undefined, digits = 3): string {
    if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return digits ? `-:--.${'-'.repeat(digits)}` : '-:--'
    const minutes = Math.floor(seconds / 60)
    const rest = seconds - minutes * 60
    // Truncate, don't round: a running clock never shows a tenth it hasn't reached
    const scale = 10 ** digits
    const truncated = Math.floor(rest * scale) / scale
    return `${minutes}:${truncated.toFixed(digits).padStart(digits ? digits + 3 : 2, '0')}`
}

/** A split against the best: "-0.21" / "+0.34" (Doto has no minus sign: a hyphen). */
export function formatDelta(delta: number): string {
    return `${delta < 0 ? '-' : '+'}${Math.abs(delta).toFixed(2)}`
}

/** A gap in seconds: "1.20", "12.4", "99.9" at most. */
export function formatGap(seconds: number): string {
    const s = Math.min(99.9, Math.max(0, seconds))
    return s < 10 ? s.toFixed(2) : s.toFixed(1)
}

const ordinals = ['', '1ST', '2ND', '3RD']
export const ordinal = (position: number): string => ordinals[position] ?? `${position}TH`
