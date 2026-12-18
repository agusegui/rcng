// The race console's modules: the map in its round slot, and the screen's three lines of
// business, stacked down the glass (Console.ts). Coordinates are from the module's top-left. Each
// is fed by the HUD at its own rate: the clock and the map every frame, the order a few times a
// second, the feed when something happens (a wreck, the radio).
//
//   map    D112    the lap, every car, the next gate   map slot
//   clock  200×36  LAP              1:12.8             screen, top
//   order  200×48  four rows: rank, colour, name       screen
//   feed   200×28  - - - - - - - - - - - - - - - -     screen, foot
//                  COLD FRONT WRECKED LAMPLIGHT (30 characters)

import { lcdRule } from '../kit/shell'
import { sharedSkin, type Skin } from '../kit/skins'
import { el, type Sheet } from '../kit/svg'
import { Live, text, textIn } from '../kit/type'
import type { Track } from '../../world/map/Track'
import type { Module, Place } from './modules'
import { TrackMap, type MapCar } from './TrackMap'

export const FEED_CHARS = 30
/** Rows in the running order. */
const ROWS = 4

/** What the console gives its modules to draw: the shared skin, and the lap. */
export interface ConsoleFace {
    sheet: Sheet
    skin: Skin
    track: Track
}

export interface ConsoleRow {
    name: string
    color: string
    /** A person (full brightness) or an AI (dimmed). */
    human: boolean
}

/** The lap from above, every car on it, and the next gate. */
export class MapModule implements Module<ConsoleFace> {
    readonly size = { w: 112, h: 112 }
    private map: TrackMap | null = null

    draw({ sheet, skin, track }: ConsoleFace, { parent, x, y }: Place): void {
        this.map = new TrackMap(sheet, parent, x + 56, y + 56, 56, track, skin)
    }

    update(theta: number, cars: MapCar[], gate: number | null): void {
        this.map?.update(theta, cars, gate)
    }
}

/** The clock, and what it counts ("LAP", or "RACE" once races have a length). */
export class ClockModule implements Module<ConsoleFace> {
    readonly size = { w: 200, h: 36 }
    private label: Live | null = null
    private clock: Live | null = null

    draw({ skin }: ConsoleFace, { parent, x, y }: Place): void {
        const ink = skin.lcdInk
        this.label = new Live(text(parent, x + 8, y + 27, 10, 'LAP', { face: 'lcd', fill: ink, opacity: 0.55 }))
        this.clock = new Live(text(parent, x + 192, y + 27, 20, '0:00.0', { face: 'lcd', fill: ink, anchor: 'end' }))
    }

    set(label: string, clock: string): void {
        this.label?.set(label)
        this.clock?.set(clock)
    }
}

/** The running order: a row each, 12 px apart. */
export class OrderModule implements Module<ConsoleFace> {
    readonly size = { w: 200, h: 48 }
    private rows: { rank: Live; bar: SVGRectElement; name: Live; key: string }[] = []

    draw({ skin }: ConsoleFace, { parent, x, y }: Place): void {
        const ink = skin.lcdInk
        this.rows = []
        for (let i = 0; i < ROWS; i++) {
            const top = y + 12 * i
            this.rows.push({
                rank: new Live(textIn(parent, x + 8, top, 12, 10, '', { face: 'lcd', fill: ink, opacity: 0.55 })),
                bar: el('rect', { x: x + 20, y: top + 2, width: 4, height: 8, fill: 'none' }, parent),
                name: new Live(textIn(parent, x + 32, top, 12, 10, '', { face: 'lcd', fill: ink })),
                key: '',
            })
        }
    }

    set(rows: ConsoleRow[]): void {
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
}

/** The feed: a rule, then one line of race-wide news (a wreck, the radio's song). */
export class FeedModule implements Module<ConsoleFace> {
    readonly size = { w: 200, h: 28 }
    private feed: Live | null = null

    draw({ skin }: ConsoleFace, { parent, x, y }: Place): void {
        const ink = skin.lcdInk
        lcdRule(parent, x + 8, x + 192, y + 4, ink)
        this.feed = new Live(textIn(parent, x + 8, y + 8, 12, 10, '', { face: 'lcd', fill: ink }))
    }

    set(line: string): void {
        this.feed?.set(line.toUpperCase().slice(0, FEED_CHARS))
    }
}
