// The controls, on a plate along the bottom edge: shown on the grid (and for a moment on the
// proving grid), gone once the lights go green. Key caps in the device's own shapes.

import type { Device } from './signals'

const strips: Record<Device, [string[], string][]> = {
    keys: [
        [['W', 'A', 'S', 'D'], 'Drive'],
        [['⇧'], 'Boost'],
        [['B'], 'Brake'],
        [['X'], '2H / 4L'],
        [['F', 'E', 'Q'], 'Arms'],
        [['R'], 'Reset'],
        [['C'], 'View'],
        [['G'], 'Garage'],
        [['↵'], 'Start'],
    ],
    pad: [
        [['RT'], 'Drive'],
        [['B'], 'Boost'],
        [['X'], 'Brake'],
        [['R3'], '2H / 4L'],
        [['A', 'RB', 'LB'], 'Arms'],
        [['SEL'], 'Reset'],
        [['STA'], 'Start'],
    ],
}

export class KeyStrip {
    readonly el: HTMLDivElement
    private device: Device | null = null

    constructor(parent: HTMLElement) {
        this.el = document.createElement('div')
        this.el.className = 'keystrip'
        parent.appendChild(this.el)
    }

    setDevice(device: Device): void {
        if (device === this.device) return
        this.device = device
        this.el.innerHTML = strips[device]
            .map(([caps, name]) => `<span class="keystrip-item">${caps.map((cap) => `<kbd class="cap${cap.length > 1 && device === 'pad' ? ' is-wide' : ''}">${cap}</kbd>`).join('')}<em>${name}</em></span>`)
            .join('')
    }

    setVisible(visible: boolean): void {
        this.el.classList.toggle('is-on', visible)
    }
}
