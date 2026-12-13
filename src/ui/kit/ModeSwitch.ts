// A two-position selector behind glass (the drive mode: 2H | 4L). The engaged side is lit on a
// tinted pad; the other is printed faint. The side the ground asks for blinks red; a shift in
// progress flickers the side it's going to.

import { well } from './shell'
import type { PodSkin } from './skins'
import { podInk } from './skins'
import { el } from './svg'
import { Live, text } from './type'

export class ModeSwitch {
    private readonly pads: SVGRectElement[]
    private readonly labels: Live[]
    private key = ''

    constructor(parent: Element, x: number, y: number, names: [string, string], private readonly pod: PodSkin) {
        well(parent, x, y, 92, 16, 4, pod)
        this.pads = [0, 1].map((i) => el('rect', { x: x + 2 + i * 45, y: y + 2, width: 43, height: 12, rx: 2.5, fill: pod.accent, 'fill-opacity': 0 }, parent))
        this.labels = names.map((name, i) => new Live(text(parent, x + 23.5 + i * 45, y + 11.5, 9, name, { face: 'lcd', fill: pod.accent, anchor: 'middle', opacity: 0.22 })))
    }

    /** `active` and `advised` are 0 or 1; `blink` is the shared 6 Hz phase. */
    set(active: number, advised: number | null, shifting: boolean, blink: boolean): void {
        const key = `${active}|${advised}|${shifting && blink}|${advised !== null && blink}`
        if (key === this.key) return
        this.key = key
        const { accent } = this.pod
        for (let i = 0; i < 2; i++) {
            const engaged = i === active && !(shifting && !blink)
            const alarm = i === advised && blink
            this.pads[i].setAttribute('fill', alarm ? podInk.alert : accent)
            this.pads[i].setAttribute('fill-opacity', String(alarm ? 0.25 : engaged ? 0.15 : 0))
            this.labels[i].color(alarm ? podInk.alert : accent, alarm || i === active ? 1 : 0.22)
        }
    }
}
