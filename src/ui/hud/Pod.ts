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

import type { Corner } from '../../race/PaceNotes'
import type { VehicleId } from '../../data/vehicles'
import { Cells } from '../kit/Cells'
import { CountWindow } from '../kit/CountWindow'
import { armIcon, type ArmIcon } from '../kit/icons'
import { ModeSwitch } from '../kit/ModeSwitch'
import { PixelTach } from '../kit/Pixels'
import { podHousing, well } from '../kit/shell'
import { playerColors, playerInks, podInk, skins, type PodSkin } from '../kit/skins'
import { el, Sheet } from '../kit/svg'
import { Live, shown, text } from '../kit/type'
import { Tach } from '../kit/Tach'
import { ordinal, type Message } from './messages'
import { NavEye, NavScreen, type NavPath, type NavView } from './Nav'
import type { DriverSignals } from './signals'

export const POD = { w: 420, h: 112 }
/** The four rows down the middle: the switch, the arms, the hull. */
const ROWS = [12, 36, 60, 84]
const ICONS: ArmIcon[] = ['gun', 'rockets', 'bombs', 'spare']

/** The race as the pod shows it. */
export interface PodRace {
    /** Running order, or null where there's no race (the proving grid). */
    position: number | null
    of: number
    /** Laps in the race, laps done, and how far into the current one (0..1). */
    laps: number
    lapsDone: number
    lapShare: number
    /** Metres from the start line; null off the lap. */
    distance: number | null
}

export class Pod {
    readonly el: HTMLDivElement
    private readonly sheet = new Sheet(POD.w, POD.h, 'pod-face')
    private config = ''
    private pod!: PodSkin
    private top = 7000
    private tach: Tach | null = null
    private pixels: PixelTach | null = null
    private nav!: NavView
    private mode!: ModeSwitch
    private hull!: Cells
    private arms: CountWindow[] = []
    private lcd!: {
        position: Live
        of: Live
        line: Live
        inverse: Live
        band: SVGRectElement
        lights: SVGRectElement[]
    }
    private route: { path: NavPath | null; corners: readonly Corner[]; laps: number } = { path: null, corners: [], laps: 3 }
    private rpm = 0
    private heading = { x: 0, z: 1 }
    private digitsAt = -1
    private alarmUntil = 0

    constructor(parent: HTMLElement) {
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
        this.nav?.setPath(path, corners, laps)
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

        // Left eye: the tach (its scale runs past the redline to the next whole thousand)
        this.top = Math.ceil((redline + 600) / 1000) * 1000
        this.tach = null
        this.pixels = null
        if (pod.form === 'pixel') this.pixels = new PixelTach(root, 12, 12, this.top, redline, pod, mark, charges)
        else this.tach = new Tach(sheet, root, 56, 56, this.top, redline, pod, mark, charges)

        // Drive mode
        text(root, 116, 23.5, 10, 'DRIVE', { face: 'label', fill: pod.label, tracking: 0.6 })
        this.mode = new ModeSwitch(root, 152, ROWS[0], ['2H', '4L'], pod)

        // The LCD: running order over the message line
        well(root, 116, 32, 128, 48, 6, pod)
        const ink = pod.accent
        this.lcd = {
            position: new Live(text(root, 124, 54, 16, '', { face: 'lcd', fill: ink })),
            of: new Live(text(root, 158, 54, 9, '', { face: 'lcd', fill: ink, opacity: 0.5 })),
            band: el('rect', { x: 120, y: 63, width: 120, height: 12, rx: 3, fill: podInk.alert }, root),
            line: new Live(text(root, 124, 71, 9, '', { face: 'lcd', fill: ink })),
            inverse: new Live(text(root, 180, 72, 9, '', { face: 'lcd', fill: podInk.alertInk, anchor: 'middle', tracking: 1 })),
            // The start lights: three 7 px squares centred on the message line
            lights: [164.5, 176.5, 188.5].map((x) => el('rect', { x, y: 65.5, width: 7, height: 7, rx: 1, fill: 'none', stroke: ink, 'stroke-opacity': 0.4 }, root)),
        }
        el('path', { d: 'M124 59.5H236', stroke: ink, 'stroke-opacity': 0.2, 'stroke-dasharray': '2 2' }, root)
        shown(this.lcd.band, false)
        this.lcd.lights.forEach((square) => shown(square, false))

        // Hull
        text(root, 116, 95.5, 10, 'HULL', { face: 'label', fill: pod.label, tracking: 0.6 })
        this.hull = new Cells(root, 152, ROWS[3], 10, pod)

        // Arms: an icon, then the count window
        this.arms = ROWS.map((y, i) => {
            armIcon(root, ICONS[i], 256, y + 2, pod.icon, pod.housing)
            return new CountWindow(root, 276, y, pod)
        })

        // Right eye: the nav
        this.nav = pod.form === 'pixel' ? new NavScreen(sheet, root, 316, 12, pod, color, this.route.laps) : new NavEye(sheet, root, 364, 56, pod, color)
        this.nav.setPath(this.route.path, this.route.corners, this.route.laps)
        this.digitsAt = -1
    }

    update(signals: DriverSignals, race: PodRace, message: Message | null, time: number, dt: number): void {
        const pod = this.pod
        // The needle has a little mass: it follows the revs, it doesn't teleport
        this.rpm += (signals.rpm - this.rpm) * (1 - Math.exp(-dt * 22))
        const digits = time - this.digitsAt >= 0.1 || this.digitsAt < 0
        if (digits) this.digitsAt = time
        const speed = Math.min(999, Math.round(signals.speed))

        // Boost: charges ready, then the one burning (draining) or coming back (dim)
        const burning = signals.burn > 0
        const partial = burning ? signals.burn : signals.regen
        if (this.tach) {
            this.tach.set(this.rpm)
            if (digits) this.tach.setDrum(String(speed).padStart(3, '0'))
            this.tach.eye.ring.set(signals.charges, partial, !burning)
            this.tach.eye.ring.alarm(time < this.alarmUntil)
        }
        if (this.pixels) {
            this.pixels.set(this.rpm)
            if (digits) this.pixels.setSpeed(String(speed))
            this.pixels.boost.set(signals.charges, time < this.alarmUntil ? 0 : partial, !burning)
        }

        // Drive mode: the advised range blinks red; a shift flickers the new one
        const blink = Math.floor(time * 6) % 2 === 0
        this.mode.set(signals.mode === 'low' ? 1 : 0, signals.advice === null ? null : signals.advice === 'low' ? 1 : 0, signals.shifting, blink)

        // Hull: a shield blinks the cells white
        this.hull.set(signals.alive ? signals.hull : 0, signals.shielded && Math.floor(time * 4) % 2 === 0)
        signals.arms.forEach((arm, i) => this.arms[i]?.set(arm.count, arm.fill, arm.state, arm.locked))

        // Nav: heading-up, with the heading eased so a twitch doesn't spin the map
        const ease = 1 - Math.exp(-dt * 10)
        this.heading.x += (signals.fx - this.heading.x) * ease
        this.heading.z += (signals.fz - this.heading.z) * ease
        const norm = Math.hypot(this.heading.x, this.heading.z) || 1
        this.nav.update({
            pose: { x: signals.x, z: signals.z, fx: this.heading.x / norm, fz: this.heading.z / norm },
            distance: race.distance,
            lapsDone: Math.min(race.lapsDone, race.laps),
            lapShare: race.lapsDone >= race.laps ? 0 : race.lapShare,
        })

        // LCD
        const lcd = this.lcd
        if (race.position !== null) {
            const place = ordinal(race.position)
            lcd.position.set(place)
            lcd.of.set(`/${race.of}`)
            lcd.of.x(124 + place.length * 9.6 + 5.2)
        } else {
            lcd.position.set('FREE')
            lcd.of.set('')
        }

        const lights = message?.lights
        const inverted = !!message && lights === undefined && (message.tone === 'warn' || message.tone === 'go')
        shown(lcd.band, inverted)
        if (inverted) {
            const go = message!.tone === 'go'
            lcd.band.setAttribute('fill', go ? pod.accent : podInk.alert)
            lcd.inverse.color(go ? pod.well : podInk.alertInk)
        }
        lcd.inverse.set(inverted ? message!.text : '')
        lcd.line.set(!inverted && lights === undefined ? (message?.text ?? '') : '')
        lcd.lights.forEach((square, i) => {
            shown(square, lights !== undefined)
            if (lights === undefined) return
            const fill = i < lights ? podInk.red : 'none'
            if (square.getAttribute('fill') !== fill) {
                square.setAttribute('fill', fill)
                square.setAttribute('stroke-opacity', i < lights ? '0' : '0.4')
            }
        })
    }
}
