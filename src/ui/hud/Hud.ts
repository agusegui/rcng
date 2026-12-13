// The race HUD, assembled. This is the one place that knows the game: it reads each driver
// into DriverSignals, routes race and combat events to the right message line, and feeds the
// pieces, which only ever see data:
//
//   Hud ─┬─ DriverView (one per seat)   Pod (tach · screens · nav) · WorldLayer · MessageQueue
//        ├─ Console (the race's own)     TrackMap · clock · running order · feed
//        └─ KeyStrip, stats
//
// Seats are a list, so split screen is more DriverViews over the same pieces; today the game
// drives one seat. Layout comes from hudLayout(): one size of everything, at 1:1.

import type * as THREE from 'three/webgpu'
import type { Combat } from '../../combat/Combat'
import type { Combatant } from '../../combat/Combatant'
import { turboCharges } from '../../data/parts'
import { paceNotes } from '../../race/PaceNotes'
import type { Race } from '../../race/Race'
import type { Standings } from '../../race/Standings'
import type { Track } from '../../world/map/Track'
import { aiColor, playerColors, skins } from '../kit/skins'
import { Console, type ConsoleRow } from './Console'
import { hudLayout, type HudLayout } from './layout'
import { formatDelta, formatGap, formatTime, MessageQueue, ordinal, type Message } from './messages'
import { KeyStrip } from './KeyStrip'
import { Pod, type PodRace } from './Pod'
import { createSignals, readDriver, type Device, type DriverSignals } from './signals'
import type { MapCar } from './TrackMap'
import { WorldLayer, type WorldTarget } from './WorldLayer'
import '../kit/tokens.css'
import './hud.css'

export interface HudOptions {
    combat: Combat
    /** The lap (null on the proving grid). */
    race: Race | null
    track: Track | null
    trackName: string | null
    standings: Standings | null
    /** Renderer name for the stats line (shown with ?fps or ?debug). */
    backend: string
    showStats: boolean
}

/** One seat at the screen. */
export interface Seat {
    combatant: Combatant
    camera: THREE.PerspectiveCamera
    device: () => Device
}

interface DriverView {
    seat: Seat
    index: number
    signals: DriverSignals
    pod: Pod
    world: WorldLayer
    messages: MessageQueue
    markerTime: number
    markerOn: Combatant | null
    markerHeavy: boolean
    hurt: number
}

export class Hud {
    private readonly root: HTMLDivElement
    private readonly drivers: DriverView[] = []
    private readonly console: Console | null
    private readonly keys: KeyStrip
    private readonly stats: HTMLDivElement | null
    private readonly targets = new Map<number, WorldTarget>()
    private layout!: HudLayout
    private time = 0
    private lights = { count: 0, green: false }
    private feedUntil = 0
    private orderAt = -1
    private driveSince = 0
    private frames = 0
    private statsAt = 0

    constructor(
        parent: HTMLElement,
        seats: Seat[],
        private readonly options: HudOptions,
    ) {
        this.root = document.createElement('div')
        this.root.className = 'hud'
        parent.appendChild(this.root)

        seats.forEach((seat, index) => {
            const world = new WorldLayer(this.root)
            this.drivers.push({
                seat,
                index,
                signals: createSignals(seat.combatant.car, index + 1),
                pod: new Pod(this.root),
                world,
                messages: new MessageQueue(),
                markerTime: 0,
                markerOn: null,
                markerHeavy: false,
                hurt: 0,
            })
        })
        // The lap's pace notes, read once: every seat's nav calls from the same list
        const notes = options.track ? paceNotes(options.track) : []
        for (const d of this.drivers) d.pod.setPath(options.track, notes, options.race?.laps ?? 3)
        this.console = options.track ? new Console(this.root, options.track) : null
        this.keys = new KeyStrip(this.root)
        this.stats = options.showStats ? this.root.appendChild(Object.assign(document.createElement('div'), { className: 'hud-stats' })) : null

        this.listen()
        this.place()
        window.addEventListener('resize', () => this.place())
    }

    setVisible(visible: boolean): void {
        this.root.classList.toggle('is-hidden', !visible)
        if (visible) this.driveSince = this.time
    }

    /** A kill callout on the message line: every seat's (`by` null: first blood), or that car's seat's. */
    callout(text: string, by: Combatant | null): void {
        for (const d of this.drivers) if (!by || d.seat.combatant === by) d.messages.push(text, 'go', 2.6, this.time)
    }

    /** A plain line on every seat's message line, e.g. a pad coming and going. */
    notice(text: string, seconds = 2.4): void {
        for (const d of this.drivers) d.messages.push(text, 'info', seconds, this.time)
    }

    /** A turbo press with the tank empty: the lamps flash red. */
    flashCharge(kind: 'lit' | 'empty' | 'refill', seat = 0): void {
        if (kind === 'empty') this.drivers[seat]?.pod.alarm(this.time)
    }

    // ------------------------------------------------------------------ events

    private listen(): void {
        const { race, combat } = this.options
        const all = (text: string, tone: Message['tone'], seconds: number) => this.drivers.forEach((d) => d.messages.push(text, tone, seconds, this.time))
        if (race) {
            race.events.on('lights', (count, green) => (this.lights = { count, green }))
            race.events.on('message', (text, tone) => {
                // Wrong way is a standing condition, and a best lap is told with its time
                if (text === 'WRONG WAY' || text === 'BEST LAP') return
                const short = text === 'MISSED CHECKPOINT' ? 'MISSED CP' : text
                all(short, tone === 'go' ? 'go' : tone === 'warn' ? 'warn' : 'info', tone === 'go' ? 1.4 : 1.8)
            })
            race.events.on('sector', (index, time, best) => {
                if (best === null) return all(`S${index + 1} ${formatTime(time).replace(/^0:/, '')}`, 'info', 2.4)
                const delta = time - best
                all(`S${index + 1} ${formatDelta(delta)}`, delta <= 0 ? 'best' : 'info', 2.4)
            })
            race.events.on('lap', (record, isBest) => all(`${isBest ? 'BEST LAP' : 'LAP'} ${formatTime(record.time)}`, isBest ? 'best' : 'info', 3.2))
            race.events.on('state', () => this.drivers.forEach((d) => d.messages.clear()))
        }
        combat.events.on('hit', (target, by, amount) => {
            for (const d of this.drivers) {
                if (by === d.seat.combatant && target !== by) {
                    d.markerTime = 0.14
                    d.markerOn = target
                    d.markerHeavy = amount >= 8
                }
                if (target === d.seat.combatant) d.hurt = Math.min(1, d.hurt + 0.25 + amount / 40)
            }
        })
        combat.events.on('wreck', (victim, by) => {
            const line = by && by !== victim ? `${this.nameOf(by)} WRECKED ${this.nameOf(victim)}` : `${this.nameOf(victim)} WRECKED ${victim.isPlayer && this.drivers.length === 1 ? 'YOURSELF' : 'ITSELF'}`
            this.console?.setFeed(line)
            this.feedUntil = this.time + 5
        })
    }

    /** "YOU" alone at the screen, "P2" in split screen, or the rival's name. */
    private nameOf(c: Combatant): string {
        const seat = this.drivers.findIndex((d) => d.seat.combatant === c)
        if (seat < 0) return c.name
        return this.drivers.length === 1 ? 'YOU' : `P${seat + 1}`
    }

    // ------------------------------------------------------------------ layout

    private place(): void {
        this.layout = hudLayout(this.drivers.length, window.innerWidth, window.innerHeight)
        const { views, pods, shared } = this.layout
        const blockers = [...pods, ...(shared && this.console ? [shared.rect] : [])]
        this.drivers.forEach((d, i) => {
            const pod = pods[i]
            Object.assign(d.pod.el.style, { left: `${pod.x}px`, top: `${pod.y}px` })
            d.world.setView(views[i], blockers)
        })
        if (this.console && shared) Object.assign(this.console.el.style, { left: `${shared.rect.x}px`, top: `${shared.rect.y}px` })
    }

    // ------------------------------------------------------------------ frame

    /** `timeScale`: the world's speed (speed is shown as perceived). `theta`: the camera's azimuth, for the map. */
    update(dt: number, elapsed: number, timeScale: number, theta: number): void {
        this.time = elapsed
        const { race, combat, standings } = this.options

        for (const d of this.drivers) this.updateDriver(d, dt, timeScale)

        // Running order, a few times a second
        if (standings && elapsed - this.orderAt > 0.2) {
            this.orderAt = elapsed
            standings.rank()
        }

        if (this.console && race) {
            const running = race.state === 'running'
            this.console.setClock('LAP', formatTime(running ? race.lapTime : 0, 1))
            if (standings) {
                const rows: ConsoleRow[] = []
                for (const entry of standings.order) {
                    const c = combat.combatants.find((other) => other.id === entry.id)
                    if (!c) continue
                    const seat = this.drivers.findIndex((d) => d.seat.combatant === c)
                    rows.push(seat < 0 ? { name: c.name, color: aiColor, human: false } : { name: `P${seat + 1} ${skins[c.car].name}`, color: playerColors[seat], human: true })
                }
                this.console.setOrder(rows)
            }
            if (elapsed > this.feedUntil) this.console.setFeed('')
            const cars: MapCar[] = combat.combatants
                .filter((c) => c.vehicle && c.visual?.root.visible !== false)
                .map((c) => {
                    const seat = this.drivers.findIndex((d) => d.seat.combatant === c)
                    return { id: c.id, x: c.position.x, z: c.position.z, seat: seat < 0 ? null : seat + 1, color: seat < 0 ? aiColor : playerColors[seat] }
                })
            this.console.updateMap(theta, cars, running ? race.gates[race.nextGate].distance : null)
        }

        // The controls: on the grid, or the first seconds on the proving grid
        const device = this.drivers[0]?.seat.device() ?? 'keys'
        this.keys.setDevice(device)
        this.keys.setVisible(race ? race.state === 'grid' : elapsed - this.driveSince < 8)

        if (this.stats) {
            this.frames++
            if (elapsed - this.statsAt >= 0.5) {
                this.stats.textContent = `${this.options.backend} · ${Math.round(this.frames / (elapsed - this.statsAt))} fps`
                this.frames = 0
                this.statsAt = elapsed
            }
        }
    }

    private updateDriver(d: DriverView, dt: number, timeScale: number): void {
        const { race, combat, standings, trackName } = this.options
        const me = d.seat.combatant
        if (!me.vehicle || !me.loadout) return
        const signals = readDriver(d.signals, {
            vehicle: me.vehicle,
            combatant: me,
            timeScale,
            device: d.seat.device(),
            peaceful: combat.peaceful,
            chargeSlots: turboCharges.perLap,
        })
        d.pod.configure(signals.car, signals.redline, d.index + 1, signals.chargeSlots)

        let podRace: PodRace = { position: null, of: 1, laps: 3, lapsDone: 0, lapShare: 0, distance: null }
        if (race) {
            const length = this.options.track?.length ?? 1
            const progress = standings?.progressOf(me.id) ?? null
            const lapsDone = Math.max(0, race.lap - 1)
            podRace = {
                position: standings?.positionOf(me.id) ?? null,
                of: Math.max(1, standings?.order.length ?? 1),
                laps: race.laps,
                lapsDone,
                // The share of this lap, from the car's own progress (the grid sits behind the line)
                lapShare: race.state === 'running' && progress !== null ? Math.max(0, Math.min(1, progress / length - lapsDone)) : 0,
                distance: standings?.distanceOf(me.id) ?? race.distance,
            }
        }
        d.pod.update(signals, podRace, this.messageFor(d, signals, trackName), this.time, dt)

        // The world over this seat's view
        const targets: WorldTarget[] = []
        for (const c of combat.combatants) {
            if (c === me || !c.vehicle) continue
            let target = this.targets.get(c.id)
            if (!target) {
                const seat = this.drivers.findIndex((other) => other.seat.combatant === c)
                target = { id: c.id, name: c.name, seat: seat < 0 ? null : seat + 1, position: c.position, hull: 1, hit: false, wrecked: false, visible: true }
                this.targets.set(c.id, target)
            }
            target.position = c.position
            target.hull = c.hull / Math.max(c.maxHull, 1)
            target.hit = c.hurt > 0.6
            target.wrecked = !c.alive
            target.visible = c.visual?.root.visible !== false
            targets.push(target)
        }
        const lockOn = me.loadout.rockets.homing > 0 && me.alive ? me.pods.lock : null
        const lock = lockOn ? { target: this.targets.get(lockOn.id)!, locked: me.pods.lockTime > 0.3 } : null
        d.markerTime = Math.max(0, d.markerTime - dt)
        const marker = d.markerTime > 0 && d.markerOn ? { target: this.targets.get(d.markerOn.id)!, heavy: d.markerHeavy } : null
        d.hurt = Math.max(0, d.hurt - dt * 1.6)
        d.world.update(d.seat.camera, me.position, targets, lock?.target ? lock : null, marker?.target ? marker : null, Math.min(1, d.hurt + (me.alive ? 0 : 0.35)))
    }

    /** Standing conditions first, then whatever event is showing, then the idle line. */
    private messageFor(d: DriverView, signals: DriverSignals, trackName: string | null): Message | null {
        const race = this.options.race
        if (!signals.alive) return { text: `WRECKED - BACK ${Math.max(1, Math.ceil(signals.wreckedFor))}`, tone: 'warn' }
        if (race?.state === 'countdown') return { text: '', tone: 'info', lights: this.lights.green ? 3 : this.lights.count }
        if (race?.wrongWay) return { text: 'WRONG WAY', tone: 'warn' }
        const event = d.messages.active(this.time)
        if (event) return event
        if (!race) return { text: 'PROVING GRID', tone: 'info' }
        if (race.state === 'grid') return { text: 'THROTTLE TO START', tone: 'info' }
        // Racing: how far behind the car ahead, or, leading, how far ahead of the one behind
        const standings = this.options.standings
        const id = d.seat.combatant.id
        if (race.state === 'running' && standings) {
            const ahead = standings.gapAhead(id)
            if (ahead) return { text: `+${formatGap(ahead.seconds)} TO ${ordinal(ahead.place)}`, tone: 'info' }
            const behind = standings.gapBehind(id)
            if (behind !== null) return { text: `LEADING +${Math.min(99.9, behind).toFixed(1)}`, tone: 'info' }
        }
        return { text: race.best ? `BEST LAP ${formatTime(race.best.time, 1)}` : (trackName ?? '').toUpperCase(), tone: 'info' }
    }
}
