// The controls, on a plate along the bottom edge. Shown on the grid (and for a moment on the
// proving grid), gone once the lights go green. The caps take the device's own shapes: key caps,
// Xbox letters, or the PlayStation's four symbols drawn on round caps. Split screen puts one along
// the bottom of each view, and two on one keyboard get a half each.

import type { Device } from './signals'

/** What a seat drives with: a pad, the keyboard, or one half of it. */
export type StripKind = Device | 'keys-left' | 'keys-right'

/** The PlayStation face buttons, drawn 8 × 8 in the cap's ink. */
const shapes: Record<string, [label: string, svg: string]> = {
    '✕': ['Cross', '<path d="M1.5 1.5L6.5 6.5M6.5 1.5L1.5 6.5"/>'],
    '○': ['Circle', '<circle cx="4" cy="4" r="2.9"/>'],
    '□': ['Square', '<rect x="1.25" y="1.25" width="5.5" height="5.5"/>'],
    '△': ['Triangle', '<path d="M4 1.1L7 6.4H1Z"/>'],
}

const strips: Record<StripKind, [string[], string][]> = {
    'keys-left': [
        [['W', 'A', 'S', 'D'], 'Drive'],
        [['⇧'], 'Boost'],
        [['B'], 'Brake'],
        [['X'], '2H / 4L'],
        [['F', 'E', 'Q'], 'Arms'],
        [['R'], 'Reset'],
        [['C'], 'View'],
        [['ESC'], 'Camera'],
        [['↵'], 'Start'],
    ],
    'keys-right': [
        [['↑', '←', '↓', '→'], 'Drive'],
        [['I'], 'Boost'],
        [[','], 'Brake'],
        [['O'], '2H / 4L'],
        [['J', 'K', 'L'], 'Arms'],
        [['/'], 'Reset'],
        [['.'], 'View'],
    ],
    keys: [
        [['W', 'A', 'S', 'D'], 'Drive'],
        [['⇧'], 'Boost'],
        [['B'], 'Brake'],
        [['X'], '2H / 4L'],
        [['F', 'E', 'Q'], 'Arms'],
        [['R'], 'Reset'],
        [['C'], 'View'],
        [['ESC'], 'Camera'],
        [['G'], 'Garage'],
        [['↵'], 'Start'],
    ],
    xbox: [
        [['RT'], 'Drive'],
        [['B'], 'Boost'],
        [['X'], 'Brake'],
        [['R3'], '2H / 4L'],
        [['A', 'RB', 'LB'], 'Arms'],
        [['VIEW'], 'Reset'],
        [['L3'], 'View'],
        [['MENU'], 'Start'],
    ],
    playstation: [
        [['R2'], 'Drive'],
        [['○'], 'Boost'],
        [['□'], 'Brake'],
        [['R3'], '2H / 4L'],
        [['✕', 'R1', 'L1'], 'Arms'],
        [['CREATE'], 'Reset'],
        [['L3'], 'View'],
        [['PAD'], 'Garage'],
        [['OPTIONS'], 'Start'],
    ],
}

export class KeyStrip {
    readonly el: HTMLDivElement
    private device: StripKind | null = null

    constructor(parent: HTMLElement) {
        this.el = document.createElement('div')
        this.el.className = 'keystrip'
        parent.appendChild(this.el)
    }

    setDevice(device: StripKind): void {
        if (device === this.device) return
        this.device = device
        this.el.innerHTML = strips[device].map(([caps, name]) => `<span class="keystrip-item">${caps.map((cap) => this.cap(cap, device)).join('')}<em>${name}</em></span>`).join('')
    }

    setVisible(visible: boolean): void {
        this.el.classList.toggle('is-on', visible)
    }

    /** Pad buttons are round: a pill for a name, a circle for a face button. */
    private cap(cap: string, device: StripKind): string {
        const shape = device === 'playstation' ? shapes[cap] : undefined
        if (shape) return `<kbd class="cap is-face" aria-label="${shape[0]}"><svg viewBox="0 0 8 8" width="8" height="8" aria-hidden="true">${shape[1]}</svg></kbd>`
        const round = device === 'xbox' || device === 'playstation' ? (cap.length > 1 ? ' is-wide' : ' is-face') : ''
        return `<kbd class="cap${round}">${cap}</kbd>`
    }
}
