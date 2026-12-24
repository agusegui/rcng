// The Controls screen: what every button does, on a drawing of the thing in your hands. The rows
// carry the same caps as the drawing, the left hand's on the left and the right hand's on the
// right, and it's live: press a button (any player's pad, or a key) and it lights up with its row,
// in that player's colour. Rows, caps and buttons all come from data/controls.ts, which is also
// what the inputs read. Shown in the paddock (the dock's CONTROLS) and from the pause menu.

import { padStyle, type Device } from '../core/Inputs'
import { standardPads } from '../core/Pads'
import { keyRows, padMenuRow, padRows, splitRows, type ControlRow, type PadStyle } from '../data/controls'
import { capHtml } from './kit/caps'
import { playerColors } from './kit/skins'
import './kit/tokens.css'
import './controls.css'

export type ControlsPage = PadStyle | 'keys' | 'split'

const pages: { id: ControlsPage; label: string }[] = [
    { id: 'playstation', label: 'PlayStation' },
    { id: 'xbox', label: 'Xbox' },
    { id: 'keys', label: 'Keyboard' },
    { id: 'split', label: 'Two on keys' },
]

/** Past this a stick lights up. */
const STICK = 0.35

export interface ControlsOptions {
    /** The player holding a pad (0 is P1), or −1: nobody yet. */
    playerOf: (padIndex: number) => number
}

export class ControlsPanel {
    readonly root: HTMLDivElement
    private page: ControlsPage = 'keys'
    private readonly keys = new Set<string>()
    private frame = 0
    /** What's lit now, by part: skip the frames where nothing moved. */
    private lit = ''

    constructor(
        parent: HTMLElement,
        private readonly options: ControlsOptions,
    ) {
        this.root = document.createElement('div')
        this.root.className = 'ctl is-hidden'
        parent.appendChild(this.root)
        this.root.addEventListener('pointerdown', (event) => event.preventDefault())
        this.root.addEventListener('click', (event) => {
            const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-page]')
            if (tab) this.show(tab.dataset.page as ControlsPage)
        })
        // A row under the pointer shows where it is on the drawing
        this.root.addEventListener('pointerover', (event) => this.point((event.target as HTMLElement).closest<HTMLElement>('.ctl-row')))
        this.root.addEventListener('pointerleave', () => this.point(null))
        window.addEventListener('keydown', (event) => this.keys.add(event.code))
        window.addEventListener('keyup', (event) => this.keys.delete(event.code))
        window.addEventListener('blur', () => this.keys.clear())
    }

    get isOpen(): boolean {
        return !this.root.classList.contains('is-hidden')
    }

    /** Open on what the player is holding. */
    open(device: Device, split = false): void {
        this.root.classList.remove('is-hidden')
        this.show(device !== 'keys' ? device : split ? 'split' : 'keys')
        cancelAnimationFrame(this.frame)
        const watch = () => {
            this.light()
            this.frame = requestAnimationFrame(watch)
        }
        watch()
    }

    close(): void {
        cancelAnimationFrame(this.frame)
        this.root.classList.add('is-hidden')
    }

    /** ← →: the neighbouring page. */
    step(by: number): void {
        const at = pages.findIndex((page) => page.id === this.page)
        this.show(pages[(at + by + pages.length) % pages.length].id)
    }

    private show(page: ControlsPage): void {
        this.page = page
        this.lit = ''
        const pad = page === 'playstation' || page === 'xbox' ? page : null
        const rows = pad ? padRows(pad) : page === 'split' ? splitRows : keyRows
        const device: Device = pad ?? 'keys'
        const column = (side: 'left' | 'right') =>
            `<div class="ctl-column is-${side}">
                ${page === 'split' ? `<b class="ctl-player" style="background:${playerColors[side === 'left' ? 0 : 1]}">P${side === 'left' ? 1 : 2}</b>` : ''}
                ${rows[side].map((row) => rowHtml(row, device)).join('')}
            </div>`
        this.root.innerHTML = `
            <nav class="ctl-tabs">${pages.map(({ id, label }) => `<button class="ctl-tab${id === page ? ' is-active' : ''}" type="button" tabindex="-1" data-page="${id}">${label}</button>`).join('')}</nav>
            <div class="ctl-well is-${pad ? 'pad' : 'keys'}">
                ${pad ? column('left') + padSvg(pad) + column('right') : keyboardSvg(page === 'split') + `<div class="ctl-columns">${column('left')}${column('right')}</div>`}
            </div>
            <footer class="ctl-foot">
                ${
                    pad
                        ? `<span class="ctl-foot-name">Paddock</span>${padMenuRow(pad)
                              .map(([caps, label]) => `<span class="ctl-pair">${caps.map((cap) => capHtml(cap, pad)).join('')}<em>${label}</em></span>`)
                              .join('')}`
                        : `<span class="ctl-foot-name">Paddock</span>${[
                              [['←', '→'], 'Pick'],
                              [['↑', '↓'], 'Parts'],
                              [['B'], 'Buy / sell'],
                              [['P'], 'Add a player'],
                              [['↵'], 'Race'],
                          ]
                              .map(([caps, label]) => `<span class="ctl-pair">${(caps as string[]).map((cap) => capHtml(cap, 'keys')).join('')}<em>${label as string}</em></span>`)
                              .join('')}`
                }
            </footer>`
    }

    private point(row: HTMLElement | null): void {
        const parts = new Set(row?.dataset.parts?.split(' '))
        for (const part of this.root.querySelectorAll<SVGElement>('[data-part]')) part.classList.toggle('is-pointed', parts.has(part.dataset.part!))
    }

    /** Light what's pressed right now, on the drawing and its row, in the player's colour. */
    private light(): void {
        const pressed = new Map<string, string>()
        if (this.page === 'keys' || this.page === 'split') {
            for (const code of this.keys) pressed.set(sameKey(code), 'var(--sk-lamp)')
        } else {
            for (const pad of standardPads()) {
                if (padStyle(pad) !== this.page) continue
                const color = playerColors[this.options.playerOf(pad.index)] ?? 'var(--sk-lamp)'
                pad.buttons.forEach((button, index) => button.value > 0.1 && pressed.set(String(index), color))
                if (Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) > STICK) pressed.set('left-stick', color)
                if (Math.hypot(pad.axes[2] ?? 0, pad.axes[3] ?? 0) > STICK) pressed.set('right-stick', color)
            }
        }
        const key = [...pressed].join()
        if (key === this.lit) return
        this.lit = key
        for (const element of this.root.querySelectorAll<HTMLElement | SVGElement>('[data-part], .ctl-row')) {
            const parts = (element.dataset.part ?? element.dataset.parts ?? '').split(' ')
            const color = parts.map((part) => pressed.get(part)).find(Boolean)
            element.classList.toggle('is-lit', !!color)
            if (color) element.style.setProperty('--lit', color)
        }
    }
}

/** The keyboard's twin keys light the one that's drawn. */
const sameKey = (code: string) => ({ NumpadEnter: 'Enter', ControlLeft: 'KeyB' })[code] ?? code

const rowHtml = (row: ControlRow, device: Device) =>
    `<div class="ctl-row" data-parts="${row.parts.join(' ')}"><span class="ctl-caps">${row.caps.map((cap) => capHtml(cap, device)).join('')}</span><span class="ctl-label">${row.label}</span></div>`

// ------------------------------------------------------------------ the drawings

/** Pad drawings, 264 × 196: the shoulders seen from above, over the face seen from the front. */
function padSvg(style: PadStyle): string {
    const sony = style === 'playstation'
    const shoulder = (index: number, x: number, y: number, h: number, name: string) =>
        `<g class="ctl-part" data-part="${index}"><rect x="${x}" y="${y}" width="52" height="${h}" rx="${h / 2.6}"/><text x="${x + 26}" y="${y + h / 2 + 3.5}">${name}</text></g>`
    const stickAt = (part: string, click: number, x: number, y: number) =>
        `<g class="ctl-part is-stick" data-part="${part}"><circle cx="${x}" cy="${y}" r="19"/></g><g class="ctl-part is-stick-cap" data-part="${click}"><circle cx="${x}" cy="${y}" r="12.5"/></g>`
    const [fx, fy] = [204, 82] // the face buttons' centre
    const face = (index: number, dx: number, dy: number) => {
        const [x, y] = [fx + dx * 17, fy + dy * 17]
        const ink = sony
            ? [
                  `<path d="M${x - 3.5} ${y - 3.5}l7 7m0 -7l-7 7"/>`,
                  `<circle class="ctl-ink" cx="${x}" cy="${y}" r="4.2"/>`,
                  `<rect class="ctl-ink" x="${x - 3.6}" y="${y - 3.6}" width="7.2" height="7.2"/>`,
                  `<path d="M${x} ${y - 4.4}l4.6 7.8h-9.2Z"/>`,
              ][index]
            : `<text x="${x}" y="${y + 3.5}">${'ABXY'[index]}</text>`
        return `<g class="ctl-part" data-part="${index}"><circle cx="${x}" cy="${y}" r="9.5"/>${ink}</g>`
    }
    // The Sony pads: d-pad up, both sticks low. The Xbox pad swaps the d-pad and the left stick.
    const [dx, dy] = sony ? [60, 82] : [97, 122]
    const [lx, ly] = sony ? [97, 122] : [60, 82]
    const arm = (index: number, path: string) => `<path class="ctl-part" data-part="${index}" d="M${dx} ${dy}${path}"/>`
    return `<svg class="ctl-drawing" viewBox="0 0 264 196" role="img" aria-label="${sony ? 'PlayStation' : 'Xbox'} controller">
        ${shoulder(6, 34, 2, 18, sony ? 'L2' : 'LT')}${shoulder(7, 178, 2, 18, sony ? 'R2' : 'RT')}
        ${shoulder(4, 34, 23, 13, sony ? 'L1' : 'LB')}${shoulder(5, 178, 23, 13, sony ? 'R1' : 'RB')}
        <path class="ctl-shell" d="M62 40C48 40 37 45 32 58C21 86 9 130 9 158C9 177 17 190 30 190C44 190 54 176 64 160C69 152 75 149 84 149H180C189 149 195 152 200 160C210 176 220 190 234 190C247 190 255 177 255 158C255 130 243 86 232 58C227 45 216 40 202 40Z"/>
        ${sony ? '<rect class="ctl-pad" x="93" y="48" width="78" height="42" rx="7"/>' : '<circle class="ctl-pad" cx="132" cy="60" r="9"/>'}
        <rect class="ctl-part" data-part="8" x="${sony ? 80 : 106}" y="${sony ? 50 : 78}" width="${sony ? 6 : 12}" height="${sony ? 13 : 8}" rx="3"/>
        <rect class="ctl-part" data-part="9" x="${sony ? 178 : 146}" y="${sony ? 50 : 78}" width="${sony ? 6 : 12}" height="${sony ? 13 : 8}" rx="3"/>
        ${arm(12, 'l-7 -7v-13q0 -2 2 -2h10q2 0 2 2v13Z')}${arm(13, 'l-7 7v13q0 2 2 2h10q2 0 2 -2v-13Z')}
        ${arm(14, 'l-7 -7h-13q-2 0 -2 2v10q0 2 2 2h13Z')}${arm(15, 'l7 -7h13q2 0 2 2v10q0 2 -2 2h-13Z')}
        ${face(3, 0, -1)}${face(1, 1, 0)}${face(0, 0, 1)}${face(2, -1, 0)}
        ${stickAt('left-stick', 10, lx, ly)}${stickAt('right-stick', 11, 167, 122)}
    </svg>`
}

/** The keys that matter, on the board they're on: [label, code, width in keys]. */
const board: [string, string, number?][][] = [
    [['ESC', 'Escape'], ['1', 'Digit1'], ['2', 'Digit2'], ['3', 'Digit3'], ['4', 'Digit4'], ['5', ''], ['6', ''], ['7', ''], ['8', ''], ['9', ''], ['0', ''], ['-', ''], ['=', ''], ['', '', 2]],
    [['', '', 1.5], ['Q', 'KeyQ'], ['W', 'KeyW'], ['E', 'KeyE'], ['R', 'KeyR'], ['T', 'KeyT'], ['Y', 'KeyY'], ['U', 'KeyU'], ['I', 'KeyI'], ['O', 'KeyO'], ['P', 'KeyP'], ['[', ''], [']', ''], ['', '', 1.5]],
    [['', '', 1.75], ['A', 'KeyA'], ['S', 'KeyS'], ['D', 'KeyD'], ['F', 'KeyF'], ['G', 'KeyG'], ['H', 'KeyH'], ['J', 'KeyJ'], ['K', 'KeyK'], ['L', 'KeyL'], [';', ''], ["'", ''], ['↵', 'Enter', 2.25]],
    [['⇧', 'ShiftLeft', 2.25], ['Z', ''], ['X', 'KeyX'], ['C', 'KeyC'], ['V', 'KeyV'], ['B', 'KeyB'], ['N', 'KeyN'], ['M', 'KeyM'], [',', 'Comma'], ['.', 'Period'], ['/', 'Slash'], ['⇧', 'ShiftRight', 1.75], ['↑', 'ArrowUp']],
    [['', '', 4], ['SPACE', 'Space', 6], ['', '', 2], ['←', 'ArrowLeft'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']],
]

/** The keyboard, 15 keys by 5: the keys the rows name stand out (split: each player's in their colour). */
function keyboardSvg(split: boolean): string {
    const U = 22
    const rows = split ? splitRows : keyRows
    const codes = (side: 'left' | 'right') => new Set(rows[side].flatMap((row) => row.parts.map(String)))
    const [left, right] = [codes('left'), codes('right')]
    const keys = board
        .map((row, r) => {
            let x = 0
            return row
                .map(([label, code, width = 1]) => {
                    const at = x
                    x += width
                    const used = left.has(code) || right.has(code)
                    const own = split && used ? ` style="--key:${playerColors[left.has(code) ? 0 : 1]}"` : ''
                    return `<g class="ctl-part is-key${used ? ' is-used' : ''}${split && used ? ' is-own' : ''}"${code ? ` data-part="${code}"` : ''}${own}><rect x="${at * U + 1}" y="${r * U + 1}" width="${width * U - 2}" height="${U - 2}" rx="4"/><text x="${(at + width / 2) * U}" y="${r * U + U / 2 + 3.5}">${label}</text></g>`
                })
                .join('')
        })
        .join('')
    return `<svg class="ctl-drawing is-board" viewBox="0 0 ${15 * U} ${5 * U}" role="img" aria-label="Keyboard">${keys}</svg>`
}
