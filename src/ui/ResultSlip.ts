// The result slip: what the race paid, printed under the podium. Built from the Paper board
// "Result — Red Mesa · prizes · round 1" (page "Cup — Podium · Prizes · Vaults"), the timing
// sheet's house print: the scene above (the podium, live), a checker rule, then the sheet:
//
//   hero      the place, big; below it one more number (the best lap, or the cup's trophies)
//   ladder    the classification: place, racer, time or gap, what they were paid for, the total
//   receipt   your vault: each prize, then the credits it was and is (they count up); with more
//             than one player at the screen, every player's vault instead, one line each
//
// Two keys over the scene: G (○) the paddock, ↵ (✕) on (the cup's next lap, or the next cup). The cup's
// final after the Moon is the same slip with the cup's table in the ladder.

import type { Device } from '../core/Inputs'
import { capHtml } from './kit/caps'
import './result.css'

const BOARD = { width: 960, height: 540 }
const COUNT_MS = 1400
const COUNT_DELAY_MS = 700

export interface SlipRow {
    place: number
    name: string
    /** A seat's stamp (1–4), for the players. */
    seat: number | null
    /** The time, a gap, or the places by round. */
    time: string
    /** What was paid for, in words ('Wreck ×2', 'Fast lap'). */
    prizes: string[]
    /** Credits paid; null prints a dash. */
    total: number | null
    /** Still out when the result closed: printed at 60%. */
    projected?: boolean
}

export interface SlipReceipt {
    title: string
    lines: [string, number][]
    was: number
    now: number
    foot: string
}

/** A player's vault, when more than one is at the screen. */
export interface SlipVault {
    seat: number
    name: string
    /** What this race (and the cup) paid them. */
    paid: number
    was: number
    now: number
    /** Where they stand in the cup ('Cup pts 10 · leads'). */
    foot: string
}

export interface SlipData {
    kicker: string
    hero: string
    /** Whose place the hero is, with more than one player (their stamp beside it). */
    heroSeat?: number | null
    rows: SlipRow[]
    axis: string
    /** Your vault's side; null when nothing's paid (Free Range), with `note` in its place. */
    receipt: SlipReceipt | null
    /** Every player's vault, in place of `receipt`, when more than one is at the screen. */
    vaults?: SlipVault[]
    note?: string
    corner: { label: string; value: string }
    /** The ↵ key's label: where it goes. */
    next: string
    /** The two keys' caps, as whoever drives P1's car has them (G and ↵, ○ and ✕). */
    keys: { device: Device; garage: string; next: string }
    /** The player's car's pod skin (its lamp lights the ↵ key). */
    skin?: Record<string, string>
}

export interface SlipOptions {
    onNext: () => void
    onGarage: () => void
}

const number = (value: number) => Math.round(value).toLocaleString('en-US')
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export class ResultSlip {
    private readonly root: HTMLElement
    private counting = 0

    constructor(
        parent: HTMLElement,
        options: SlipOptions,
    ) {
        const root = document.createElement('div')
        root.className = 'rs is-hidden'
        parent.appendChild(root)
        this.root = root
        root.addEventListener('click', (event) => {
            const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')
            if (key?.dataset.key === 'next') options.onNext()
            if (key?.dataset.key === 'garage') options.onGarage()
        })
        this.fit()
        window.addEventListener('resize', () => this.fit())
    }

    get visible(): boolean {
        return !this.root.classList.contains('is-hidden')
    }

    show(data: SlipData): void {
        this.root.innerHTML = this.html(data)
        for (const [name, value] of Object.entries(data.skin ?? {})) this.root.style.setProperty(name, value)
        this.root.classList.remove('is-hidden')
        void this.root.offsetWidth
        this.root.classList.add('is-in')
        this.countUp()
    }

    hide(): void {
        cancelAnimationFrame(this.counting)
        this.root.classList.add('is-hidden')
        this.root.classList.remove('is-in')
    }

    /** The board at the window's scale, as the paddock's: 1×, 1.25× … up to 2×. */
    private fit(): void {
        const fit = Math.min(window.innerWidth / BOARD.width, window.innerHeight / BOARD.height)
        const scale = Math.max(1, Math.min(2, Math.floor(fit * 4) / 4))
        this.root.style.zoom = String(scale)
        this.root.style.width = `${window.innerWidth / scale}px`
        this.root.style.height = `${window.innerHeight / scale}px`
    }

    /** The vaults' credits, from what they were to what they are, all together. */
    private countUp(): void {
        cancelAnimationFrame(this.counting)
        const outs = [...this.root.querySelectorAll<HTMLElement>('[data-was][data-now]')].map((el) => ({ el, was: Number(el.dataset.was), now: Number(el.dataset.now) }))
        if (!outs.length) return
        const start = performance.now() + COUNT_DELAY_MS
        const step = (now: number) => {
            const t = Math.max(0, Math.min(1, (now - start) / COUNT_MS))
            const eased = 1 - (1 - t) ** 3
            for (const out of outs) out.el.textContent = number(out.was + (out.now - out.was) * eased)
            if (t < 1) this.counting = requestAnimationFrame(step)
        }
        this.counting = requestAnimationFrame(step)
    }

    private html(data: SlipData): string {
        const rows = data.rows
            .map(
                (row, i) => `<div class="rs-row${row.projected ? ' is-projected' : ''}" style="animation-delay:${200 + i * 110}ms">
                    <b class="rs-place">${row.place}</b>
                    <span class="rs-name">${row.seat ? `<i class="rs-stamp is-p${row.seat}">P${row.seat}</i>` : ''}<span>${escape(row.name)}</span></span>
                    <b class="rs-time${i === 0 ? ' is-ink' : ''}">${escape(row.time)}</b>
                    <span class="rs-prizes">${row.prizes.map((p) => `<span>${escape(p)}</span>`).join('')}</span>
                    <b class="rs-total">${row.total === null ? '–' : `+${number(row.total)}`}</b>
                </div>`,
            )
            .join('')
        const receipt = data.receipt
        const vaults = data.vaults ?? []
        const right = vaults.length
            ? `<div class="rs-receipt is-vaults">
                <div class="rs-receipt-head"><span>Vaults</span><span>cr</span></div>
                ${vaults
                    .map(
                        (vault) => `<div class="rs-pv">
                            <i class="rs-stamp is-p${vault.seat}">P${vault.seat}</i>
                            <div class="rs-pv-mid"><span class="rs-pv-name">${escape(vault.name)}</span><span class="rs-pv-foot">+${number(vault.paid)} · ${escape(vault.foot)}</span></div>
                            <b class="rs-pv-now" data-was="${vault.was}" data-now="${vault.now}">${number(vault.was)}</b>
                        </div>`,
                    )
                    .join('')}
            </div>`
            : receipt
            ? `<div class="rs-receipt">
                <div class="rs-receipt-head"><span>${escape(receipt.title)}</span><span>cr</span></div>
                ${receipt.lines.map(([label, amount]) => `<div class="rs-line"><span>${escape(label)}</span><b>${number(amount)}</b></div>`).join('')}
                <div class="rs-vault">
                    <div class="rs-vault-was"><span>Was ${number(receipt.was)}</span><span class="is-ink">${escape(receipt.foot)}</span></div>
                    <b class="rs-vault-now" data-was="${receipt.was}" data-now="${receipt.now}">${number(receipt.was)}</b>
                </div>
            </div>`
            : `<div class="rs-receipt is-note"><span>${escape(data.note ?? '')}</span></div>`
        return `<div class="rs-scene">
                <div class="rs-keys">
                    <button type="button" class="rs-key is-garage" data-key="garage">${capHtml(data.keys.garage, data.keys.device)}<span>Garage</span></button>
                    <button type="button" class="rs-key is-next" data-key="next"><span>${escape(data.next)}</span>${capHtml(data.keys.next, data.keys.device)}</button>
                </div>
            </div>
            <div class="rs-checker"></div>
            <div class="rs-sheet">
                <div class="rs-hero">
                    <div class="rs-hero-top"><span class="rs-kicker">${escape(data.kicker)}</span><div class="rs-hero-line"><b class="rs-big">${escape(data.hero)}</b>${data.heroSeat ? `<i class="rs-stamp is-big is-p${data.heroSeat}">P${data.heroSeat}</i>` : ''}</div></div>
                    <div class="rs-corner"><span>${escape(data.corner.label)}</span><b>${escape(data.corner.value)}</b></div>
                </div>
                <div class="rs-ladder">${rows}<div class="rs-axis">${escape(data.axis)}</div></div>
                ${right}
            </div>`
    }
}
