// Where everything goes, for one to four drivers. Pure geometry, in CSS pixels at 1:1.
//
//   1P  one view; the pod in the top-left corner, the console top-right.
//   2P  views stacked with an 8 px seam; each pod in its view's top-left corner; the console
//       across the seam on the right.
//   3P / 4P  quarters; pods in each view's top outer corner (where the sky is); the round
//       centre pod at the cross (3P turns the spare quarter into the map).
//
// Nothing is scaled: every driver count uses the same 360 x 112 pod.

import { CONSOLE } from './Console'
import { POD } from './Pod'

export interface Rect {
    x: number
    y: number
    w: number
    h: number
}

export interface HudLayout {
    views: Rect[]
    pods: Rect[]
    /** The race's own unit: the console (1P, 2P) or the centre pod (3P, 4P). */
    shared: { kind: 'console' | 'centre'; rect: Rect } | null
}

/** Inset from a view's edges, and the seam between views. */
export const INSET = 16
export const SEAM = 8
/** The 4P centre pod: a map dome over the order screen. */
export const CENTRE = { w: 160, h: 272 }

export function hudLayout(drivers: number, width: number, height: number): HudLayout {
    const W = Math.floor(width)
    const H = Math.floor(height)
    const pod = (x: number, y: number): Rect => ({ x, y, w: POD.w, h: POD.h })
    if (drivers <= 1) {
        return {
            views: [{ x: 0, y: 0, w: W, h: H }],
            pods: [pod(INSET, INSET)],
            shared: { kind: 'console', rect: { x: W - INSET - CONSOLE.w, y: INSET, w: CONSOLE.w, h: CONSOLE.h } },
        }
    }
    const half = Math.floor((H - SEAM) / 2)
    if (drivers === 2) {
        return {
            views: [{ x: 0, y: 0, w: W, h: half }, { x: 0, y: half + SEAM, w: W, h: H - half - SEAM }],
            pods: [pod(INSET, INSET), pod(INSET, half + SEAM + INSET)],
            shared: { kind: 'console', rect: { x: W - INSET - CONSOLE.w, y: Math.round(H / 2 - CONSOLE.h / 2), w: CONSOLE.w, h: CONSOLE.h } },
        }
    }
    const mid = Math.floor((W - SEAM) / 2)
    const views = [
        { x: 0, y: 0, w: mid, h: half },
        { x: mid + SEAM, y: 0, w: W - mid - SEAM, h: half },
        { x: 0, y: half + SEAM, w: mid, h: H - half - SEAM },
        { x: mid + SEAM, y: half + SEAM, w: W - mid - SEAM, h: H - half - SEAM },
    ].slice(0, drivers)
    return {
        views,
        // Outer top corners: left views hug the left edge, right views the right edge
        pods: views.map((view, i) => pod(i % 2 === 0 ? view.x + INSET : view.x + view.w - INSET - POD.w, view.y + INSET)),
        shared: { kind: 'centre', rect: { x: Math.round(W / 2 - CENTRE.w / 2), y: Math.round(H / 2 - CENTRE.h / 2), ...CENTRE } },
    }
}

export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by })
