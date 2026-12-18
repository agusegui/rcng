// The race pod: one driver's whole dash in 420 x 112, in their car's skin, ringed by a bevel
// in their player colour. Two eyes either side of the screens: the tach (its ring counts
// boost charges) and the nav (its ring counts laps). One size for every layout, at 1:1.
// (Paper: "Kit — Pods with nav · all skins".)
//
//    0        104  116    152      244  256 276  304  316       420
//    ╭ tach ─────╮  DRIVE  [ 2H | 4L ]   ▮▮▮ [ 18 ]   ╭ nav ──────╮      y 12
//    │ boost arcs│  ┌ LCD ──────────┐    ▲   [  5 ]   │ THEN 4R   │      y 36
//    │ drum 084  │  │ 4TH /4        │    ▬   [  2 ]   │ 2R route  │      y 60
//    ╰ P1 ───────╯  │ +1.20 TO 3RD  │    ▯   [  1 ]   ╰ 120M ─────╯      y 84
//                   HULL [▮▮▮▮▮▮▮▯▯▯]
//
// The Wedge swaps both eyes for 92 x 88 pixel screens in a squared housing.
//
// The pod is a housing with three slots: the two eyes and the middle. What fills them is a
// layout of modules (podModules.ts); `raceLayout` is today's, in every mode.

import type { Corner } from '../../race/PaceNotes'
import type { VehicleId } from '../../data/vehicles'
import { podHousing } from '../kit/shell'
import { playerColors, playerInks, skins, type PodSkin } from '../kit/skins'
import { Sheet } from '../kit/svg'
import type { Message } from './messages'
import { arrange, type Layout, type Slot } from './modules'
import type { NavPath } from './Nav'
import { ArmsModule, HullModule, LcdModule, NavModule, SwitchModule, TachModule, type PodModule, type PodRace, type PodRoute } from './podModules'
import type { DriverSignals } from './signals'

export type { PodRace }

export const POD = { w: 420, h: 112 }

/** The pod's slots: an eye (D96) either side, and the middle's columns (rows 4 px apart). */
export const POD_SLOTS = {
    left: { x: 8, y: 8, w: 96, h: 96 },
    middle: { x: 116, y: 12, w: 188, h: 88, gap: { row: 4, column: 12 } },
    right: { x: 316, y: 8, w: 96, h: 96 },
} satisfies Record<string, Slot>

export type PodSlot = keyof typeof POD_SLOTS
export type PodModuleId = 'tach' | 'switch' | 'lcd' | 'hull' | 'arms' | 'nav'
export type PodLayout = Layout<PodSlot, PodModuleId>

/** The race pod, in every mode and seat count. */
export const raceLayout: PodLayout = {
    left: 'tach',
    middle: ['switch', 'lcd', 'hull', '|', 'arms'],
    right: 'nav',
}

export class Pod {
    readonly el: HTMLDivElement
    private readonly sheet = new Sheet(POD.w, POD.h, 'pod-face')
    private readonly modules = {
        tach: new TachModule(),
        switch: new SwitchModule(),
        lcd: new LcdModule(),
        hull: new HullModule(),
        arms: new ArmsModule(),
        nav: new NavModule(),
    } satisfies Record<PodModuleId, PodModule>
    /** The modules the layout drew, in drawing order. */
    private placed: PodModule[] = []
    private config = ''
    private pod!: PodSkin
    private route: PodRoute = { path: null, corners: [], laps: 3 }
    private alarmUntil = 0

    constructor(
        parent: HTMLElement,
        private readonly layout: PodLayout = raceLayout,
    ) {
        this.el = document.createElement('div')
        this.el.className = 'pod'
        this.el.appendChild(this.sheet.svg)
        parent.appendChild(this.el)
    }

    /** Draw the face for a car, its engine's redline and a seat (only when one changed). */
    configure(car: VehicleId, redline: number, seat: number, charges = 3): void {
        const key = `${car}|${redline}|${seat}|${charges}`
        if (key === this.config) return
        this.config = key
        this.pod = skins[car].pod
        this.draw(redline, seat, charges)
    }

    /** The lap the nav reads, its pace notes, and the race's length in laps. */
    setPath(path: NavPath | null, corners: readonly Corner[], laps: number): void {
        this.route = { path, corners, laps }
        if (this.placed.includes(this.modules.nav)) this.modules.nav.setPath(this.route)
    }

    /** An empty tank was pressed: the boost channel flashes red. */
    alarm(time: number): void {
        this.alarmUntil = time + 0.36
    }

    private draw(redline: number, seat: number, charges: number): void {
        const { sheet, pod } = this
        sheet.clear()
        const root = sheet.svg
        const color = playerColors[seat - 1] ?? playerColors[0]
        const mark = { label: `P${seat}`, ink: playerInks[seat - 1] ?? playerInks[0] }
        this.el.style.borderRadius = pod.form === 'pixel' ? '16px' : `${POD.h / 2}px`
        podHousing(root, POD.w, POD.h, pod, color)

        const face = { sheet, pod, color, mark, redline, charges, route: this.route }
        this.placed = []
        for (const slot of Object.keys(POD_SLOTS) as PodSlot[]) {
            const fill = this.layout[slot]
            if (!fill) continue
            for (const { id, x, y } of arrange(POD_SLOTS[slot], fill, (id) => this.modules[id].size)) {
                this.modules[id].draw(face, { parent: root, x, y })
                this.placed.push(this.modules[id])
            }
        }
    }

    update(signals: DriverSignals, race: PodRace, message: Message | null, time: number, dt: number): void {
        const frame = { signals, race, message, time, dt, alarm: time < this.alarmUntil }
        for (const module of this.placed) module.update(frame)
    }
}
