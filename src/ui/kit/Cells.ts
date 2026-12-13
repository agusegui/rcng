// A row of segment cells in a well (the hull bar): ten 5.6 x 8 cells on an 8.4 px pitch in
// 92 x 16 of glass. Lit cells take the car's LCD colour, red once three or fewer are left;
// unlit ones stay printed faint. The Wedge's cells are square pixels.

import { well } from './shell'
import type { PodSkin } from './skins'
import { podInk } from './skins'
import { el } from './svg'

export class Cells {
    private readonly cells: SVGRectElement[] = []
    private key = ''

    constructor(parent: Element, x: number, y: number, count: number, private readonly pod: PodSkin) {
        well(parent, x, y, 92, 16, 4, pod)
        const round = pod.form === 'pixel' ? 0 : 1.2
        for (let i = 0; i < count; i++) {
            this.cells.push(el('rect', { x: x + 5 + 8.4 * i, y: y + 4, width: 5.6, height: 8, rx: round, fill: pod.accent, 'fill-opacity': 0.12 }, parent))
        }
    }

    /** `fraction` 0..1 (any hull left shows a cell). `flash`: lit cells white (a shield). */
    set(fraction: number, flash = false): void {
        const count = this.cells.length
        const lit = fraction <= 0 ? 0 : Math.max(1, Math.min(count, Math.ceil(fraction * count - 1e-6)))
        const key = `${lit}|${flash}`
        if (key === this.key) return
        this.key = key
        const on = flash ? podInk.digits : lit <= 3 ? podInk.alert : this.pod.accent
        this.cells.forEach((cell, i) => {
            cell.setAttribute('fill', i < lit ? on : this.pod.accent)
            cell.setAttribute('fill-opacity', i < lit ? '1' : '0.12')
        })
    }
}
