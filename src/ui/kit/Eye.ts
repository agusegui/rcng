// An eye: the pod's round instrument. The tach and the nav are the same part (one bezel,
// one 240° ring of arcs, one face), so the pod reads as two eyes either side of the screens.
//
//   r48     bezel, a lit top edge and a shaded bottom one
//   r44.5   the ring: N arcs over 240° (6° gaps) in a dark channel; lit arcs show a count
//           and the one in progress (boost charges on the tach, laps on the nav)
//   r41     the face's black rim, r40.5 the face

import type { PodSkin } from './skins'
import { podInk } from './skins'
import { arc, el, type Sheet } from './svg'

export const EYE = { r: 48, ring: 44.5, face: 40.5 }
const SWEEP = 120
const GAP = 6

/** The arcs round an eye. */
export class SegmentRing {
    private readonly track: SVGPathElement
    private readonly lit: SVGPathElement
    private readonly dim: SVGPathElement
    private readonly spans: [number, number][] = []
    private key = ''
    private alarmed = false

    constructor(parent: Element, private readonly cx: number, private readonly cy: number, segments: number, private readonly pod: PodSkin) {
        this.track = el('path', { fill: 'none', stroke: pod.track, 'stroke-width': 3.5, 'stroke-linecap': 'round' }, parent)
        this.dim = el('path', { fill: 'none', stroke: pod.accent, 'stroke-opacity': 0.45, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, parent)
        this.lit = el('path', { fill: 'none', stroke: pod.accent, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, parent)
        this.setSegments(segments)
    }

    /** Re-cut the ring (the race's lap count). */
    setSegments(segments: number): void {
        const count = Math.max(1, Math.round(segments))
        const span = (2 * SWEEP - GAP * (count - 1)) / count
        this.spans.length = 0
        for (let i = 0; i < count; i++) {
            const a0 = -SWEEP + i * (span + GAP)
            this.spans.push([a0, a0 + span])
        }
        this.track.setAttribute('d', this.spans.map(([a0, a1]) => arc(this.cx, this.cy, EYE.ring, a0, a1)).join(' '))
        this.key = ''
    }

    get segments(): number {
        return this.spans.length
    }

    /**
     * `full` arcs lit, then the next one lit `partial` of the way (0..1). `dim`: the partial
     * one is coming back rather than being spent (a charge regenerating).
     */
    set(full: number, partial = 0, dim = false): void {
        const lit = Math.max(0, Math.min(this.spans.length, Math.floor(full)))
        const part = lit < this.spans.length ? Math.max(0, Math.min(1, partial)) : 0
        // Quantised to half a degree: the path only changes when it would show
        const step = Math.round(part * (this.spans[0][1] - this.spans[0][0]) * 2) / 2
        const key = `${lit}|${step}|${dim}`
        if (key === this.key) return
        this.key = key
        const arcs = this.spans.slice(0, lit).map(([a0, a1]) => arc(this.cx, this.cy, EYE.ring, a0, a1))
        let partialPath = ''
        if (step >= 1) {
            const [a0] = this.spans[lit]
            partialPath = arc(this.cx, this.cy, EYE.ring, a0, a0 + step)
        }
        this.lit.setAttribute('d', [...arcs, dim ? '' : partialPath].join(' ').trim())
        this.dim.setAttribute('d', dim ? partialPath : '')
    }

    /** The channel flashes red (an empty tank pressed). */
    alarm(on: boolean): void {
        if (on === this.alarmed) return
        this.alarmed = on
        this.track.setAttribute('stroke', on ? podInk.alert : this.pod.track)
    }
}

export class Eye {
    readonly ring: SegmentRing
    /** Draw the face's contents in here. */
    readonly face: SVGGElement

    constructor(sheet: Sheet, parent: Element, readonly cx: number, readonly cy: number, pod: PodSkin, faceFill: string, segments: number) {
        const group = sheet.group(parent)
        el('circle', { cx, cy, r: EYE.r, fill: pod.bezel }, group)
        const edge = EYE.r - 0.4
        el('path', { d: `M${cx - edge} ${cy}A${edge} ${edge} 0 0 1 ${cx + edge} ${cy}`, fill: 'none', stroke: pod.sheen, 'stroke-width': 0.8 }, group)
        el('path', { d: `M${cx + edge} ${cy}A${edge} ${edge} 0 0 1 ${cx - edge} ${cy}`, fill: 'none', stroke: pod.shade, 'stroke-width': 0.8 }, group)
        el('circle', { cx, cy, r: 41.7, fill: 'none', stroke: '#000000', 'stroke-opacity': 0.4, 'stroke-width': 1.4 }, group)
        this.ring = new SegmentRing(group, cx, cy, segments, pod)
        el('circle', { cx, cy, r: 41, fill: podInk.rim }, group)
        el('circle', { cx, cy, r: EYE.face, fill: faceFill }, group)
        this.face = sheet.group(group)
    }
}
