// The needle tach: an Eye whose ring counts boost charges, with the engine's scale printed
// on the face, the speed on a drum under the hub and the seat's number under that.
//
//   ticks     from r37 inward: 4.5 at each numeral, 2.5 at the halves, 1.5 between
//   numerals  Archivo Narrow 600 8 at r27; red from the redline on, with a red arc at r38.5
//   drum      28 x 12 at 10 px under the hub, Doto 11
//   needle    7 px tail, 35 px tip, rotated as a group (a transform, never a redraw)

import { Eye } from './Eye'
import type { PodSkin } from './skins'
import { podInk } from './skins'
import { arc, el, polar, type Sheet } from './svg'
import { Live, text } from './type'

const SWEEP = 120

export class Tach {
    readonly eye: Eye
    private readonly needle: SVGGElement
    private readonly drum: Live
    private angle = Number.NaN

    constructor(sheet: Sheet, parent: Element, private readonly cx: number, private readonly cy: number, private readonly top: number, redline: number, pod: PodSkin, seat: { label: string; ink: string }, charges: number) {
        this.eye = new Eye(sheet, parent, cx, cy, pod, podInk.face, charges)
        const face = this.eye.face
        const angleOf = (rpm: number) => -SWEEP + (2 * SWEEP * rpm) / top

        el('path', { d: arc(cx, cy, 38.5, angleOf(redline), SWEEP), fill: 'none', stroke: podInk.red, 'stroke-width': 1.25 }, face)

        // Short scales count every 250 rpm and print every 1000; long ones (high-revving
        // families) every 500 and 2000, so the face never crowds
        const numeral = top <= 8000 ? 1000 : 2000
        const minor = numeral / 4
        for (let rpm = 0; rpm <= top + 1; rpm += minor) {
            const kind = rpm % numeral === 0 ? 0 : rpm % (numeral / 2) === 0 ? 1 : 2
            const [length, width] = [[4.5, 1], [2.5, 0.75], [1.5, 0.5]][kind]
            const a = angleOf(rpm)
            const [x0, y0] = polar(cx, cy, 37, a)
            const [x1, y1] = polar(cx, cy, 37 - length, a)
            const ink = rpm >= redline ? podInk.red : podInk.tick
            el('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: ink, 'stroke-width': width, 'stroke-linecap': 'round' }, face)
            if (kind === 0) {
                const [nx, ny] = polar(cx, cy, 27, a)
                text(face, nx, ny + 2.75, 8, String(rpm / 1000), { face: 'dial', fill: ink, anchor: 'middle' })
            }
        }

        el('rect', { x: cx - 14, y: cy + 10, width: 28, height: 12, rx: 3, fill: podInk.drum }, face)
        this.drum = new Live(text(face, cx, cy + 19.6, 11, '000', { face: 'lcd', fill: podInk.digits, anchor: 'middle', tracking: 0.5 }))
        text(face, cx, cy + 31, 8, seat.label, { face: 'label', fill: seat.ink, anchor: 'middle', tracking: 0.8 })

        this.needle = sheet.group(face)
        el('line', { x1: cx, y1: cy + 7, x2: cx, y2: cy - 35, stroke: podInk.needle, 'stroke-width': 1.4, 'stroke-linecap': 'round' }, this.needle)
        el('circle', { cx, cy, r: 3, fill: podInk.hub, stroke: '#000000' }, face)
    }

    /** Revs: the needle stops 4° past either end, like a real one on its pin. */
    set(rpm: number): void {
        const raw = -SWEEP + (2 * SWEEP * rpm) / this.top
        const angle = Math.round(Math.max(-SWEEP - 4, Math.min(SWEEP + 4, raw)) * 4) / 4
        if (angle === this.angle) return
        this.angle = angle
        this.needle.setAttribute('transform', `rotate(${angle} ${this.cx} ${this.cy})`)
    }

    setDrum(value: string): void {
        this.drum.set(value)
    }
}
