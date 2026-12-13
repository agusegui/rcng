// The static hardware: moulded housings, bezel windows, the pod's body and wells. Drawn once per skin.
//
// Radius chain: glass 4 -> bezel 8 -> housing 16 (outer = inner + inset). Where a round
// instrument sits in a corner, that corner's radius is the instrument's radius + its inset.
// Depth is never drawn here: elevation is the wrapper's box-shadow; rims are structure.

import type { PodSkin, Skin } from './skins'
import { el, rrect, type Corners, type Sheet } from './svg'

/** The moulded body. `band`: the accent stripe, [y, height]; its ends follow the corner arcs. */
export function housing(sheet: Sheet, parent: Element, w: number, h: number, skin: Skin, radii: Corners, band?: [number, number]): void {
    const body = rrect(0, 0, w, h, radii)
    el('path', { d: body, fill: sheet.linear([[0, skin.housing[0]], [1, skin.housing[1]]]) }, parent)
    if (band) {
        const [y, bh] = band
        const [tl, , , bl] = radii
        // Where the left edge is at height y, so the stripe never leaves the body
        const edge = (at: number): number => {
            if (at < tl) return tl - Math.sqrt(Math.max(tl * tl - (tl - at) ** 2, 0))
            if (at > h - bl) return bl - Math.sqrt(Math.max(bl * bl - (at - (h - bl)) ** 2, 0))
            return 0
        }
        const x0 = edge(y)
        const x1 = edge(y + bh)
        el('path', { d: `M${x0.toFixed(2)} ${y} H${w} V${y + bh} H${x1.toFixed(2)}Z`, fill: skin.accent }, parent)
        const lip = Math.max(x0, x1)
        el('rect', { x: lip, y, width: w - lip, height: 1, fill: '#FFFFFF', 'fill-opacity': 0.2 }, parent)
    }
    // Moulding light: a lit top edge, a shaded bottom one
    el('path', { d: body, fill: sheet.linear([[0, '#FFFFFF', 0.16], [0.08, '#FFFFFF', 0], [0.85, '#000000', 0], [1, '#000000', 0.22]]) }, parent)
}

export interface WindowOptions {
    /** Bezel radius; glass radius = bezel - inset. */
    radius?: number
    inset?: number
    /** Glass gradient, top to bottom (defaults to black into the skin's LCD). */
    glass?: [string, string]
}

/**
 * A bezel around glass. Returns the group to draw the display into; the glare is laid over it
 * afterwards, so whatever is drawn there sits behind the glass.
 */
export function bezelWindow(sheet: Sheet, parent: Element, x: number, y: number, w: number, h: number, skin: Skin, options: WindowOptions = {}): SVGGElement {
    const { radius = 8, inset = 4, glass = ['#000000', skin.lcd] } = options
    const inner = radius - inset
    el('rect', { x, y, width: w, height: h, rx: radius, fill: '#060606' }, parent)
    // The lower lip catches the light: the rim reads as recessed without a drawn border
    el('path', { d: `M${x + radius} ${y + h - 0.5} H${x + w - radius}`, stroke: '#FFFFFF', 'stroke-opacity': 0.14, 'stroke-width': 1 }, parent)
    el('rect', { x: x + inset, y: y + inset, width: w - 2 * inset, height: h - 2 * inset, rx: inner, fill: sheet.linear([[0, glass[0]], [1, glass[1]]]) }, parent)
    const content = sheet.group(parent)
    el('rect', {
        x: x + inset,
        y: y + inset,
        width: w - 2 * inset,
        height: Math.floor((h - 2 * inset) / 2),
        rx: inner,
        fill: sheet.linear([[0, '#FFFFFF', 0.1], [1, '#FFFFFF', 0]]),
        'pointer-events': 'none',
    }, parent)
    return content
}

/**
 * The race pod's body: a pill (round eyes at both ends) or the Wedge's squared box, ringed by
 * a 3 px bevel in the player's colour, with a highlight along its top edge.
 */
export function podHousing(parent: Element, w: number, h: number, pod: PodSkin, seatColor: string): void {
    const pill = pod.form === 'needle'
    const r = pill ? h / 2 : 16
    const ri = r - 3
    const outer = `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 ${r} 0Z`
    const box = (x: number, y: number, bw: number, bh: number, br: number) => rrect(x, y, bw, bh, [br, br, br, br])
    el('path', { d: pill ? outer : box(0, 0, w, h, r), fill: pod.housing }, parent)
    const ring = pill
        ? `${outer}M${r} 3A${ri} ${ri} 0 0 0 ${r} ${h - 3}H${w - r}A${ri} ${ri} 0 0 0 ${w - r} 3Z`
        : `${box(0, 0, w, h, r)}${box(3, 3, w - 6, h - 6, ri)}`
    el('path', { d: ring, 'fill-rule': 'evenodd', fill: seatColor }, parent)
    const sheen = pill
        ? `M20 12.5A${r - 0.5} ${r - 0.5} 0 0 1 ${r} 0.5H${w - r}A${r - 0.5} ${r - 0.5} 0 0 1 ${w - 20} 12.5`
        : `M1 14A15 15 0 0 1 16 0.5H${w - 16}A15 15 0 0 1 ${w - 1} 14`
    el('path', { d: sheen, fill: 'none', stroke: pod.bevelSheen, 'stroke-width': 0.75 }, parent)
}

/**
 * A window of dark glass sunk into the pod. Its edge catches the light: inside along the bottom
 * on a dark housing, as a white lip under it on a light one. `lip: false` for the small ones.
 */
export function well(parent: Element, x: number, y: number, w: number, h: number, radius: number, pod: PodSkin, lip = true): SVGRectElement {
    const glass = el('rect', { x, y, width: w, height: h, rx: radius, fill: pod.well }, parent)
    if (lip) {
        const inset = radius > 4 ? 4 : 3
        const at = pod.light ? y + h + 0.5 : y + h - 0.5
        el('path', { d: `M${x + inset} ${at}H${x + w - inset}`, stroke: pod.lip }, parent)
    }
    return glass
}

/** A dashed rule across LCD glass, on a half pixel so the 1 px line is crisp. */
export function lcdRule(parent: Element, x0: number, x1: number, y: number, ink: string): void {
    el('path', { d: `M${x0} ${y + 0.5} H${x1}`, stroke: ink, 'stroke-opacity': 0.3, 'stroke-dasharray': '2 2' }, parent)
}
