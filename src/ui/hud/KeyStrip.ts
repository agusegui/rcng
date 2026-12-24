// The controls, on a plate along the bottom edge. Shown on the grid (and for a moment on the
// proving grid), gone once the lights go green. The caps take the device's own shapes: key caps,
// Xbox letters, or the PlayStation's four symbols drawn on round caps. Split screen puts one along
// the bottom of each view, and two on one keyboard get a half each.

import type { ActionName } from '../../core/Inputs'
import { padCap, type PadStyle } from '../../data/controls'
import { capHtml } from '../kit/caps'
import type { Device } from './signals'

/** What a seat drives with: a pad, the keyboard, or one half of it. */
export type StripKind = Device | 'keys-left' | 'keys-right'

/** A pad's strip, from the same table the inputs read (data/controls.ts): the triggers first, then the thumb. */
const padStrip = (style: PadStyle): [string[], string][] => {
    const cap = (action: ActionName) => padCap(style, 'road', action)
    return [
        [[cap('forward')], 'Gas'],
        [[cap('backward')], 'Brake'],
        [[cap('fireGun'), cap('fireRockets'), cap('dropBomb')], 'Arms'],
        [[cap('boost')], 'Boost'],
        [[cap('brake')], 'Drift'],
        [[cap('jump')], 'Jump'],
        [[cap('driveMode')], '2H / 4L'],
        [[cap('respawn')], 'Reset'],
        [[cap('pause')], 'Pause'],
    ]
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
    xbox: padStrip('xbox'),
    playstation: padStrip('playstation'),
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
        this.el.innerHTML = strips[device].map(([caps, name]) => `<span class="keystrip-item">${caps.map((cap) => capHtml(cap, device === 'keys-left' || device === 'keys-right' ? 'keys' : device)).join('')}<em>${name}</em></span>`).join('')
    }

    setVisible(visible: boolean): void {
        this.el.classList.toggle('is-on', visible)
    }
}
