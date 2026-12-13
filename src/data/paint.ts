// Liveries. Every car is palette-textured (art/palette/build_palette.py): one 8×8 texture,
// one texel per colour role, same role order on every car. Repainting rewrites a few
// texels at runtime; the meshes never change.

import type { VehicleId } from './vehicles'

/** Palette cell order — the UV contract shared with the Blender scripts. */
export const paletteRoles = [
    'body', 'flare', 'trim', 'trimDark', 'stripe', 'seat', 'rubber', 'rim',
    'metal', 'lens', 'tail', 'grille', 'coil', 'dark', 'glass', 'amber',
    'bead',
] as const
export type PaletteRole = (typeof paletteRoles)[number]

/** What a livery may repaint. `accent` covers flares and trim (trimDark is derived). */
export interface PaintColors {
    body: string
    accent: string
    stripe: string
}

export interface Livery extends PaintColors {
    id: string
    name: string
    price: number
}

/** Each car's factory colours: the stock livery (matches its palette PNG). */
const factory: Record<VehicleId, Livery[]> = {
    buggy01: [
        { id: 'stock', name: 'Night Shift', price: 0, body: '#26272b', accent: '#e6e0d2', stripe: '#e0241b' },
        { id: 'signal', name: 'Signal', price: 400, body: '#d8261d', accent: '#f2eee6', stripe: '#111111' },
        { id: 'patrol', name: 'Desert Patrol', price: 400, body: '#c9b38c', accent: '#2a2b2e', stripe: '#e0241b' },
        { id: 'glacier', name: 'Glacier', price: 600, body: '#dfe5e8', accent: '#24496f', stripe: '#ff9a1a' },
        { id: 'moss', name: 'Moss', price: 600, body: '#4f5a3b', accent: '#e6e0d2', stripe: '#f2c318' },
    ],
    safari02: [
        { id: 'stock', name: 'Sahara', price: 0, body: '#c2a982', accent: '#5b5e45', stripe: '#a8392b' },
        { id: 'chalk', name: 'Chalk', price: 400, body: '#ece7dc', accent: '#6c7a5a', stripe: '#e0241b' },
        { id: 'signal', name: 'Signal', price: 400, body: '#c8231a', accent: '#2a2b2e', stripe: '#f2eee6' },
        { id: 'midnight', name: 'Midnight Rally', price: 600, body: '#1f2a36', accent: '#0f151c', stripe: '#e8b04a' },
        { id: 'drab', name: 'Olive Drab', price: 600, body: '#5b5e45', accent: '#3a3c2d', stripe: '#c2a982' },
    ],
    wedge03: [
        { id: 'stock', name: 'Studio', price: 0, body: '#e9e7e0', accent: '#26272a', stripe: '#c0281f' },
        { id: 'graphite', name: 'Graphite', price: 400, body: '#3a3d42', accent: '#141517', stripe: '#f2c318' },
        { id: 'signal', name: 'Signal', price: 400, body: '#d8261d', accent: '#2a2b2e', stripe: '#f2eee6' },
        { id: 'glacier', name: 'Glacier', price: 600, body: '#dfe5e8', accent: '#24496f', stripe: '#ff9a1a' },
        { id: 'dune', name: 'Dune', price: 600, body: '#c9b38c', accent: '#4b4e39', stripe: '#a8392b' },
    ],
    trail04: [
        { id: 'stock', name: 'Blackout', price: 0, body: '#222326', accent: '#5b5e62', stripe: '#e8701e' },
        { id: 'mojave', name: 'Mojave', price: 400, body: '#d2b98f', accent: '#3a3c40', stripe: '#e8701e' },
        { id: 'alpine', name: 'Alpine', price: 400, body: '#ece7dc', accent: '#2a2b2e', stripe: '#2f63c8' },
        { id: 'forest', name: 'Forest', price: 600, body: '#3f4a33', accent: '#1f2420', stripe: '#f2c318' },
        { id: 'ember', name: 'Ember', price: 600, body: '#b8321e', accent: '#26272a', stripe: '#f2eee6' },
    ],
    hatch05: [
        { id: 'stock', name: 'Snow', price: 0, body: '#ecebe6', accent: '#26272a', stripe: '#d42a1e' },
        { id: 'cherry', name: 'Cherry', price: 400, body: '#b3121b', accent: '#1d1e21', stripe: '#f2eee6' },
        { id: 'graphite', name: 'Graphite', price: 400, body: '#4a4d52', accent: '#17181a', stripe: '#e0241b' },
        { id: 'azure', name: 'Azure', price: 600, body: '#1f4f9a', accent: '#141517', stripe: '#f2c318' },
        { id: 'sand', name: 'Sand', price: 600, body: '#d2c19a', accent: '#3a3c40', stripe: '#c0281f' },
    ],
    ridge06: [
        { id: 'stock', name: 'Silver', price: 0, body: '#a2a4a8', accent: '#242527', stripe: '#c42a20' },
        { id: 'glacier', name: 'Glacier', price: 400, body: '#e3e6e7', accent: '#242527', stripe: '#e8701e' },
        { id: 'olive', name: 'Olive', price: 400, body: '#5d6247', accent: '#1f2022', stripe: '#e8b04a' },
        { id: 'lagoon', name: 'Lagoon', price: 600, body: '#2d6c82', accent: '#1b1c1e', stripe: '#f2eee6' },
        { id: 'canyon', name: 'Canyon', price: 600, body: '#b4562f', accent: '#26272a', stripe: '#f2eee6' },
    ],
}

export function liveries(car: VehicleId): Livery[] {
    return factory[car]
}

/** Swatches for the custom paint rows. */
export const swatches: Record<keyof PaintColors, string[]> = {
    body: ['#26272b', '#ece7dc', '#c2a982', '#d8261d', '#1f2a36', '#4f5a3b', '#24496f', '#f2c318', '#e8742a'],
    accent: ['#e6e0d2', '#2a2b2e', '#5b5e45', '#0f151c', '#6c7a5a', '#9a9ca1', '#24496f', '#8a2a1f', '#c2a982'],
    stripe: ['#e0241b', '#111111', '#f2eee6', '#e8b04a', '#ff9a1a', '#2f63c8', '#3f9e5a', '#f2c318', '#a8392b'],
}

/** Custom paint costs this much over the stock livery. */
export const customPaintPrice = 500

/**
 * Which palette cells follow which paint channel, and how much darker, per car. The
 * stock livery restores the car's own palette texture, so this only has to look right
 * for repaints: on the buggy the flares follow the body and the cream trim is the
 * accent; on the Safari the olive flares and trim are the accent; on the Wedge the black
 * cabin, lower body and bumpers are the accent and the red pods are the stripe; on the Trail
 * the gunmetal flares, cage and bumpers are the accent and the orange pinstripe and shackles
 * the stripe; on the Hatch the black flares, bumpers, rub strip, lamp bar and roof basket are
 * the accent and the pinstripe and tow shackles the stripe; on the Ridge the black cladding, bumpers,
 * rear pods, mirrors and roof rails are the accent and the tow hooks the stripe (its blacked-out window
 * frames, pillars and roof box stay as they are).
 */
const paintMap: Record<VehicleId, Partial<Record<PaletteRole, [keyof PaintColors, number]>>> = {
    buggy01: { body: ['body', 1], flare: ['body', 0.86], trim: ['accent', 1], stripe: ['stripe', 1] },   // trimDark stays dark (arms, as on the ref)
    safari02: { body: ['body', 1], flare: ['accent', 1], trim: ['accent', 0.84], trimDark: ['accent', 0.66], stripe: ['stripe', 1] },
    wedge03: { body: ['body', 1], flare: ['accent', 1], trim: ['accent', 0.82], trimDark: ['accent', 0.62], stripe: ['stripe', 1] },
    trail04: { body: ['body', 1], flare: ['accent', 1], trim: ['accent', 0.88], trimDark: ['accent', 0.64], stripe: ['stripe', 1] },
    hatch05: { body: ['body', 1], flare: ['accent', 1], trim: ['accent', 0.9], trimDark: ['accent', 0.7], stripe: ['stripe', 1] },
    ridge06: { body: ['body', 1], flare: ['accent', 1], trim: ['accent', 1], stripe: ['stripe', 1] },
}

export function paintCells(car: VehicleId, paint: PaintColors): Partial<Record<PaletteRole, string>> {
    const cells: Partial<Record<PaletteRole, string>> = {}
    for (const [role, [channel, factor]] of Object.entries(paintMap[car]) as [PaletteRole, [keyof PaintColors, number]][]) {
        cells[role] = factor === 1 ? paint[channel] : shade(paint[channel], factor)
    }
    return cells
}

export function shade(hex: string, factor: number): string {
    const value = parseInt(hex.slice(1), 16)
    const channel = (shift: number) => Math.round(((value >> shift) & 255) * factor)
    return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`
}
