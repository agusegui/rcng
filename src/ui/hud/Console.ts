// The race console: the hardware that belongs to the race, not to a car, so it wears the
// shared graphite skin. 336 x 128: the map (D112, hugged by a radius-64 end) and a screen
// with the clock, the running order and the feed. In 1P it sits in the top-right corner;
// in 2P it sits across the seam.
//
//   8 ┌──────┐ ┌ glass 132..324 ─────────────┐
//     │ map  │ │ LAP              1:12.8     │  header, baseline 35
//     │ D112 │ │ 1 ▮ SIDEWINDER              │  rows from 44, 12 px apart
//     │      │ │ 2 ▮ P1 BUGGY                │
//     └──────┘ │ - - - - - - - - - - - - - - │  rule at 96
//              │ COLD FRONT WRECKED LAMPLIGHT│  feed, 30 characters
//              └─────────────────────────────┘

import { bezelWindow, housing, lcdRule } from '../kit/shell'
import { sharedSkin } from '../kit/skins'
import { el, Sheet } from '../kit/svg'
import { Live, text, textIn } from '../kit/type'
import type { Track } from '../../world/map/Track'
import { TrackMap, type MapCar } from './TrackMap'

export const CONSOLE = { w: 336, h: 128 }
export const FEED_CHARS = 30
const ROWS = 4
const GLASS = { x0: 132, x1: 324 }

export interface ConsoleRow {
    name: string
    color: string
    /** A person (full brightness) or an AI (dimmed). */
    human: boolean
}

export class Console {
    readonly el: HTMLDivElement
    readonly map: TrackMap
    private readonly label: Live
    private readonly clock: Live
    private readonly feed: Live
    private readonly rows: { rank: Live; bar: SVGRectElement; name: Live; key: string }[] = []

    constructor(parent: HTMLElement, track: Track) {
        const skin = sharedSkin
        const sheet = new Sheet(CONSOLE.w, CONSOLE.h, 'console-face')
        this.el = document.createElement('div')
        this.el.className = 'console'
        this.el.appendChild(sheet.svg)
        parent.appendChild(this.el)

        const root = sheet.svg
        housing(sheet, root, CONSOLE.w, CONSOLE.h, skin, [64, 16, 16, 64])
        this.map = new TrackMap(sheet, root, 64, 64, 56, track, skin)

        const glass = bezelWindow(sheet, root, 128, 8, 200, 112, skin, { glass: ['#000000', skin.lcd] })
        const ink = skin.lcdInk
        this.label = new Live(text(glass, GLASS.x0 + 4, 35, 10, 'LAP', { face: 'lcd', fill: ink, opacity: 0.55 }))
        this.clock = new Live(text(glass, GLASS.x1 - 4, 35, 20, '0:00.0', { face: 'lcd', fill: ink, anchor: 'end' }))
        for (let i = 0; i < ROWS; i++) {
            const top = 44 + 12 * i
            this.rows.push({
                rank: new Live(textIn(glass, GLASS.x0 + 4, top, 12, 10, '', { face: 'lcd', fill: ink, opacity: 0.55 })),
                bar: el('rect', { x: GLASS.x0 + 16, y: top + 2, width: 4, height: 8, fill: 'none' }, glass),
                name: new Live(textIn(glass, GLASS.x0 + 28, top, 12, 10, '', { face: 'lcd', fill: ink })),
                key: '',
            })
        }
        lcdRule(glass, GLASS.x0 + 4, GLASS.x1 - 4, 96, ink)
        this.feed = new Live(textIn(glass, GLASS.x0 + 4, 100, 12, 10, '', { face: 'lcd', fill: ink }))
    }

    setVisible(visible: boolean): void {
        this.el.hidden = !visible
    }

    /** `label`: what the clock is ("LAP", or "RACE" once races have a length). */
    setClock(label: string, clock: string): void {
        this.label.set(label)
        this.clock.set(clock)
    }

    setOrder(rows: ConsoleRow[]): void {
        this.rows.forEach((row, i) => {
            const entry = rows[i]
            const key = entry ? `${entry.name}|${entry.color}|${entry.human}` : ''
            if (key === row.key) return
            row.key = key
            row.rank.set(entry ? String(i + 1) : '')
            row.bar.setAttribute('fill', entry ? entry.color : 'none')
            row.name.set(entry ? entry.name.toUpperCase().slice(0, 26) : '')
            row.name.color(sharedSkin.lcdInk, entry?.human ? 1 : 0.6)
        })
    }

    setFeed(line: string): void {
        this.feed.set(line.toUpperCase().slice(0, FEED_CHARS))
    }

    updateMap(theta: number, cars: MapCar[], gate: number | null): void {
        this.map.update(theta, cars, gate)
    }
}
