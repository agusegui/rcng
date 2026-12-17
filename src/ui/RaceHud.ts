// Race HUD: lap timer, last/best, sector splits with deltas, start lights, banner
// messages and a minimap that turns with the camera so "up" is always where you look.

import { surfaces } from '../data/surfaces'
import type { LapRecord, LapRun, Race } from '../race/Race'
import type { Track } from '../world/map/Track'
import './race.css'

export function formatTime(seconds: number | null | undefined): string {
    if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '–:––.–––'
    const minutes = Math.floor(seconds / 60)
    const rest = seconds - minutes * 60
    return `${minutes}:${rest.toFixed(3).padStart(6, '0')}`
}

function formatDelta(delta: number): string {
    return `${delta < 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)}`
}

export class RaceHud {
    private readonly root: HTMLElement
    private readonly timer: HTMLElement
    private readonly lapLabel: HTMLElement
    private readonly lastLabel: HTMLElement
    private readonly bestLabel: HTMLElement
    private readonly sectorChips: HTMLElement[] = []
    private readonly lights: HTMLElement[] = []
    private readonly banner: HTMLElement
    private readonly hint: HTMLElement
    private readonly canvas: HTMLCanvasElement
    private readonly context: CanvasRenderingContext2D
    private bannerTimeout = 0
    private readonly center: { x: number; z: number }
    private readonly radius: number
    private lastMinimap = 0

    constructor(parent: HTMLElement, private readonly race: Race, private readonly run: LapRun, private readonly track: Track, mapName: string) {
        parent.insertAdjacentHTML(
            'beforeend',
            `<div class="race">
                <div class="race-top">
                    <div class="race-lights">${'<i></i>'.repeat(3)}</div>
                    <div class="race-timer">0:00.000</div>
                    <div class="race-meta"><span class="race-lap">GRID</span><span class="race-last">LAST –</span><span class="race-best">BEST –</span></div>
                    <div class="race-sectors"></div>
                    <div class="race-hint"></div>
                </div>
                <div class="race-banner"></div>
                <div class="race-side">
                    <span class="race-map">${mapName}</span>
                    <canvas class="race-minimap" width="440" height="440"></canvas>
                </div>
            </div>`,
        )
        this.root = parent.querySelector('.race')!
        this.timer = this.root.querySelector('.race-timer')!
        this.lapLabel = this.root.querySelector('.race-lap')!
        this.lastLabel = this.root.querySelector('.race-last')!
        this.bestLabel = this.root.querySelector('.race-best')!
        this.banner = this.root.querySelector('.race-banner')!
        this.hint = this.root.querySelector('.race-hint')!
        this.root.querySelectorAll<HTMLElement>('.race-lights i').forEach((light) => this.lights.push(light))
        const sectors = this.root.querySelector('.race-sectors')!
        track.sectorStarts.forEach((_, i) => {
            const chip = document.createElement('div')
            chip.className = 'race-sector'
            chip.innerHTML = `<span>S${i + 1}</span><b>–</b>`
            sectors.appendChild(chip)
            this.sectorChips.push(chip)
        })
        this.canvas = this.root.querySelector('.race-minimap')!
        this.context = this.canvas.getContext('2d')!

        // Minimap framing: a circle around the track so any rotation fits
        let sx = 0
        let sz = 0
        for (const sample of track.samples) {
            sx += sample.position.x
            sz += sample.position.z
        }
        this.center = { x: sx / track.samples.length, z: sz / track.samples.length }
        this.radius = Math.max(...track.samples.map((s) => Math.hypot(s.position.x - this.center.x, s.position.z - this.center.z))) + 12

        race.events.on('lights', (count, green) => this.setLights(count, green))
        race.events.on('message', (text, tone) => this.flash(text, tone))
        run.events.on('message', (text, tone) => this.flash(text, tone))
        run.events.on('sector', (index, time, best) => this.setSector(index, time, best))
        run.events.on('lap', (record) => this.onLap(record))
        run.events.on('profile', () => this.refreshLabels())
        race.events.on('state', (state) => {
            if (state === 'grid') {
                this.sectorChips.forEach((chip) => this.resetChip(chip))
                this.setHint('Throttle or <b>Enter</b> to start · <b>R</b> respawn')
            } else if (state === 'countdown') {
                this.setHint('')
            } else {
                this.setHint('<b>Enter</b> restart · <b>R</b> last gate · <b>G</b> garage · <b>C</b> camera')
            }
        })
        this.setHint('Throttle or <b>Enter</b> to start · <b>R</b> respawn')
        this.refreshLabels()
    }

    private setHint(html: string): void {
        this.hint.innerHTML = html
    }

    private resetChip(chip: HTMLElement): void {
        chip.className = 'race-sector'
        chip.querySelector('b')!.textContent = '–'
    }

    private setLights(count: number, green: boolean): void {
        this.lights.forEach((light, i) => {
            light.className = green ? 'is-green' : i < count ? 'is-red' : ''
        })
        this.root.classList.toggle('has-lights', count > 0 || green)
    }

    private flash(text: string, tone: 'go' | 'warn' | 'best' | 'info'): void {
        this.banner.textContent = text
        this.banner.className = `race-banner is-${tone} is-visible`
        clearTimeout(this.bannerTimeout)
        this.bannerTimeout = window.setTimeout(() => this.banner.classList.remove('is-visible'), tone === 'warn' ? 1400 : 1600)
    }

    private setSector(index: number, time: number, best: number | null): void {
        const chip = this.sectorChips[index]
        if (!chip) return
        const value = chip.querySelector('b')!
        if (best === null) {
            value.textContent = formatTime(time).replace(/^0:/, '')
            chip.className = 'race-sector is-set'
        } else {
            const delta = time - best
            value.textContent = formatDelta(delta)
            chip.className = `race-sector ${delta <= 0 ? 'is-faster' : 'is-slower'}`
        }
    }

    private onLap(_record: LapRecord): void {
        this.refreshLabels()
        // Keep the sector chips of the finished lap visible a moment, then clear
        window.setTimeout(() => {
            if (this.race.state === 'running') this.sectorChips.forEach((chip) => this.resetChip(chip))
        }, 2500)
    }

    private refreshLabels(): void {
        this.lastLabel.textContent = `LAST ${this.run.lastLap ? formatTime(this.run.lastLap.time) : '–'}`
        this.bestLabel.textContent = `BEST ${this.run.best ? formatTime(this.run.best.time) : '–'}`
    }

    /** `theta`: the follow camera's azimuth, so the map turns with the view. */
    update(elapsed: number, car: { x: number; z: number; yaw: number }, theta: number): void {
        const { race, run } = this
        this.timer.textContent = formatTime(race.state === 'running' ? run.lapTime : 0)
        this.lapLabel.textContent = race.state === 'running' ? `LAP ${run.lap}` : race.state === 'countdown' ? 'READY' : 'GRID'
        this.root.classList.toggle('is-wrong-way', run.wrongWay)
        if (elapsed - this.lastMinimap > 1 / 30) {
            this.lastMinimap = elapsed
            this.drawMinimap(car, theta)
        }
    }

    private drawMinimap(car: { x: number; z: number; yaw: number }, theta: number): void {
        const ctx = this.context
        const size = this.canvas.width
        const scale = (size / 2 - 18) / this.radius
        // Screen right r = (cosθ, −sinθ), screen up f = (−sinθ, −cosθ) in world (x, z)
        const cos = Math.cos(theta)
        const sin = Math.sin(theta)
        const project = (x: number, z: number): [number, number] => {
            const dx = x - this.center.x
            const dz = z - this.center.z
            return [size / 2 + (dx * cos - dz * sin) * scale, size / 2 + (dx * sin + dz * cos) * scale]
        }

        ctx.clearRect(0, 0, size, size)
        const samples = this.track.samples
        // Casing
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.strokeStyle = 'rgba(17,17,17,0.85)'
        ctx.lineWidth = 22
        ctx.beginPath()
        samples.forEach((sample, i) => {
            const [px, py] = project(sample.position.x, sample.position.z)
            if (i === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
        })
        ctx.closePath()
        ctx.stroke()
        // Surface-coloured runs
        ctx.lineWidth = 12
        for (let i = 0; i < samples.length; i++) {
            const a = samples[i]
            const b = samples[(i + 1) % samples.length]
            const [ax, ay] = project(a.position.x, a.position.z)
            const [bx, by] = project(b.position.x, b.position.z)
            ctx.strokeStyle = a.surface === 'asphalt' ? '#f4f1ea' : surfaces[a.surface].color
            ctx.beginPath()
            ctx.moveTo(ax, ay)
            ctx.lineTo(bx, by)
            ctx.stroke()
        }
        // Start line
        const start = samples[0]
        const half = start.width / 2 + 5
        const [s0x, s0y] = project(start.position.x - start.right.x * half, start.position.z - start.right.z * half)
        const [s1x, s1y] = project(start.position.x + start.right.x * half, start.position.z + start.right.z * half)
        ctx.strokeStyle = '#e0241b'
        ctx.lineWidth = 6
        ctx.beginPath()
        ctx.moveTo(s0x, s0y)
        ctx.lineTo(s1x, s1y)
        ctx.stroke()
        // Next gate
        if (this.race.state === 'running') {
            const gate = this.race.gates[this.run.nextGate]
            const sample = samples[this.track.indexAt(gate.distance)]
            const [gx, gy] = project(sample.position.x, sample.position.z)
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 4
            ctx.beginPath()
            ctx.arc(gx, gy, 13, 0, Math.PI * 2)
            ctx.stroke()
        }
        // Car: arrow along its heading. yaw 0 = +x, yaw π/2 = −z
        const [cx, cy] = project(car.x, car.z)
        const hx = Math.cos(car.yaw)
        const hz = -Math.sin(car.yaw)
        const [tx, ty] = project(car.x + hx, car.z + hz)
        const angle = Math.atan2(ty - cy, tx - cx)
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(angle)
        ctx.fillStyle = '#e0241b'
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(18, 0)
        ctx.lineTo(-11, 11)
        ctx.lineTo(-5, 0)
        ctx.lineTo(-11, -11)
        ctx.closePath()
        ctx.stroke()
        ctx.fill()
        ctx.restore()
    }
}
