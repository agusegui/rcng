// Adapted from folio-2025 (Bruno Simon, MIT) — see THIRD_PARTY_NOTICES.md

export function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max))
}

export function lerp(start: number, end: number, ratio: number): number {
    return (1 - ratio) * start + ratio * end
}

export function remapClamp(value: number, inLow: number, inHigh: number, outLow: number, outHigh: number): number {
    const mapped = ((value - inLow) * (outHigh - outLow)) / (inHigh - inLow) + outLow
    return clamp(mapped, Math.min(outLow, outHigh), Math.max(outLow, outHigh))
}

const TAU = Math.PI * 2

/** Signed shortest rotation from `current` to `target`, in [-π, π]. */
export function smallestAngle(current: number, target: number): number {
    const delta = target - current + Math.PI
    return ((delta % TAU) + TAU) % TAU - Math.PI
}

/** Frame-rate independent exponential smoothing factor. */
export function damp(lambda: number, dt: number): number {
    return 1 - Math.exp(-lambda * dt)
}
