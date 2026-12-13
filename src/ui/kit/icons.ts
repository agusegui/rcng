// The arms' icons, 12 x 12, printed on the housing beside their count windows. `cut` is the
// housing colour, for the slots cut through a shape.

import { el } from './svg'

export type ArmIcon = 'gun' | 'rockets' | 'bombs' | 'spare'

export function armIcon(parent: Element, kind: ArmIcon, x: number, y: number, ink: string, cut: string): void {
    const g = el('g', { transform: `translate(${x} ${y})` }, parent)
    const path = (d: string, fill = ink) => el('path', { d, fill }, g)
    const rect = (rx: number, ry: number, w: number, h: number, r = 0, fill = ink) => el('rect', { x: rx, y: ry, width: w, height: h, rx: r || undefined, fill }, g)
    switch (kind) {
        case 'gun': // three rounds
            path('M1.5 10.5V5L2.75 2L4 5V10.5Z')
            path('M4.75 10.5V5L6 2L7.25 5V10.5Z')
            path('M8 10.5V5L9.25 2L10.5 5V10.5Z')
            break
        case 'rockets': // a finned rocket
            path('M4.5 10.5V4.5L6 1.5L7.5 4.5V10.5Z')
            path('M4.5 7.5L2.5 10.5H4.5Z')
            path('M7.5 7.5L9.5 10.5H7.5Z')
            break
        case 'bombs': // a mine and its fuse
            rect(5.25, 4.5, 1.5, 2.5, 0.5)
            rect(1.5, 6.5, 9, 4, 1.5)
            rect(2.5, 8.25, 7, 0.6, 0, cut)
            break
        case 'spare': // a banded canister with a T valve
            rect(3, 1.5, 6, 1.5, 0.75)
            rect(5.25, 3, 1.5, 2.5)
            rect(3.5, 5, 5, 5.5, 1)
            rect(3.5, 6.75, 5, 0.6, 0, cut)
            rect(3.5, 8.5, 5, 0.6, 0, cut)
            break
    }
    // The shelf every icon stands on
    rect(1, 11, 10, 0.75, 0.375)
}
