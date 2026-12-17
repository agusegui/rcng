// The camera panel (Esc on the road): the road view, set by hand on the live picture. A drag on the
// view orbits it (round the car, and up or down), the wheel moves it in or out, and a right-drag
// (or ⌥-drag) moves the car up or down the screen: the road ahead gets the rest. The rows show each
// setting, and set it, the lens too. It sets the view you're in (its tabs, or C, flip chase ↔ iso;
// each keeps its own) and nothing stops while it's open: the car still drives, so a setting can be
// tried at speed. Wears P1's pod, like the garage.

import { viewDefaults, viewRange, type DriveView, type RoadView, type ViewSetting } from '../render/cameraViews'
import type { VehicleId } from '../data/vehicles'
import { skinVars } from './kit/skins'
import './kit/tokens.css'
import './camera.css'

interface Row {
    name: ViewSetting
    label: string
    text: (value: number) => string
}

const rows: Row[] = [
    { name: 'pitch', label: 'Angle', text: (value) => `${Math.round(value)}°` },
    { name: 'distance', label: 'Distance', text: (value) => `${value < 20 ? value.toFixed(1) : Math.round(value)} m` },
    { name: 'ahead', label: 'Road ahead', text: (value) => `${Math.round(value * 100)}%` },
    { name: 'fov', label: 'Lens', text: (value) => `${Math.round(value)}°` },
    { name: 'side', label: 'Side', text: (value) => (Math.round(value) === 0 ? '0°' : `${Math.abs(Math.round(value))}° ${value > 0 ? 'R' : 'L'}`) },
]

export interface CameraPanelHooks {
    /** A row was set (the view's settings already hold it). */
    change: (kind: DriveView) => void
    /** A tab: drive in that view. */
    pick: (kind: DriveView) => void
    close: () => void
}

export class CameraPanel {
    readonly root: HTMLDivElement
    private kind: DriveView = 'chase'
    private readonly values = new Map<ViewSetting, HTMLElement>()
    private readonly fills = new Map<ViewSetting, HTMLElement>()
    private readonly marks = new Map<ViewSetting, HTMLElement>()
    private readonly tabs: HTMLButtonElement[]
    private readonly reset: HTMLButtonElement

    constructor(
        parent: HTMLElement,
        private readonly views: Record<DriveView, RoadView>,
        private readonly hooks: CameraPanelHooks,
    ) {
        this.root = document.createElement('div')
        this.root.className = 'cam is-hidden'
        this.root.setAttribute('role', 'dialog')
        this.root.setAttribute('aria-label', 'Camera')
        this.root.innerHTML = `
            <div class="cam-housing">
                <header class="cam-head">
                    <span class="cam-title">Camera</span>
                    <div class="cam-tabs">
                        <button class="cam-tab" type="button" tabindex="-1" data-kind="chase">Chase</button>
                        <button class="cam-tab" type="button" tabindex="-1" data-kind="iso">Iso</button>
                    </div>
                </header>
                <div class="cam-well">
                    ${rows
                        .map(
                            (row) => `
                        <div class="cam-row" data-name="${row.name}">
                            <span>${row.label}</span>
                            <i class="cam-cells"><em></em><s></s></i>
                            <b></b>
                        </div>`,
                        )
                        .join('')}
                </div>
                <p class="cam-hint">Drag to orbit · scroll to zoom<br>Right-drag moves the car up or down</p>
                <footer class="cam-foot">
                    <button class="cam-reset" type="button" tabindex="-1">Reset</button>
                    <button class="cam-done" type="button" tabindex="-1"><kbd class="cap">Esc</kbd>Done</button>
                </footer>
            </div>`
        parent.appendChild(this.root)
        for (const element of this.root.querySelectorAll<HTMLElement>('.cam-row')) {
            const name = element.dataset.name as ViewSetting
            this.values.set(name, element.querySelector('b')!)
            this.fills.set(name, element.querySelector('em')!)
            this.marks.set(name, element.querySelector('s')!)
            this.slide(element.querySelector<HTMLElement>('.cam-cells')!, name)
        }
        this.tabs = [...this.root.querySelectorAll<HTMLButtonElement>('.cam-tab')]
        this.reset = this.root.querySelector('.cam-reset')!
        // Buttons never keep the focus: Enter and Space belong to the car
        this.root.addEventListener('pointerdown', (event) => event.preventDefault())
        this.root.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest('button')
            if (!button) return
            button.blur()
            if (button.dataset.kind) return this.hooks.pick(button.dataset.kind as DriveView)
            if (button === this.reset) {
                Object.assign(this.views[this.kind], viewDefaults[this.kind])
                this.hooks.change(this.kind)
                return
            }
            this.hooks.close()
        })
    }

    get isOpen(): boolean {
        return !this.root.classList.contains('is-hidden')
    }

    /** Show the panel on `kind`'s view, in `car`'s pod. */
    open(kind: DriveView, car: VehicleId): void {
        for (const [name, value] of Object.entries(skinVars(car))) this.root.style.setProperty(name, value)
        this.root.classList.remove('is-hidden')
        this.show(kind)
    }

    close(): void {
        this.root.classList.add('is-hidden')
    }

    /** The view in use (C, a tab) and its settings as they are now. */
    show(kind: DriveView): void {
        this.kind = kind
        for (const tab of this.tabs) tab.classList.toggle('is-active', tab.dataset.kind === kind)
        const view = this.views[kind]
        const range = viewRange[kind]
        let changed = false
        for (const row of rows) {
            const [min, max] = range[row.name]
            const share = (value: number) => `${(((value - min) / (max - min)) * 100).toFixed(2)}%`
            this.values.get(row.name)!.textContent = row.text(view[row.name])
            this.fills.get(row.name)!.style.width = share(view[row.name])
            this.marks.get(row.name)!.style.left = share(viewDefaults[kind][row.name])
            changed ||= Math.abs(view[row.name] - viewDefaults[kind][row.name]) > 1e-6
        }
        this.reset.disabled = !changed
    }

    /** A row's cells: press or drag along them to set the value. */
    private slide(cells: HTMLElement, name: ViewSetting): void {
        const set = (event: PointerEvent) => {
            const box = cells.getBoundingClientRect()
            const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
            const [min, max] = viewRange[this.kind][name]
            let value = min + share * (max - min)
            // Within a cell of the default, it snaps there: straight behind, as shipped
            if (Math.abs(value - viewDefaults[this.kind][name]) < (max - min) / 48) value = viewDefaults[this.kind][name]
            this.views[this.kind][name] = value
            this.hooks.change(this.kind)
        }
        cells.addEventListener('pointerdown', (event) => {
            cells.setPointerCapture(event.pointerId)
            set(event)
        })
        cells.addEventListener('pointermove', (event) => {
            if (cells.hasPointerCapture(event.pointerId)) set(event)
        })
    }
}
