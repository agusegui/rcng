// Deterministic helpers for procedural maps: the same seed always builds the same world,
// so lap times stay comparable between sessions.

/** Small deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

function hash2(x: number, y: number, seed: number): number {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1)
    return t * t * (3 - 2 * t)
}

/** Value noise in 0..1 with smooth interpolation. */
export function valueNoise(x: number, y: number, seed = 0): number {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = x - xi
    const yf = y - yi
    const u = xf * xf * (3 - 2 * xf)
    const v = yf * yf * (3 - 2 * yf)
    const a = hash2(xi, yi, seed)
    const b = hash2(xi + 1, yi, seed)
    const c = hash2(xi, yi + 1, seed)
    const d = hash2(xi + 1, yi + 1, seed)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** Fractal value noise in roughly -1..1. */
export function fbm(x: number, y: number, seed = 0, octaves = 4): number {
    let sum = 0
    let amplitude = 0.5
    let frequency = 1
    let norm = 0
    for (let i = 0; i < octaves; i++) {
        sum += amplitude * (valueNoise(x * frequency, y * frequency, seed + i * 17) * 2 - 1)
        norm += amplitude
        amplitude *= 0.5
        frequency *= 2.03
    }
    return sum / norm
}
