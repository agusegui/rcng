// Split screen's seats, in the paddock: a chip per player at the screen, in their colour, with the car
// they'll race, their vault and what they drive with. The bench (the builder and the car on the
// deck) is one player's at a time: their chip is lit, and anyone takes it by touching the builder's
// keys. A guest's chip has arrows for its car and an × to leave. The last chip adds a player on the
// keyboard's right half (as P does), and says a pad joins with its Select (Xbox View, PlayStation Create).

import type { Device, InputSource } from '../core/Inputs'
import type { VehicleId } from '../data/vehicles'
import { playerColors, skins } from './kit/skins'
import './seats.css'

export interface SeatInfo {
    car: VehicleId
    source: InputSource
    device: Device
    /** At the bench: the builder and the deck are theirs. */
    bench: boolean
    /** Their vault's credits (null: ?free, nothing to spend). */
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

    update(seats: SeatInfo[]): void {
        const key = JSON.stringify(seats)
        if (key === this.key) return
        this.key = key
        // Alone at the screen with no one to add on the keyboard: just the add chip, quiet
        const chips = seats.length > 1 ? seats.map((seat, i) => this.chip(seat, i)) : []
        // The last chip says how the next player gets in: the keyboard's other half (a click, or P)
        // while it's free, a pad's Select (Xbox View, PlayStation Create) always
        const keyboardTaken = seats.some((seat) => seat.source.keys === 'right')
        const next = `P${seats.length + 1}`
        if (seats.length < MAX && !keyboardTaken) {
            chips.push(
                `<button class="seats-add" data-act="add" title="Split screen: P adds a driver on the arrows (P1 moves to WASD). A pad joins with its Select (View / Create) button.">+ ${next} <em class="seats-with">KEY P · PAD SELECT</em></button>`,
            )
        } else if (seats.length < MAX) {
            chips.push(`<div class="seats-add">+ ${next} <em class="seats-with">PAD SELECT</em></div>`)
        }
        this.el.innerHTML = chips.join('')
    }

    private chip(seat: SeatInfo, i: number): string {
        const guest = i > 0
        const arrows = (act: string, glyph: string) => `<button class="seats-step" data-act="${act}" data-seat="${i}" aria-label="${act === 'prev' ? 'Previous' : 'Next'} car">${glyph}</button>`
        return `<div class="seats-chip${seat.bench ? ' is-bench' : ''}" style="--seat:${playerColors[i]}">
            <b class="seats-tag">P${i + 1}</b>
            ${guest ? arrows('prev', '‹') : ''}<span class="seats-car">${skins[seat.car].name}</span>${guest ? arrows('next', '›') : ''}
            ${seat.credits === null ? '' : `<span class="seats-cr">${seat.credits.toLocaleString('en-US')} cr</span>`}
            <em class="seats-with">${seat.bench ? 'AT THE BENCH' : withLabel(seat)}</em>
            ${guest ? `<button class="seats-leave" data-act="leave" data-seat="${i}" aria-label="Leave">×</button>` : ''}
        </div>`
    }
}

/** What a seat drives with. */
function withLabel(seat: SeatInfo): string {
    if (typeof seat.source.pad === 'number') return `PAD ${seat.source.pad + 1}`
    if (seat.source.keys === 'left') return 'WASD'
    if (seat.source.keys === 'right') return 'ARROWS'
    return seat.device === 'keys' ? 'KEYS' : 'PAD · KEYS'
}
