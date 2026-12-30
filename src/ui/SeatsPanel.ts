// Split screen's seats, in the paddock: a chip per player at the screen, in their colour, with the car
// they'll race, their vault and what they drive with. The bench (the builder and the car on the
// deck) is one player's at a time: their chip is lit, and anyone takes it by touching the builder's
// keys. A guest's chip has arrows for its car and an × to leave. The last chip says how the next
// player gets in: ✕ / A on a pad no one holds, or the keyboard's right half (P, or a click).

import type { Device, InputSource } from '../core/Inputs'
import type { VehicleId } from '../data/vehicles'
import { boardScale } from './kit/board'
import { capHtml } from './kit/caps'
import { playerColors, skins } from './kit/skins'
import './seats.css'

export interface SeatInfo {
    car: VehicleId
    source: InputSource
    device: Device
    /** Its pad's name ('DualSense'), while the pad's there; null without one. */
    pad: string | null
    /** It had a pad and the pad's gone: its seat waits. */
    lost: boolean
    /** At the bench: the builder and the deck are theirs. */
    bench: boolean
    /** Their vault's credits (null: Free Range, nothing to spend). */
    credits: number | null
}

export interface SeatsHandlers {
    /** A guest's car: one step along the line-up. */
    onStep: (index: number, step: number) => void
    onLeave: (index: number) => void
    /** A second driver on the keyboard's right half. */
    onAdd: () => void
}

const MAX = 4

export class SeatsPanel {
    readonly el: HTMLDivElement
    private key = ''

    constructor(parent: HTMLElement, handlers: SeatsHandlers) {
        this.el = document.createElement('div')
        this.el.className = 'seats'
        parent.appendChild(this.el)
        this.fit()
        window.addEventListener('resize', () => this.fit())
        this.el.addEventListener('click', (event) => {
            const button = (event.target as HTMLElement).closest('button')
            if (!button) return
            const index = Number(button.dataset.seat)
            if (button.dataset.act === 'prev') handlers.onStep(index, -1)
            if (button.dataset.act === 'next') handlers.onStep(index, 1)
            if (button.dataset.act === 'leave') handlers.onLeave(index)
            if (button.dataset.act === 'add') handlers.onAdd()
        })
    }

    setVisible(visible: boolean): void {
        this.el.classList.toggle('is-hidden', !visible)
    }

    /** At the builder's scale: the chips stand under its rail, as wide as it is. */
    private fit(): void {
        this.el.style.zoom = String(boardScale())
    }

    /** `spare`: a connected pad no one holds (it's offered the next seat by its own button). */
    update(seats: SeatInfo[], spare: Device | null): void {
        const key = JSON.stringify([seats, spare])
        if (key === this.key) return
        this.key = key
        const chips = seats.length > 1 ? seats.map((seat, i) => this.chip(seat, i)) : []
        if (seats.length < MAX) {
            const cross = capHtml(spare === 'xbox' ? 'A' : '✕', spare ?? 'playstation')
            const keyboardFree = !seats.some((seat) => seat.source.keys === 'right')
            const how = spare || !keyboardFree ? `${cross} to join` : `${cross} new pad ${capHtml('P', 'keys')} keys`
            const body = `<b class="seats-next">+ P${seats.length + 1}</b><em class="seats-with">${how}</em>`
            const lit = spare ? ' is-lit' : ''
            chips.push(
                keyboardFree
                    ? `<button class="seats-add${lit}" data-act="add" title="Press ✕ / A on another pad to join. A click, or P, adds a driver on the keyboard's arrows (P1 moves to WASD).">${body}</button>`
                    : `<div class="seats-add${lit}">${body}</div>`,
            )
        }
        this.el.innerHTML = chips.join('')
    }

    private chip(seat: SeatInfo, i: number): string {
        const guest = i > 0
        const arrows = (act: string, glyph: string) => `<button class="seats-step" data-act="${act}" data-seat="${i}" aria-label="${act === 'prev' ? 'Previous' : 'Next'} car">${glyph}</button>`
        return `<div class="seats-chip${seat.bench ? ' is-bench' : ''}" style="--seat:${playerColors[i]}">
            <b class="seats-tag">P${i + 1}</b>
            <span class="seats-line">${guest ? arrows('prev', '‹') : ''}<span class="seats-car">${skins[seat.car].name}</span>${guest ? arrows('next', '›') : ''}${seat.credits === null ? '' : `<span class="seats-cr">${seat.credits.toLocaleString('en-US')}</span>`}</span>
            <em class="seats-with${seat.lost ? ' is-lost' : ''}">${withLabel(seat)}</em>
            ${guest ? `<button class="seats-leave" data-act="leave" data-seat="${i}" aria-label="Leave">×</button>` : ''}
        </div>`
    }
}

/** What a seat drives with. */
function withLabel(seat: SeatInfo): string {
    if (seat.lost && (seat.source.keys === 'none' || seat.device !== 'keys')) return 'Press any button'
    if (seat.pad && (seat.source.keys === 'none' || seat.device !== 'keys')) return seat.pad
    if (seat.source.keys === 'left') return 'WASD'
    if (seat.source.keys === 'right') return 'Arrows'
    return 'Keyboard'
}
