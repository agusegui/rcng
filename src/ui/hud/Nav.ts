// The nav: the pod's second eye, reading the road ahead. Heading-up and short-range: the
// car is the arrow low in the middle, the next 140 m of route is lit, the 140 m after that
// dimmed, the rest of the lap a ghost. The next corner's pace note ("2R") is an inverted tag
// on its apex, the one after is a faint "THEN 4R", and the distance to the apex sits under
// the car. The eye's ring counts laps.
//
// Two renderers over the same reading: NavEye (a round screen in perspective, every car but
// one) and NavScreen (the Wedge's pixel screen, flat, rasterised to its dot grid).

import { upcoming, type Corner, type CurvedPath, type Upcoming } from '../../race/PaceNotes'
import { Eye } from '../kit/Eye'
import { PixelBar } from '../kit/Pixels'
import { well } from '../kit/shell'
import { podInk, type PodSkin } from '../kit/skins'
import { el, n, type Sheet } from '../kit/svg'
import { Live, shown, text } from '../kit/type'

interface Flat {
    x: number
    z: number
}

export interface NavSample {
    position: Flat
    /** Unit vector to the driver's right. */
    right: Flat
    width: number
    curvature: number
    distance: number
}

/** What the nav needs from a track (Track fits). */
export interface NavPath extends CurvedPath {
    readonly samples: readonly NavSample[]
}

/** Where the car is and which way it points (a horizontal unit vector). */
export interface NavPose {
    x: number
    z: number
    fx: number
    fz: number
}

export interface NavState {
    pose: NavPose
    /** Metres from the start line; null off the lap (the proving grid). */
    distance: number | null
    /** Laps done (whole), and how far into the current one (0..1). */
    lapsDone: number
    lapShare: number
}

export interface NavView {
    setPath(path: NavPath | null, corners: readonly Corner[], laps: number): void
    update(state: NavState): void
}

/** Lit, then dimmed, metres of route ahead. */
const NEAR = 140
const FAR = 280

/** Distance to a call, to the nearest 10 m. */
const metres = (distance: number): string => `${Math.max(0, Math.round(distance / 10) * 10)}M`

/** The car's frame: X metres to its right, Z metres ahead. */
function toCar(pose: NavPose, px: number, pz: number): [number, number] {
    const dx = px - pose.x
    const dz = pz - pose.z
    return [-dx * pose.fz + dz * pose.fx, dx * pose.fx + dz * pose.fz]
}

abstract class NavReader {
    protected path: NavPath | null = null
    protected corners: readonly Corner[] = []
    protected readonly calls: Upcoming[] = []

    protected index(distance: number): number {
        const path = this.path!
        const length = path.length
        return Math.round((((distance % length) + length) % length) / path.spacing) % path.samples.length
    }

    protected sample(i: number): NavSample {
        const samples = this.path!.samples
        return samples[((i % samples.length) + samples.length) % samples.length]
    }

    protected read(distance: number): Upcoming[] {
        return upcoming(this.corners, distance, this.path!.length, this.calls)
    }
}

// ---------------------------------------------------------------------------- the round eye

/**
 * Perspective from behind and above the car, fitted to the Paper board: a ground grid 32 m
 * apart lands on the drawn rows. Screen y = cy - 85.1 + 16717 / (Z + 151.7), and x spreads
 * 150 px per metre of X / (Z + 151.7).
 */
const EYE_LENS = { lift: 85.1, depth: 16717, near: 151.7, spread: 150 }

export class NavEye extends NavReader implements NavView {
    private readonly eye: Eye
    private readonly ghost: SVGPathElement
    private readonly far: SVGPathElement
    private readonly near: SVGPathElement
    private readonly tag: { group: SVGGElement; rect: SVGRectElement; text: Live; stem: SVGRectElement }
    private readonly then: Live
    private readonly distance: Live
    private poseKey = ''

    constructor(sheet: Sheet, parent: Element, private readonly cx: number, private readonly cy: number, pod: PodSkin, seatColor: string) {
        super()
        this.eye = new Eye(sheet, parent, cx, cy, pod, pod.well, 3)
        const face = this.eye.face
        const view = sheet.group(face, { 'clip-path': sheet.clip(`M${cx - 40.5} ${cy}a40.5 40.5 0 1 0 81 0a40.5 40.5 0 1 0 -81 0Z`) })

        // The ground: a grid of dots 32 m apart, shrinking into the distance (a reticle, fixed)
        let dots = ''
        for (let row = 0; row <= 6; row++) {
            for (const column of [-1, 0, 1]) {
                const [x, y] = this.project(column * 32, row * 32)
                const size = Math.max(0.5, Math.min(0.9, 5.2 / ((row * 32 + EYE_LENS.near) / 32)))
                if ((x - cx) ** 2 + (y - cy) ** 2 > 38 * 38) continue
                dots += `M${n(x - size / 2)} ${n(y - size / 2)}h${n(size)}v${n(size)}h${n(-size)}Z`
            }
        }
        el('path', { d: dots, fill: pod.accent, 'fill-opacity': 0.16 }, view)
        this.ghost = el('path', { fill: pod.accent, 'fill-opacity': 0.18 }, view)
        this.far = el('path', { fill: pod.accent, 'fill-opacity': 0.5 }, view)
        this.near = el('path', { fill: pod.accent }, view)

        const group = sheet.group(view)
        this.tag = {
            group,
            rect: el('rect', { width: 16, height: 9, rx: 2, fill: pod.accent }, group),
            text: new Live(text(group, 0, 0, 7, '', { face: 'lcd', fill: pod.well, anchor: 'middle' })),
            stem: el('rect', { width: 1, height: 3.5, fill: pod.accent }, group),
        }
        el('path', {
            d: `M${cx} ${cy + 14}L${cx + 4.6} ${cy + 24}L${cx} ${cy + 21.7}L${cx - 4.6} ${cy + 24}Z`,
            fill: seatColor,
            stroke: podInk.arrowEdge,
            'stroke-width': 0.9,
            'stroke-linejoin': 'round',
        }, face)
        this.then = new Live(text(face, cx, cy - 27, 6, '', { face: 'lcd', fill: pod.accent, anchor: 'middle', opacity: 0.5 }))
        this.distance = new Live(text(face, cx, cy + 36, 7, '', { face: 'lcd', fill: pod.accent, anchor: 'middle' }))
        shown(group, false)
    }

    private project(X: number, Z: number): [number, number] {
        const depth = Z + EYE_LENS.near
        return [this.cx + (EYE_LENS.spread * X) / depth, this.cy - EYE_LENS.lift + EYE_LENS.depth / depth]
    }

    setPath(path: NavPath | null, corners: readonly Corner[], laps: number): void {
        this.path = path
        this.corners = corners
        if (this.eye.ring.segments !== laps) this.eye.ring.setSegments(laps)
        this.poseKey = ''
    }

    update(state: NavState): void {
        const { pose, distance } = state
        this.eye.ring.set(this.path && distance !== null ? state.lapsDone : 0, this.path && distance !== null ? state.lapShare : 0)
        if (!this.path || distance === null) {
            this.clear()
            return
        }
        // Redraw only when the car has moved (a parked car costs nothing)
        const key = `${pose.x.toFixed(1)}|${pose.z.toFixed(1)}|${(Math.atan2(pose.fx, pose.fz) * 600).toFixed(0)}|${distance.toFixed(0)}`
        if (key !== this.poseKey) {
            this.poseKey = key
            const ahead = Math.round(NEAR / this.path.spacing)
            const at = this.index(distance)
            this.ghost.setAttribute('d', this.ribbon(pose, 0, this.path.samples.length, 3))
            this.far.setAttribute('d', this.ribbon(pose, at + ahead, at + Math.round(FAR / this.path.spacing), 2))
            this.near.setAttribute('d', this.ribbon(pose, at, at + ahead + 1, 2))
        }

        const [next, then] = this.read(distance)
        if (!next) return this.clear(true)
        const apex = this.sample(this.index(next.corner.apex)).position
        const [X, Z] = toCar(pose, apex.x, apex.z)
        const [ax, ay] = this.project(X, Z)
        const inside = Z > 2 && (ax - this.cx) ** 2 + (ay - this.cy) ** 2 < 36 * 36 && ay > this.cy - 24
        const { rect, text: label, stem, group } = this.tag
        let left: number
        let top: number
        let width = 16
        if (inside) {
            left = Math.max(this.cx - 34, Math.min(this.cx + 18, ax - 8))
            top = ay - 12.5
            stem.setAttribute('x', n(ax - 0.5))
            stem.setAttribute('y', n(ay - 3.5))
        } else {
            // Past the view: pinned to the top edge, wider, no stem
            width = 24
            left = this.cx - 12
            top = this.cy - 34
        }
        shown(group, true)
        shown(stem, inside)
        rect.setAttribute('x', n(left))
        rect.setAttribute('y', n(top))
        rect.setAttribute('width', String(width))
        label.node.setAttribute('x', n(left + width / 2))
        label.node.setAttribute('y', n(top + 6.7))
        label.set(next.corner.call)
        const crowded = top < this.cy - 25 && Math.abs(left + width / 2 - this.cx) < 30
        this.then.set(then && then.corner !== next.corner && inside && !crowded ? `THEN ${then.corner.call}` : '')
        this.distance.set(metres(next.distance))
    }

    private clear(keepRoute = false): void {
        if (!keepRoute) for (const path of [this.ghost, this.far, this.near]) path.setAttribute('d', '')
        shown(this.tag.group, false)
        this.then.set('')
        this.distance.set('')
        this.poseKey = keepRoute ? this.poseKey : ''
    }

    /** The road between two sample indices as a filled ribbon, cut where it leaves the view. */
    private ribbon(pose: NavPose, from: number, to: number, stride: number): string {
        let d = ''
        let left: string[] = []
        let right: string[] = []
        const flush = () => {
            if (left.length > 1) d += `M${left.join('L')}L${right.reverse().join('L')}Z`
            left = []
            right = []
        }
        for (let i = from; i <= to; i += stride) {
            const s = this.sample(i)
            const half = s.width / 2
            const [lx, lz] = toCar(pose, s.position.x - s.right.x * half, s.position.z - s.right.z * half)
            const [rx, rz] = toCar(pose, s.position.x + s.right.x * half, s.position.z + s.right.z * half)
            const visible = Math.min(lz, rz) > -50 && Math.max(lz, rz) < 400 && Math.abs(lx + rx) / 2 < 0.5 * ((lz + rz) / 2 + EYE_LENS.near)
            if (!visible) {
                flush()
                continue
            }
            const [x0, y0] = this.project(lx, lz)
            const [x1, y1] = this.project(rx, rz)
            left.push(`${n(x0)} ${n(y0)}`)
            right.push(`${n(x1)} ${n(y1)}`)
        }
        flush()
        return d
    }
}

// ---------------------------------------------------------------------------- the pixel screen

const GRID = { columns: 24, rows: 25, pitchX: 3.5, pitchY: 2.5, w: 2.5, h: 2 }
/** Flat, heading-up: 0.4 px a metre, so the lit 140 m reaches the top. */
const PIXEL_SCALE = 0.4

export class NavScreen extends NavReader implements NavView {
    private readonly laps: PixelBar
    private readonly classes = new Uint8Array(GRID.columns * GRID.rows)
    private readonly layers: SVGPathElement[]
    private readonly tag: { group: SVGGElement; rect: SVGRectElement; text: Live; stem: SVGRectElement }
    private readonly then: Live
    private readonly distance: Live
    private readonly gx: number
    private readonly gy: number
    /** The car's cell centre: column 12, row 20. */
    private readonly car: [number, number]
    private poseKey = ''

    constructor(sheet: Sheet, parent: Element, private readonly x: number, y: number, pod: PodSkin, seatColor: string, laps = 3) {
        super()
        well(parent, x, y, 92, 88, 6, pod)
        text(parent, x + 6, y + 10.5, 6, 'LAP', { face: 'lcd', fill: pod.accent, opacity: 0.5 })
        this.laps = new PixelBar(parent, x + 24, y + 6, laps, pod)
        this.gx = x + 5
        this.gy = y + 16
        this.car = [this.gx + 12 * GRID.pitchX + GRID.w / 2, this.gy + 20 * GRID.pitchY + GRID.h / 2]

        let ground = ''
        for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.columns; c++) ground += this.cell(c, r)
        el('path', { d: ground, fill: pod.accent, 'fill-opacity': 0.08 }, parent)
        this.layers = [0.25, 0.5, 1].map((opacity) => el('path', { fill: pod.accent, 'fill-opacity': opacity }, parent))
        // The car: a pixel arrow on its own cell
        const arrow = [[12, 19], [11, 20], [12, 20], [13, 20], [10, 21], [11, 21], [13, 21], [14, 21]]
        el('path', { d: arrow.map(([c, r]) => this.cell(c, r)).join(''), fill: seatColor }, parent)

        const group = sheet.group(parent)
        this.tag = {
            group,
            rect: el('rect', { width: 16, height: 9, rx: 2, fill: pod.accent }, group),
            text: new Live(text(group, 0, 0, 7, '', { face: 'lcd', fill: pod.well, anchor: 'middle' })),
            stem: el('rect', { width: 1, height: 2, fill: pod.accent }, group),
        }
        shown(group, false)
        this.distance = new Live(text(parent, x + 6, y + 84, 6, '', { face: 'lcd', fill: pod.accent }))
        this.then = new Live(text(parent, x + 86, y + 84, 6, '', { face: 'lcd', fill: pod.accent, anchor: 'end', opacity: 0.5 }))
    }

    private cell(c: number, r: number): string {
        return `M${n(this.gx + c * GRID.pitchX)} ${n(this.gy + r * GRID.pitchY)}h${GRID.w}v${GRID.h}h-${GRID.w}Z`
    }

    private project(X: number, Z: number): [number, number] {
        return [this.car[0] + X * PIXEL_SCALE, this.car[1] - Z * PIXEL_SCALE]
    }

    setPath(path: NavPath | null, corners: readonly Corner[]): void {
        this.path = path
        this.corners = corners
        this.poseKey = ''
    }

    update(state: NavState): void {
        const { pose, distance } = state
        const on = !!this.path && distance !== null
        this.laps.set(on ? state.lapsDone : 0, on ? state.lapShare : 0)
        if (!this.path || distance === null) {
            this.layers.forEach((layer) => layer.setAttribute('d', ''))
            shown(this.tag.group, false)
            this.then.set('')
            this.distance.set('')
            this.poseKey = ''
            return
        }
        // A dot screen moves a cell at a time: re-rasterise when the car has moved ~half a cell
        const key = `${(pose.x / 2).toFixed(0)}|${(pose.z / 2).toFixed(0)}|${(Math.atan2(pose.fx, pose.fz) * 40).toFixed(0)}`
        if (key !== this.poseKey) {
            this.poseKey = key
            this.raster(pose, distance)
        }

        const [next, then] = this.read(distance)
        if (!next) {
            shown(this.tag.group, false)
            return
        }
        const apex = this.sample(this.index(next.corner.apex)).position
        const [ax, ay] = this.project(...toCar(pose, apex.x, apex.z))
        const inside = ax > this.gx && ax < this.gx + 84 && ay > this.gy + 11 && ay < this.gy + 62
        const { rect, text: label, stem, group } = this.tag
        const width = inside ? 16 : 24
        const left = inside ? Math.max(this.x + 4, Math.min(this.x + 72, ax - 8)) : this.x + 46 - 12
        const top = inside ? ay - 11 : this.gy
        shown(group, true)
        shown(stem, inside)
        stem.setAttribute('x', n(ax - 0.5))
        stem.setAttribute('y', n(ay - 2))
        rect.setAttribute('x', n(left))
        rect.setAttribute('y', n(top))
        rect.setAttribute('width', String(width))
        label.node.setAttribute('x', n(left + width / 2))
        label.node.setAttribute('y', n(top + 6.7))
        label.set(next.corner.call)
        this.then.set(then && then.corner !== next.corner ? `THEN ${then.corner.call}` : '')
        this.distance.set(metres(next.distance))
    }

    /** Stamp every sample on the grid as a disc the road's width; the nearest stretch wins. */
    private raster(pose: NavPose, distance: number): void {
        const path = this.path!
        const classes = this.classes
        classes.fill(0)
        const { columns, rows, pitchX, pitchY } = GRID
        for (const s of path.samples) {
            const [sx, sy] = this.project(...toCar(pose, s.position.x, s.position.z))
            if (sx < this.gx - 6 || sx > this.gx + columns * pitchX + 6 || sy < this.gy - 6 || sy > this.gy + rows * pitchY + 6) continue
            const ahead = (s.distance - distance + path.length) % path.length
            const kind = ahead <= NEAR ? 3 : ahead <= FAR ? 2 : 1
            const radius = Math.max((s.width / 2) * PIXEL_SCALE, 3.8)
            const c0 = Math.max(0, Math.floor((sx - radius - this.gx) / pitchX))
            const c1 = Math.min(columns - 1, Math.ceil((sx + radius - this.gx) / pitchX))
            const r0 = Math.max(0, Math.floor((sy - radius - this.gy) / pitchY))
            const r1 = Math.min(rows - 1, Math.ceil((sy + radius - this.gy) / pitchY))
            for (let r = r0; r <= r1; r++) {
                for (let c = c0; c <= c1; c++) {
                    const dx = this.gx + c * pitchX + GRID.w / 2 - sx
                    const dy = this.gy + r * pitchY + GRID.h / 2 - sy
                    if (dx * dx + dy * dy > radius * radius) continue
                    const k = r * columns + c
                    if (kind > classes[k]) classes[k] = kind
                }
            }
        }
        const d = ['', '', '']
        for (let k = 0; k < classes.length; k++) if (classes[k]) d[classes[k] - 1] += this.cell(k % columns, Math.floor(k / columns))
        this.layers.forEach((layer, i) => layer.setAttribute('d', d[i]))
    }
}
