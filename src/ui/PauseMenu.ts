// The pause menu (Options / Menu on any player's pad, P on the keyboard): the race holds, everyone's.
// Resume, the controls, restart, back to the paddock. It opens by itself when a player's pad drops
// out, so a flat battery doesn't cost them the race. Wears P1's pod, like the garage.

import type { Device } from '../core/Inputs'
import type { VehicleId } from '../data/vehicles'
import { ControlsPanel, type ControlsOptions } from './ControlsPanel'
import { boardScale } from './kit/board'
import { skinVars } from './kit/skins'
import './kit/tokens.css'
import './pause.css'

export type PauseItem = 'resume' | 'controls' | 'restart' | 'paddock'

const items: { id: PauseItem; label: string }[] = [
    { id: 'resume', label: 'Resume' },
    { id: 'controls', label: 'Controls' },
    { id: 'restart', label: 'Restart' },
    { id: 'paddock', label: 'Paddock' },
]

export interface PauseHooks extends ControlsOptions {
    pick: (item: Exclude<PauseItem, 'controls'>) => void
}

export class PauseMenu {
    private readonly root: HTMLDivElement
    private readonly title: HTMLElement
    private readonly buttons: HTMLButtonElement[]
    private readonly controls: ControlsPanel
    private at = 0
    private device: Device = 'keys'
    private split = false

    constructor(
        parent: HTMLElement,
        private readonly hooks: PauseHooks,
    ) {
        this.root = document.createElement('div')
        this.root.className = 'pause is-hidden'
        this.root.setAttribute('role', 'dialog')
        this.root.setAttribute('aria-label', 'Paused')
        this.root.innerHTML = `
            <div class="pause-housing">
                <span class="pause-title"></span>
                <div class="pause-well">${items.map(({ id, label }) => `<button class="pause-item" type="button" tabindex="-1" data-item="${id}">${label}</button>`).join('')}</div>
            </div>`
        parent.appendChild(this.root)
        this.title = this.root.querySelector('.pause-title')!
        this.buttons = [...this.root.querySelectorAll<HTMLButtonElement>('.pause-item')]
        this.controls = new ControlsPanel(this.root, hooks)
        // Buttons never keep the focus: Enter and Space belong to the game
        this.root.addEventListener('pointerdown', (event) => event.preventDefault())
        this.root.addEventListener('pointerover', (event) => {
            const at = this.buttons.indexOf((event.target as HTMLElement).closest('.pause-item')!)
            if (at >= 0) this.select(at)
        })
        this.root.addEventListener('click', (event) => {
            if (event.target === this.root && this.controls.isOpen) return this.showControls(false)
            const at = this.buttons.indexOf((event.target as HTMLElement).closest('.pause-item')!)
            if (at < 0) return
            this.select(at)
            this.accept()
        })
        this.fit()
        window.addEventListener('resize', () => this.fit())
    }

    get isOpen(): boolean {
        return !this.root.classList.contains('is-hidden')
    }

    open(title: string, car: VehicleId, device: Device, split: boolean): void {
        for (const [name, value] of Object.entries(skinVars(car))) this.root.style.setProperty(name, value)
        this.title.textContent = title
        this.device = device
        this.split = split
        this.showControls(false)
        this.select(0)
        this.root.classList.remove('is-hidden')
    }

    close(): void {
        this.controls.close()
        this.root.classList.add('is-hidden')
    }

    /** ↑ ↓ along the items; ← → along the controls' pages. */
    step(direction: 'left' | 'right' | 'up' | 'down', device: Device): void {
        this.device = device
        const by = direction === 'left' || direction === 'up' ? -1 : 1
        if (this.controls.isOpen) return void ((direction === 'left' || direction === 'right') && this.controls.step(by))
        if (direction === 'up' || direction === 'down') this.select((this.at + by + items.length) % items.length)
    }

    accept(): void {
        if (this.controls.isOpen) return // ✕ only lights up there: ○ leaves
        const { id } = items[this.at]
        if (id === 'controls') this.showControls(true)
        else this.hooks.pick(id)
    }

    /** Out of the controls, or back to the race. */
    back(): void {
        if (this.controls.isOpen) this.showControls(false)
        else this.hooks.pick('resume')
    }

    private showControls(open: boolean): void {
        this.root.classList.toggle('is-controls', open)
        if (open) this.controls.open(this.device, this.split)
        else this.controls.close()
    }

    private select(at: number): void {
        this.at = at
        this.buttons.forEach((button, i) => button.classList.toggle('is-active', i === at))
    }

    /** The builder's board scale: quarter steps on bigger windows. */
    private fit(): void {
        this.root.style.setProperty('--zoom', String(boardScale()))
    }
}
