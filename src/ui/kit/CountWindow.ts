// A weapon's count window: 28 x 16 of glass, the count in Doto 11 over a 1.5 px magazine bar.
// One shape; state is colour and text:
//
//   ready   the count in drum white; the bar is the magazine
//   reload  "RLD" small and faint; the bar is the reload coming back
//   empty   "0" in red; the bar is the next round rearming
//   off     "--", dim (peaceful mode, or a slot nothing fills)
//
// `lock` draws a red corner bracket 3 px outside the window (homing rockets have a target).

import type { PodSkin } from './skins'
import { podInk } from './skins'
import { el } from './svg'
import { Live, text } from './type'

export type CountState = 'ready' | 'reload' | 'empty' | 'off'

export class CountWindow {
    private readonly bar: SVGRectElement
    private readonly digits: Live
    private readonly bracket: SVGPathElement
    private key = ''

    constructor(parent: Element, x: number, private readonly y: number, private readonly pod: PodSkin) {
        el('rect', { x, y, width: 28, height: 16, rx: 4, fill: pod.well }, parent)
        el('rect', { x: x + 3, y: y + 12.5, width: 22, height: 1.5, rx: 0.75, fill: pod.accent, 'fill-opacity': 0.12 }, parent)
        this.bar = el('rect', { x: x + 3, y: y + 12.5, width: 0, height: 1.5, rx: 0.75, fill: pod.accent }, parent)
        this.digits = new Live(text(parent, x + 14, y + 10.5, 11, '', { face: 'lcd', fill: podInk.digits, anchor: 'middle' }))
        const [x0, y0, x1, y1] = [x - 3, y - 2, x + 31, y + 18]
        this.bracket = el('path', {
            d: `M${x0} ${y0 + 4}V${y0}H${x0 + 4}M${x1 - 4} ${y0}H${x1}V${y0 + 4}M${x0} ${y1 - 4}V${y1}H${x0 + 4}M${x1 - 4} ${y1}H${x1}V${y1 - 4}`,
            fill: 'none',
            stroke: podInk.alert,
            'stroke-width': 1.25,
        }, parent)
        this.bracket.style.display = 'none'
    }

    /** `fraction`: how full the magazine is, or how far a reload or rearm has come. */
    set(count: number, fraction: number, state: CountState, lock = false): void {
        const f = state === 'off' ? 0 : Math.max(0, Math.min(1, fraction))
        const key = `${count}|${Math.round(f * 44)}|${state}|${lock}`
        if (key === this.key) return
        this.key = key

        this.bar.setAttribute('width', (22 * f).toFixed(2))
        const small = state === 'reload'
        const node = this.digits.node
        if (node.getAttribute('font-size') !== (small ? '8' : '11')) {
            node.setAttribute('font-size', small ? '8' : '11')
            node.setAttribute('y', String(this.y + (small ? 10 : 10.5)))
        }
        this.digits.set(state === 'reload' ? 'RLD' : state === 'off' ? '--' : String(count))
        if (state === 'reload') this.digits.color(this.pod.accent, 0.6)
        else if (state === 'empty') this.digits.color(podInk.alert)
        else this.digits.color(podInk.digits, state === 'off' ? 0.3 : 1)
        this.bracket.style.display = lock ? 'inline' : 'none'
    }
}
