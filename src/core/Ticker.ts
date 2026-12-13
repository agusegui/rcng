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
        const seconds = timeMs / 1000
        this.delta = Math.min(Math.max(seconds - this.elapsed, 0), this.maxDelta)
        this.elapsed = seconds
        this.deltaScaled = this.delta * this.scale
        this.elapsedScaled += this.deltaScaled

        this.lastDeltas.unshift(this.delta)
        if (this.lastDeltas.length > 30) this.lastDeltas.length = 30
        this.deltaAverage = this.lastDeltas.reduce((sum, value) => sum + value, 0) / this.lastDeltas.length

        for (const { callback } of this.callbacks) callback()
    }
}
