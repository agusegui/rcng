// Adapted from folio-2025 (Bruno Simon, MIT) — see THIRD_PARTY_NOTICES.md
//
// Folio runs its world at 2x real time (`scale = 2`): physics steps with `deltaScaled`.
// That time scale is part of why the car feels snappy, so it is kept as-is.

type TickCallback = () => void

/** Ordered update phases. Lower runs first (mirrors folio's game-loop ordering). */
export const Phase = {
    inputs: 0,
    player: 1,
    vehiclePre: 2,
    physics: 3,
    vehiclePost: 5,
    visuals: 8,
    camera: 9,
    ui: 14,
    render: 998,
} as const

export class Ticker {
    elapsed = 0
    delta = 1 / 60
    readonly maxDelta = 1 / 30
    scale = 2
    deltaScaled = this.delta * this.scale
    elapsedScaled = 0
    deltaAverage = 1 / 60
    /** The game's clock stands still: only the inputs and the picture still run. */
    paused = false

    /** Seconds spent paused: `elapsed` doesn't count them. */
    private held = 0

    private lastDeltas: number[] = []
    private callbacks: { order: number; callback: TickCallback }[] = []

    on(order: number, callback: TickCallback): () => void {
        const entry = { order, callback }
        this.callbacks.push(entry)
        this.callbacks.sort((a, b) => a.order - b.order)
        return () => {
            this.callbacks = this.callbacks.filter((item) => item !== entry)
        }
    }

    update(timeMs: number): void {
        if (this.paused) this.held = timeMs / 1000 - this.elapsed
        const seconds = timeMs / 1000 - this.held
        this.delta = Math.min(Math.max(seconds - this.elapsed, 0), this.maxDelta)
        this.elapsed = seconds
        this.deltaScaled = this.delta * this.scale
        this.elapsedScaled += this.deltaScaled

        this.lastDeltas.unshift(this.delta)
        if (this.lastDeltas.length > 30) this.lastDeltas.length = 30
        this.deltaAverage = this.lastDeltas.reduce((sum, value) => sum + value, 0) / this.lastDeltas.length

        // A frame that starts paused stays paused to its end: its delta is 0, and a physics step of no
        // length would leave the cars dead. The inputs still run (they're what resumes), and the picture.
        const still = this.paused
        for (const { order, callback } of this.callbacks) if (!(still || this.paused) || order === Phase.inputs || order === Phase.render) callback()
    }
}
