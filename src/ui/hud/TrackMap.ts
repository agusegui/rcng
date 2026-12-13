// The map in a round bezel: the lap drawn once from the track's own samples, turned with the
// camera so "up" is where you look. Players are numbered 12 px pins in their colour, AI cars
// 6 px grey dots; the start line is a red tick; the next gate a ring.

import type { Skin } from '../kit/skins'
import { aiColor, bezels, onColor } from '../kit/skins'
import { el, n, type Sheet } from '../kit/svg'
import { textIn } from '../kit/type'
import type { Track } from '../../world/map/Track'

export interface MapCar {
    id: number
    x: number
    z: number
    /** A player's seat (1..4) draws a numbered pin in its colour; null is an AI dot. */
    seat: number | null
    color: string
}

interface Pin {
    root: SVGGElement
    x: number
    y: number
}

export class TrackMap {
    private readonly turned: SVGGElement
    private readonly pins = new Map<number, Pin>()
    private readonly pinLayer: SVGGElement
    private readonly gate: SVGCircleElement
    private readonly centre: { x: number; z: number }
    private readonly scale: number
    private theta = Number.NaN
    private cos = 1
    private sin = 0

    constructor(
        private readonly sheet: Sheet,
        parent: Element,
        private readonly cx: number,
        private readonly cy: number,
        r: number,
        private readonly track: Track,
        skin: Skin,
    ) {
        const face = r - 8
        el('circle', { cx, cy, r, fill: sheet.linear(bezels.rubber) }, parent)
        el('circle', { cx, cy, r: face + 1, fill: '#000000' }, parent)
        el('circle', { cx, cy, r: face, fill: sheet.radial([[0, '#1C1A16'], [1, skin.lcd]], 0.5, 0.4, 0.6) }, parent)

        // Fit a circle round the lap's bounds, so any turn of the map stays inside the face
        const xs = track.samples.map((s) => s.position.x)
        const zs = track.samples.map((s) => s.position.z)
        this.centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }
        const radius = Math.max(...track.samples.map((s) => Math.hypot(s.position.x - this.centre.x, s.position.z - this.centre.z)))
        this.scale = (face - 8) / radius

        this.turned = sheet.group(parent)
        const step = Math.max(1, Math.round(track.samples.length / 160))
        const points: string[] = []
        for (let i = 0; i < track.samples.length; i += step) {
            const p = track.samples[i].position
            points.push(`${n(cx + (p.x - this.centre.x) * this.scale)} ${n(cy + (p.z - this.centre.z) * this.scale)}`)
        }
        const d = `M${points.join(' L')}Z`
        const ink = skin.lcdInk
        el('path', { d, fill: 'none', stroke: ink, 'stroke-opacity': 0.16, 'stroke-width': 8, 'stroke-linejoin': 'round' }, this.turned)
        el('path', { d, fill: 'none', stroke: ink, 'stroke-opacity': 0.9, 'stroke-width': 2, 'stroke-linejoin': 'round' }, this.turned)
        // The start line: 12 px across the road
        const start = track.samples[0]
        const [ax, ay] = this.local(start.position.x - start.right.x * 6 / this.scale, start.position.z - start.right.z * 6 / this.scale)
        const [bx, by] = this.local(start.position.x + start.right.x * 6 / this.scale, start.position.z + start.right.z * 6 / this.scale)
        el('path', { d: `M${n(ax)} ${n(ay)} L${n(bx)} ${n(by)}`, stroke: skin.red, 'stroke-width': 2 }, this.turned)
        this.gate = el('circle', { cx, cy, r: 5, fill: 'none', stroke: ink, 'stroke-width': 1.5, 'stroke-opacity': 0.8, display: 'none' }, this.turned)

        this.pinLayer = sheet.group(parent)
        const g = face - 2
        el('path', {
            d: `M${n(cx - g * 0.92)} ${n(cy - g * 0.1)} A${g} ${g} 0 0 1 ${n(cx + g * 0.92)} ${n(cy - g * 0.1)} Q${cx} ${n(cy - g * 0.45)} ${n(cx - g * 0.92)} ${n(cy - g * 0.1)}Z`,
            fill: sheet.linear([[0, '#FFFFFF', 0.12], [1, '#FFFFFF', 0]]),
        }, parent)
    }

    /** World (x, z) → the map's unturned coordinates. */
    private local(x: number, z: number): [number, number] {
        return [this.cx + (x - this.centre.x) * this.scale, this.cy + (z - this.centre.z) * this.scale]
    }

    /** World (x, z) → on the face, turned. */
    private project(x: number, z: number): [number, number] {
        const dx = (x - this.centre.x) * this.scale
        const dz = (z - this.centre.z) * this.scale
        return [this.cx + dx * this.cos - dz * this.sin, this.cy + dx * this.sin + dz * this.cos]
    }

    /** `theta`: the camera's azimuth. `gate`: the next checkpoint's track distance, or null. */
    update(theta: number, cars: MapCar[], gate: number | null): void {
        if (Math.abs(theta - this.theta) > 1e-4) {
            this.theta = theta
            this.cos = Math.cos(theta)
            this.sin = Math.sin(theta)
            this.turned.setAttribute('transform', `rotate(${n((theta * 180) / Math.PI)} ${this.cx} ${this.cy})`)
        }
        if (gate === null) this.gate.setAttribute('display', 'none')
        else {
            const sample = this.track.samples[this.track.indexAt(gate)]
            const [x, y] = this.local(sample.position.x, sample.position.z)
            this.gate.setAttribute('display', 'inline')
            this.gate.setAttribute('cx', n(x))
            this.gate.setAttribute('cy', n(y))
        }

        const seen = new Set<number>()
        for (const car of cars) {
            seen.add(car.id)
            let pin = this.pins.get(car.id)
            if (!pin) {
                pin = { root: this.makePin(car), x: Number.NaN, y: Number.NaN }
                this.pins.set(car.id, pin)
            }
            const [x, y] = this.project(car.x, car.z)
            const px = Math.round(x * 2) / 2
            const py = Math.round(y * 2) / 2
            if (px !== pin.x || py !== pin.y) {
                pin.x = px
                pin.y = py
                pin.root.setAttribute('transform', `translate(${px} ${py})`)
            }
        }
        for (const [id, pin] of this.pins) {
            if (seen.has(id)) continue
            pin.root.remove()
            this.pins.delete(id)
        }
    }

    private makePin(car: MapCar): SVGGElement {
        const root = this.sheet.group(this.pinLayer)
        if (car.seat === null) {
            this.pinLayer.prepend(root) // AI dots under the players' pins
            el('circle', { cx: 0, cy: 0, r: 4, fill: '#000000' }, root)
            el('circle', { cx: 0, cy: 0, r: 3, fill: aiColor }, root)
        } else {
            el('circle', { cx: 0, cy: 0, r: 7, fill: '#000000' }, root)
            el('circle', { cx: 0, cy: 0, r: 6, fill: car.color }, root)
            textIn(root, 0, -6, 12, 9, String(car.seat), { face: 'plate', fill: onColor(car.color), anchor: 'middle' })
        }
        return root
    }
}
