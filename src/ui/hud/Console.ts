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
//
// The console is a housing with two slots: the map's round end and the screen (its glass). What
// fills them is a layout of modules (consoleModules.ts); `raceUnitLayout` is today's.

import { bezelWindow, housing } from '../kit/shell'
import { sharedSkin } from '../kit/skins'
import { Sheet } from '../kit/svg'
import type { Track } from '../../world/map/Track'
import { ClockModule, FeedModule, MapModule, OrderModule, type ConsoleFace, type ConsoleRow } from './consoleModules'
import { arrange, type Layout, type Module, type Slot } from './modules'
import type { MapCar } from './TrackMap'

export { FEED_CHARS, type ConsoleRow } from './consoleModules'

export const CONSOLE = { w: 336, h: 128 }

/** The console's slots: the map (D112, hugged by the radius-64 end) and the screen's glass. */
export const CONSOLE_SLOTS = {
    map: { x: 8, y: 8, w: 112, h: 112 },
    screen: { x: 128, y: 8, w: 200, h: 112 },
} satisfies Record<string, Slot>

export type ConsoleSlot = keyof typeof CONSOLE_SLOTS
export type ConsoleModuleId = 'map' | 'clock' | 'order' | 'feed'
export type ConsoleLayout = Layout<ConsoleSlot, ConsoleModuleId>

/** The race unit, in every mode and seat count. */
export const raceUnitLayout: ConsoleLayout = {
    map: 'map',
    screen: ['clock', 'order', 'feed'],
}

export class Console {
    readonly el: HTMLDivElement
    private readonly modules = {
        map: new MapModule(),
        clock: new ClockModule(),
        order: new OrderModule(),
        feed: new FeedModule(),
    } satisfies Record<ConsoleModuleId, Module<ConsoleFace>>

    constructor(parent: HTMLElement, track: Track, layout: ConsoleLayout = raceUnitLayout) {
        const skin = sharedSkin
        const sheet = new Sheet(CONSOLE.w, CONSOLE.h, 'console-face')
        this.el = document.createElement('div')
        this.el.className = 'console'
        this.el.appendChild(sheet.svg)
        parent.appendChild(this.el)

        const root = sheet.svg
        housing(sheet, root, CONSOLE.w, CONSOLE.h, skin, [64, 16, 16, 64])
        const face = { sheet, skin, track }
        for (const slot of Object.keys(CONSOLE_SLOTS) as ConsoleSlot[]) {
            const fill = layout[slot]
            if (!fill) continue
            const box = CONSOLE_SLOTS[slot]
            // The screen's modules draw on its glass
            const into = slot === 'screen' ? bezelWindow(sheet, root, box.x, box.y, box.w, box.h, skin, { glass: ['#000000', skin.lcd] }) : root
            for (const { id, x, y } of arrange(box, fill, (id) => this.modules[id].size)) this.modules[id].draw(face, { parent: into, x, y })
        }
    }

    setVisible(visible: boolean): void {
        this.el.hidden = !visible
    }

    /** `label`: what the clock is ("LAP", or "RACE" once races have a length). */
    setClock(label: string, clock: string): void {
        this.modules.clock.set(label, clock)
    }

    setOrder(rows: ConsoleRow[]): void {
        this.modules.order.set(rows)
    }

    setFeed(line: string): void {
        this.modules.feed.set(line)
    }

    updateMap(theta: number, cars: MapCar[], gate: number | null): void {
        this.modules.map.update(theta, cars, gate)
    }
}
