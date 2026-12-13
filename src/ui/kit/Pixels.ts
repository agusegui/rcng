// The Wedge's dot-matrix parts: where the other cars have eyes, it has two square screens of
// lit pixels (2 to 2.5 px, on a 2.5 / 3.5 px pitch). Same signals, same layout, drawn as dots.

import type { PodSkin } from './skins'
import { podInk } from './skins'
import { el, n } from './svg'
import { Live, text } from './type'

/**
 * A row of pixel groups: one group per charge (or lap), 7 pixels each, 3 px between groups.
 * The ring of an eye, flattened.
 */
export class PixelBar {
    private readonly pixels: SVGRectElement[] = []
    private readonly per: number
    private key = ''

    constructor(parent: Element, x: number, y: number, groups: number, pod: PodSkin) {
        this.per = Math.max(2, Math.floor(21 / Math.max(1, groups)))
        for (let g = 0; g < groups; g++) {
            for (let i = 0; i < this.per; i++) {
                const px = x + (g * this.per + i) * 2.5 + g * 3
                this.pixels.push(el('rect', { x: px, y, width: 2, height: 4, rx: 0.4, fill: pod.accent, 'fill-opacity': 0.12 }, parent))
            }
        }
    }

    /** `full` groups lit, the next one `partial` of the way; `dim`: that one is coming back. */
    set(full: number, partial = 0, dim = false): void {
        const lit = Math.floor(full) * this.per + Math.round(Math.max(0, Math.min(1, partial)) * this.per)
        const key = `${lit}|${dim}|${Math.floor(full)}`
        if (key === this.key) return
        this.key = key
        const whole = Math.floor(full) * this.per
        this.pixels.forEach((pixel, i) => {
            const opacity = i < whole ? 1 : i < lit ? (dim ? 0.45 : 1) : 0.12
            pixel.setAttribute('fill-opacity', String(opacity))
        })
    }
}

const COLUMNS = 20

/**
 * The Wedge's speed screen (92 x 88): boost pixels, a 20-column rev graph that steps up to
 * the right (red from the redline), the speed in Doto 14 and the seat under it.
 */
export class PixelTach {
    readonly boost: PixelBar
    private readonly bars: SVGRectElement[] = []
    private readonly speed: Live
    private readonly redFrom: number
    private lit = -1

    constructor(parent: Element, x: number, y: number, private readonly top: number, redline: number, pod: PodSkin, seat: { label: string; ink: string }, charges: number) {
        el('rect', { x, y, width: 92, height: 88, rx: 6, fill: pod.well }, parent)
        el('path', { d: `M${x + 4} ${y + 88.5}H${x + 88}`, stroke: pod.lip }, parent)
        text(parent, x + 6, y + 10.5, 6, 'BST', { face: 'lcd', fill: pod.accent, opacity: 0.5 })
        this.boost = new PixelBar(parent, x + 24, y + 6, charges, pod)

        // Rev columns: each a fixed height that steps up 2.5 px every second column; the
        // dark part above each is the ghost of the scale
        this.redFrom = Math.max(1, Math.ceil((COLUMNS * redline) / top) - 1)
        let ghost = ''
        for (let i = 0; i < COLUMNS; i++) {
            const cx = x + 10.5 + i * 3.5
            const height = 2 + 2.5 * Math.floor(i / 2)
            const top_ = y + 40 - height
            if (top_ - 0.5 > y + 15.5) ghost += `M${n(cx)} ${n(y + 15.5)}h2.5v${n(top_ - 0.5 - (y + 15.5))}h-2.5Z`
            const red = i >= this.redFrom
            this.bars.push(el('rect', { x: cx, y: top_, width: 2.5, height, fill: red ? podInk.red : pod.accent, 'fill-opacity': red ? 0.3 : 0.08 }, parent))
        }
        el('path', { d: ghost, fill: pod.accent, 'fill-opacity': 0.08 }, parent)
        for (const i of [0, 4, 8, 12, 16, 19]) el('rect', { x: x + 11.2 + i * 3.5, y: y + 42, width: 1, height: 1, fill: pod.accent, 'fill-opacity': 0.4 }, parent)
        el('path', { d: `M${x + 6} ${y + 47.5}H${x + 86}`, stroke: pod.accent, 'stroke-opacity': 0.15, 'stroke-dasharray': '1 1.5' }, parent)

        this.speed = new Live(text(parent, x + 46, y + 65, 14, '0', { face: 'lcd', fill: podInk.digits, anchor: 'middle', tracking: 0.5 }))
        text(parent, x + 46, y + 73, 6, 'KM/H', { face: 'lcd', fill: pod.accent, anchor: 'middle', opacity: 0.5 })
        text(parent, x + 46, y + 83, 8, seat.label, { face: 'lcd', fill: seat.ink, anchor: 'middle' })
    }

    set(rpm: number): void {
        const lit = Math.max(0, Math.min(COLUMNS, Math.round((COLUMNS * rpm) / this.top)))
        if (lit === this.lit) return
        this.lit = lit
        this.bars.forEach((bar, i) => {
            const red = i >= this.redFrom
            const on = i < lit
            bar.setAttribute('fill-opacity', String(on ? 1 : red ? 0.3 : 0.08))
        })
    }

    setSpeed(value: string): void {
        this.speed.set(value)
    }
}
