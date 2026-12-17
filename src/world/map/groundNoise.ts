// Tileable noise for the ground's detail, baked once on the CPU (~a few ms) into one RGBA
// texture, so the shader samples instead of computing noise per pixel:
//
//   r  value-noise fbm, 4 octaves (patches, warps, cracks)
//   g  pebbles: Worley cells (16 across the tile), 1 at a stone's centre, 0 between stones
//   b  grit: fine fbm, 2 octaves at a high frequency
//   a  a second fbm, decorrelated from r (ripple wander, tone)
//
// Every channel wraps at the tile's edge (periodic lattices), so the texture repeats seamlessly.

import * as THREE from 'three/webgpu'
import { mulberry32 } from '../noise'

const SIZE = 256

/** Value noise on a lattice of `period` cells that wraps, at (x, y) in cells. */
function periodicValue(x: number, y: number, period: number, table: Float32Array): number {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const at = (i: number, j: number) => table[((((j % period) + period) % period) * 256 + (((i % period) + period) % period)) & 0xffff]
    const a = at(x0, y0)
    const b = at(x0 + 1, y0)
    const c = at(x0, y0 + 1)
    const d = at(x0 + 1, y0 + 1)
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

function fbm(u: number, v: number, base: number, octaves: number, table: Float32Array): number {
    let sum = 0
    let amplitude = 0.5
    let norm = 0
    let period = base
    for (let o = 0; o < octaves; o++) {
        sum += amplitude * periodicValue(u * period, v * period, period, table)
        norm += amplitude
        amplitude *= 0.5
        period *= 2
    }
    return sum / norm
}

let cached: THREE.DataTexture | null = null

/** The ground's noise tile (made once, shared). */
export function groundNoise(): THREE.DataTexture {
    if (cached) return cached
    const random = mulberry32(9127)
    const tables = [0, 1, 2].map(() => Float32Array.from({ length: 256 * 256 }, () => random()))
    // Pebble sites: one jittered point per cell, on a wrapping 16 × 16 grid
    const cells = 16
    const sites = Float32Array.from({ length: cells * cells * 2 }, () => 0.15 + random() * 0.7)
    const data = new Uint8Array(SIZE * SIZE * 4)
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const u = x / SIZE
            const v = y / SIZE
            const cx = u * cells
            const cy = v * cells
            const ix = Math.floor(cx)
            const iy = Math.floor(cy)
            let nearest = 9
            for (let j = -1; j <= 1; j++) {
                for (let i = -1; i <= 1; i++) {
                    const gx = (((ix + i) % cells) + cells) % cells
                    const gy = (((iy + j) % cells) + cells) % cells
                    const k = (gy * cells + gx) * 2
                    const dx = ix + i + sites[k] - cx
                    const dy = iy + j + sites[k + 1] - cy
                    nearest = Math.min(nearest, dx * dx + dy * dy)
                }
            }
            const stone = Math.max(0, 1 - Math.sqrt(nearest) / 0.42)
            const o = (y * SIZE + x) * 4
            data[o] = fbm(u, v, 4, 4, tables[0]) * 255
            data[o + 1] = stone * 255
            data[o + 2] = fbm(u, v, 32, 2, tables[1]) * 255
            data[o + 3] = fbm(u, v, 4, 4, tables[2]) * 255
        }
    }
    const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat)
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.anisotropy = 8
    texture.colorSpace = THREE.NoColorSpace
    texture.needsUpdate = true
    cached = texture
    return texture
}
