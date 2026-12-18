// The race pod's modules: each one job, drawn into its place in a pod slot (Pod.ts) and updated
// once a frame from the driver's signals. Coordinates are from the module's top-left.
//
//   tach    D96   rpm, speed, boost charges (its ring)        left eye
//   switch  128×16  DRIVE [ 2H | 4L ]                         middle, row 1
//   lcd     128×48  position /of, the message line            middle, rows 2–3
//   hull    128×16  HULL [▮▮▮▮▮▮▮▯▯▯]                         middle, row 4
//   arms    48×88   an icon and a count window per arm        middle, own column
//   nav     D96   heading-up map, laps (its ring), pace notes  right eye
//
// The Wedge's pixel skin draws the eyes as 92 × 88 pixel screens in the same D96 places.

import type { Corner } from '../../race/PaceNotes'
import { Cells } from '../kit/Cells'
import { CountWindow } from '../kit/CountWindow'
import { armIcon, type ArmIcon } from '../kit/icons'
import { ModeSwitch } from '../kit/ModeSwitch'
import { PixelTach } from '../kit/Pixels'
import { well } from '../kit/shell'
import { podInk, type PodSkin } from '../kit/skins'
import { el, type Sheet } from '../kit/svg'
import { Live, shown, text } from '../kit/type'
import { Tach } from '../kit/Tach'
import { ordinal, type Message } from './messages'
import type { Module, Place, Size } from './modules'
import { NavEye, NavScreen, type NavPath, type NavView } from './Nav'
import type { DriverSignals } from './signals'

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

/** The lap the nav reads, its pace notes, and the race's length in laps. */
export interface PodRoute {
    path: NavPath | null
    corners: readonly Corner[]
    laps: number
}

/** What the pod gives its modules to draw: the car's skin, the seat, the engine. */
export interface PodFace {
    sheet: Sheet
    pod: PodSkin
    /** The seat's colour, and its mark on the tach (P1 in its ink). */
    color: string
    mark: { label: string; ink: string }
    redline: number
    /** Boost charge slots (the tach's ring). */
    charges: number
    route: PodRoute
}

/** A frame for the pod's modules. */
export interface PodFrame {
    signals: DriverSignals
    race: PodRace
    message: Message | null
    time: number
    dt: number
    /** An empty tank was pressed: the boost channel flashes red. */
    alarm: boolean
}

export interface PodModule extends Module<PodFace> {
    update(frame: PodFrame): void
}

const EYE: Size = { w: 96, h: 96 }

/** The tach: revs (the needle has a little mass), the speed drum, the boost charges on its ring. */
export class TachModule implements PodModule {
    readonly size = EYE
    private tach: Tach | null = null
    private pixels: PixelTach | null = null
    private rpm = 0
    private digitsAt = -1

    draw({ sheet, pod, mark, redline, charges }: PodFace, { parent, x, y }: Place): void {
        // Its scale runs past the redline to the next whole thousand
        const top = Math.ceil((redline + 600) / 1000) * 1000
        this.tach = null
        this.pixels = null
        if (pod.form === 'pixel') this.pixels = new PixelTach(parent, x + 4, y + 4, top, redline, pod, mark, charges)
        else this.tach = new Tach(sheet, parent, x + 48, y + 48, top, redline, pod, mark, charges)
        this.digitsAt = -1
    }

    update({ signals, time, dt, alarm }: PodFrame): void {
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
            this.tach.eye.ring.alarm(alarm)
        }
        if (this.pixels) {
            this.pixels.set(this.rpm)
            if (digits) this.pixels.setSpeed(String(speed))
            this.pixels.boost.set(signals.charges, alarm ? 0 : partial, !burning)
        }
    }
}

/** The drive mode: the advised range blinks red; a shift flickers the new one. */
export class SwitchModule implements PodModule {
    readonly size = { w: 128, h: 16 }
    private mode!: ModeSwitch

    draw({ pod }: PodFace, { parent, x, y }: Place): void {
        text(parent, x, y + 11.5, 10, 'DRIVE', { face: 'label', fill: pod.label, tracking: 0.6 })
        this.mode = new ModeSwitch(parent, x + 36, y, ['2H', '4L'], pod)
    }

    update({ signals, time }: PodFrame): void {
        const blink = Math.floor(time * 6) % 2 === 0
        this.mode.set(signals.mode === 'low' ? 1 : 0, signals.advice === null ? null : signals.advice === 'low' ? 1 : 0, signals.shifting, blink)
    }
}

/** The LCD: the running order over the message line (or the start lights, or a lit band). */
export class LcdModule implements PodModule {
    readonly size = { w: 128, h: 48 }
    private pod!: PodSkin
    private x = 0
    private position!: Live
    private of!: Live
    private line!: Live
    private inverse!: Live
    private band!: SVGRectElement
    private lights: SVGRectElement[] = []

    draw({ pod }: PodFace, { parent, x, y }: Place): void {
        this.pod = pod
        this.x = x
        well(parent, x, y, 128, 48, 6, pod)
        const ink = pod.accent
        this.position = new Live(text(parent, x + 8, y + 22, 16, '', { face: 'lcd', fill: ink }))
        this.of = new Live(text(parent, x + 42, y + 22, 9, '', { face: 'lcd', fill: ink, opacity: 0.5 }))
        this.band = el('rect', { x: x + 4, y: y + 31, width: 120, height: 12, rx: 3, fill: podInk.alert }, parent)
        this.line = new Live(text(parent, x + 8, y + 39, 9, '', { face: 'lcd', fill: ink }))
        this.inverse = new Live(text(parent, x + 64, y + 40, 9, '', { face: 'lcd', fill: podInk.alertInk, anchor: 'middle', tracking: 1 }))
        // The start lights: three 7 px squares centred on the message line
        this.lights = [48.5, 60.5, 72.5].map((dx) => el('rect', { x: x + dx, y: y + 33.5, width: 7, height: 7, rx: 1, fill: 'none', stroke: ink, 'stroke-opacity': 0.4 }, parent))
        el('path', { d: `M${x + 8} ${y + 27.5}H${x + 120}`, stroke: ink, 'stroke-opacity': 0.2, 'stroke-dasharray': '2 2' }, parent)
        shown(this.band, false)
        this.lights.forEach((square) => shown(square, false))
    }

    update({ race, message }: PodFrame): void {
        const pod = this.pod
        if (race.position !== null) {
            const place = ordinal(race.position)
            this.position.set(place)
            this.of.set(`/${race.of}`)
            this.of.x(this.x + 8 + place.length * 9.6 + 5.2)
        } else {
            this.position.set('FREE')
            this.of.set('')
        }

        const lights = message?.lights
        const inverted = !!message && lights === undefined && (message.tone === 'warn' || message.tone === 'go')
        shown(this.band, inverted)
        if (inverted) {
            const go = message!.tone === 'go'
            this.band.setAttribute('fill', go ? pod.accent : podInk.alert)
            this.inverse.color(go ? pod.well : podInk.alertInk)
        }
        this.inverse.set(inverted ? message!.text : '')
        this.line.set(!inverted && lights === undefined ? (message?.text ?? '') : '')
        this.lights.forEach((square, i) => {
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

/** The hull: ten cells; a shield blinks them white. */
export class HullModule implements PodModule {
    readonly size = { w: 128, h: 16 }
    private cells!: Cells

    draw({ pod }: PodFace, { parent, x, y }: Place): void {
        text(parent, x, y + 11.5, 10, 'HULL', { face: 'label', fill: pod.label, tracking: 0.6 })
        this.cells = new Cells(parent, x + 36, y, 10, pod)
    }

    update({ signals, time }: PodFrame): void {
        this.cells.set(signals.alive ? signals.hull : 0, signals.shielded && Math.floor(time * 4) % 2 === 0)
    }
}

const ARMS: ArmIcon[] = ['gun', 'rockets', 'bombs', 'spare']

/** The arms: an icon, then its count window, one row each (24 px apart). */
export class ArmsModule implements PodModule {
    readonly size = { w: 48, h: 88 }
    private windows: CountWindow[] = []

    draw({ pod }: PodFace, { parent, x, y }: Place): void {
        this.windows = ARMS.map((icon, i) => {
            const row = y + 24 * i
            armIcon(parent, icon, x, row + 2, pod.icon, pod.housing)
            return new CountWindow(parent, x + 20, row, pod)
        })
    }

    update({ signals }: PodFrame): void {
        signals.arms.forEach((arm, i) => this.windows[i]?.set(arm.count, arm.fill, arm.state, arm.locked))
    }
}

/** The nav: heading-up, with the heading eased so a twitch doesn't spin the map. */
export class NavModule implements PodModule {
    readonly size = EYE
    private nav: NavView | null = null
    private heading = { x: 0, z: 1 }

    draw({ sheet, pod, color, route }: PodFace, { parent, x, y }: Place): void {
        this.nav = pod.form === 'pixel' ? new NavScreen(sheet, parent, x, y + 4, pod, color, route.laps) : new NavEye(sheet, parent, x + 48, y + 48, pod, color)
        this.setPath(route)
    }

    setPath({ path, corners, laps }: PodRoute): void {
        this.nav?.setPath(path, corners, laps)
    }

    update({ signals, race, dt }: PodFrame): void {
        if (!this.nav) return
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
    }
}
