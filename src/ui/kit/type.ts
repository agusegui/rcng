// Type on the grid. Cap heights were measured from the font files, so caps text centres in
// its box to the pixel: baseline = top + floor((box + cap height) / 2).
//
//   lcd    Doto 900. No tracking: its 0.6 em advance already holds the gap. The console uses
//          10 / 20 / 30 px (dots on whole pixels); the race pod's small screens follow its
//          Paper board (6 to 16 px).
//   label  Archivo Narrow 700, 10 px caps, 0.6 px tracking.
//   dial   Archivo Narrow 600, gauge numerals.
//   num    Archivo 800 (key caps).
//   plate  Archivo 900 (player plates, pins).
//   mono   Share Tech Mono (odometer drums, count windows).

import { el, type Attrs } from './svg'

export type Face = 'lcd' | 'label' | 'dial' | 'num' | 'plate' | 'mono'

export const faces: Record<Face, { family: string; weight: number; capHeight: number }> = {
    lcd: { family: 'Doto', weight: 900, capHeight: 0.695 },
    label: { family: 'Archivo Narrow', weight: 700, capHeight: 0.686 },
    dial: { family: 'Archivo Narrow', weight: 600, capHeight: 0.686 },
    num: { family: 'Archivo', weight: 800, capHeight: 0.6871 },
    plate: { family: 'Archivo', weight: 900, capHeight: 0.688 },
    mono: { family: 'Share Tech Mono', weight: 400, capHeight: 0.7 },
}

/** Doto is monospaced: every character advances 0.6 em. */
export const LCD_ADVANCE = 0.6
/** Label tracking, in px at 10 px. */
export const LABEL_TRACKING = 0.6

/** The baseline that centres cap height in [top, top + box]; an odd remainder biases 1 px up. */
export function baseline(top: number, box: number, face: Face, size: number): number {
    return top + Math.floor((box + faces[face].capHeight * size) / 2)
}

export interface TextStyle {
    face?: Face
    fill?: string
    anchor?: 'start' | 'middle' | 'end'
    /** Tracking in px. */
    tracking?: number
    opacity?: number
}

/**
 * Text at a baseline. SVG adds tracking after the last glyph too, so centred and end-anchored
 * text is nudged back by it to stay optically true.
 */
export function text(parent: Element, x: number, y: number, size: number, value: string, style: TextStyle = {}): SVGTextElement {
    const { face = 'label', fill = '#ffffff', anchor = 'start', tracking = 0, opacity = 1 } = style
    const shift = tracking ? (anchor === 'middle' ? tracking / 2 : anchor === 'end' ? tracking : 0) : 0
    const attrs: Attrs = {
        x: x + shift,
        y,
        'text-anchor': anchor,
        'font-family': faces[face].family,
        'font-weight': faces[face].weight,
        'font-size': size,
        'letter-spacing': tracking || undefined,
        fill,
        'fill-opacity': opacity === 1 ? undefined : opacity,
    }
    const node = el('text', attrs, parent)
    node.textContent = value
    return node
}

/** Text whose caps centre in a box [top, top + box]. */
export function textIn(parent: Element, x: number, top: number, box: number, size: number, value: string, style: TextStyle = {}): SVGTextElement {
    return text(parent, x, baseline(top, box, style.face ?? 'label', size), size, value, style)
}

/** A label: Archivo Narrow 10 caps, tracked. */
export function label(parent: Element, x: number, top: number, box: number, value: string, fill: string, anchor: TextStyle['anchor'] = 'start'): SVGTextElement {
    return textIn(parent, x, top, box, 10, value, { face: 'label', fill, anchor, tracking: LABEL_TRACKING })
}

/** A text node that only touches the DOM when its value or colour changes. */
export class Live {
    private value = ''
    private fill = ''
    private opacity = -1

    constructor(readonly node: SVGTextElement) {
        this.value = node.textContent ?? ''
    }

    set(value: string): void {
        if (value === this.value) return
        this.value = value
        this.node.textContent = value
    }

    color(fill: string, opacity = 1): void {
        if (fill !== this.fill) {
            this.fill = fill
            this.node.setAttribute('fill', fill)
        }
        if (opacity !== this.opacity) {
            this.opacity = opacity
            this.node.setAttribute('fill-opacity', String(opacity))
        }
    }

    /** Move it (an LCD's ordinal changes width). */
    x(x: number): void {
        this.node.setAttribute('x', String(x))
    }
}

/** Show or hide a node, writing only on change (an inline style beats a display attribute). */
export function shown(node: SVGElement, visible: boolean): void {
    const want = visible ? 'inline' : 'none'
    if (node.style.display !== want) node.style.display = want
}
