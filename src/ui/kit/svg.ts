// The kit's drawing surface. An instrument draws once into a Sheet (an <svg> at 1:1, never
// scaled) and keeps references to the few nodes that move; per-frame updates touch only those.
//
// Angles are in degrees, 0 = straight up, clockwise, as on a gauge face.

const NS = 'http://www.w3.org/2000/svg'

export type Attrs = Record<string, string | number | undefined>
/** A gradient stop: offset (0..1), colour, opacity. */
export type Stop = [number, string, number?]

let serial = 0

/** Round to 2 decimals for path data, dropping trailing zeros. */
export const n = (value: number): string => String(Math.round(value * 100) / 100)

export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
    const t = (deg * Math.PI) / 180
    return [cx + r * Math.sin(t), cy - r * Math.cos(t)]
}

export function arc(cx: number, cy: number, r: number, a0: number, a1: number): string {
    const [x0, y0] = polar(cx, cy, r, a0)
    const [x1, y1] = polar(cx, cy, r, a1)
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0
    const sweep = a1 > a0 ? 1 : 0
    return `M${n(x0)} ${n(y0)} A${n(r)} ${n(r)} 0 ${large} ${sweep} ${n(x1)} ${n(y1)}`
}

/** A filled wedge from a0 to a1; a full turn is a circle. */
export function pie(cx: number, cy: number, r: number, a0: number, a1: number): string {
    if (a1 - a0 >= 359.9) return `M${n(cx - r)} ${n(cy)} a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0 a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`
    if (a1 - a0 <= 0.01) return ''
    return `M${n(cx)} ${n(cy)} L${arc(cx, cy, r, a0, a1).slice(1)}Z`
}

/** A rectangle with its own radius at each corner: top-left, top-right, bottom-right, bottom-left. */
export function rrect(x: number, y: number, w: number, h: number, [tl, tr, br, bl]: Corners): string {
    return (
        `M${x + tl} ${y} H${x + w - tr} A${tr} ${tr} 0 0 1 ${x + w} ${y + tr} V${y + h - br} A${br} ${br} 0 0 1 ${x + w - br} ${y + h} ` +
        `H${x + bl} A${bl} ${bl} 0 0 1 ${x} ${y + h - bl} V${y + tl} A${tl} ${tl} 0 0 1 ${x + tl} ${y}Z`
    )
}

export type Corners = [number, number, number, number]

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, parent?: Element): SVGElementTagNameMap[K] {
    const node = document.createElementNS(NS, tag)
    for (const key in attrs) {
        const value = attrs[key]
        if (value !== undefined) node.setAttribute(key, typeof value === 'number' ? n(value) : value)
    }
    parent?.appendChild(node)
    return node
}

/**
 * One <svg> drawn at 1:1. Gradients get ids unique to the page, so any number of sheets
 * (four pods, the gallery's six skins) can live side by side.
 */
export class Sheet {
    readonly svg: SVGSVGElement
    private readonly defs: SVGDefsElement
    private readonly prefix = `k${++serial}`
    private ids = 0

    constructor(
        readonly width: number,
        readonly height: number,
        className = '',
    ) {
        this.svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: className, 'aria-hidden': 'true' })
        this.defs = el('defs', {}, this.svg)
    }

    /** Wipe everything (a car swap redraws the face). */
    clear(): void {
        while (this.svg.lastChild && this.svg.lastChild !== this.defs) this.svg.lastChild.remove()
        this.defs.replaceChildren()
    }

    private id(): string {
        return `${this.prefix}g${++this.ids}`
    }

    /** A top-to-bottom gradient (x2, y2 turn it); returns the url() to fill with. */
    linear(stops: Stop[], x2 = 0, y2 = 1): string {
        const id = this.id()
        const gradient = el('linearGradient', { id, x1: 0, y1: 0, x2, y2 }, this.defs)
        stops.forEach(([offset, color, opacity]) => el('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }, gradient))
        return `url(#${id})`
    }

    radial(stops: Stop[], cx = 0.5, cy = 0.5, r = 0.5): string {
        const id = this.id()
        const gradient = el('radialGradient', { id, cx, cy, r }, this.defs)
        stops.forEach(([offset, color, opacity]) => el('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }, gradient))
        return `url(#${id})`
    }

    /** A clip path from a path's data; returns the url() for clip-path. */
    clip(d: string): string {
        const id = this.id()
        el('path', { d }, el('clipPath', { id }, this.defs))
        return `url(#${id})`
    }

    group(parent: Element = this.svg, attrs: Attrs = {}): SVGGElement {
        return el('g', attrs, parent)
    }
}
