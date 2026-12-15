// The lap: a closed centripetal Catmull-Rom through the map's control points, resampled
// every ~1.5 m. Each sample carries width, bank, surface and distance from the start
// line; everything else (road mesh, kerbs, colliders, terrain corridor, race gates,
// minimap, respawns) is derived from these samples.
//
// Physics: one trimesh collider per contiguous surface run, tagged with that surface,
// laid over the coarse terrain heightfield. That gives the wheels a smooth, exact road
// (folio-2025 swapped its heightfield for road cuboids during races for the same reason).

import * as THREE from 'three/webgpu'
import type { SurfaceId } from '../../data/surfaces'
import type { Physics } from '../../physics/Physics'
import { valueNoise } from '../noise'
import type { TrackDef } from './types'

export interface TrackSample {
    position: THREE.Vector3
    /** Unit tangent (3D, includes slope). */
    tangent: THREE.Vector3
    /** Unit horizontal vector to the driver's right. */
    right: THREE.Vector3
    width: number
    /** Radians; positive lifts the right edge. */
    bank: number
    surface: SurfaceId
    /** Metres from the start line, 0..length. */
    distance: number
    /** Signed 1/m, positive = turning left. */
    curvature: number
    /** How far the terrain is pushed under the road. */
    sink: number
    /** Whoop amplitude here (m), after smoothing; 0 on smooth road. */
    whoops: number
    /** Index of the control segment this sample belongs to. */
    segment: number
    /** On a bridge span: the terrain below keeps its own shape. */
    bridge: boolean
    /** In a gap: no road here at all (also `bridge`, so the ground below keeps its shape). */
    gap: boolean
}

export interface TrackHit {
    index: number
    /** Signed offset to the right of the centre line (m). */
    lateral: number
    /** Offset along the tangent from the sample (m). */
    along: number
    distanceSq: number
}

/** Render colours of each road surface (desert palette). */
export const roadColors: Record<SurfaceId, string> = {
    asphalt: '#3d3e43',
    dirt: '#a5714a',
    sand: '#e0bb86',
    mud: '#5b402f',
    snow: '#eef2f6',
    ice: '#b9e0f0',
}

const SPACING = 1.5
const GRID = 12
const UP = new THREE.Vector3(0, 1, 0)

/**
 * A kicker's deck runs this far past each road edge (the terrain's flat shoulder), so a car on
 * the edge keeps all four wheels on it: with the deck stopping at the edge, the outer wheels
 * dropped onto the flank and rolled the car.
 */
const KICKER_SHOULDER = 1.6
/** Kicker flanks: metres out per metre down (≈ 22°), gentle enough to drive down off the deck. */
const FLANK_RUN = 2.5
/** How far a flank goes on below the road, so it meets the verge wherever that dips a little. */
const FLANK_BURY = 0.4
/**
 * Bridge rails: how far out from the road edge they stand and how high over the road. Where the
 * road runs on into solid ground they start `runIn` samples before the span (and end as many
 * after it), flared `flare` further out at the end, so a car on the shoulder is caught inside
 * and glances off instead of meeting the rail's end head-on. The flare is all on the ground:
 * over the canyon it would leave a slot between the road edge and the rail.
 */
const RAIL = { out: 0.35, height: 0.75, flare: 1.6, runIn: 5 }

export class Track {
    readonly samples: TrackSample[]
    readonly length: number
    readonly spacing: number
    readonly group = new THREE.Group()
    /** Distance of each sector start (sector 0 = 0, the start line). */
    readonly sectorStarts: number[]
    /** Distance from the start line of each control point. */
    readonly pointDistances: number[]
    /** Each kicker's stretch of road, start of the up-ramp to the foot of the landing (AI lines). */
    readonly kickerSpans: { from: number; to: number }[] = []
    /** Each bridge's stretch of road (distances from the start line). */
    readonly bridgeSpans: { from: number; to: number }[] = []
    /** Each gap's stretch (distances from the start line): no road, nowhere to put a car. */
    readonly gapSpans: { from: number; to: number }[] = []
    private readonly grid = new Map<number, number[]>()
    /** How high a kicker lifts the road at a sample (bridge rails rise with it). */
    private readonly kickerLift = new Map<number, number>()

    constructor(private readonly def: TrackDef, physics: Physics, seed: number) {
        this.group.name = 'track'
        const { samples, length, spacing, segmentDistances } = sampleTrack(def)
        this.samples = samples
        this.length = length
        this.spacing = spacing
        this.pointDistances = segmentDistances
        this.sectorStarts = def.sectors.map((sector, index) => (index === 0 ? 0 : segmentDistances[sector.fromPoint]))
        this.markBridges()
        this.index()
        this.buildRoad(seed)
        this.buildKerbs()
        this.buildStartLine()
        this.buildColliders(physics)
        this.buildKickers(physics)
        this.buildBridges(physics)
    }

    private markBridges(): void {
        for (const gap of this.def.gaps ?? []) {
            const from = (((this.pointDistances[gap.point] + gap.offset) % this.length) + this.length) % this.length
            this.gapSpans.push({ from, to: (from + gap.length) % this.length })
            const first = this.indexAt(from)
            const count = Math.round(gap.length / this.spacing)
            for (let k = 0; k <= count; k++) Object.assign(this.samples[(first + k) % this.samples.length], { bridge: true, gap: true })
        }
        for (const bridge of this.def.bridges ?? []) {
            const from = (((this.pointDistances[bridge.point] + bridge.offset) % this.length) + this.length) % this.length
            this.bridgeSpans.push({ from, to: (from + bridge.length) % this.length })
            const first = this.indexAt(from)
            const count = Math.round(bridge.length / this.spacing)
            for (let k = 0; k <= count; k++) this.samples[(first + k) % this.samples.length].bridge = true
        }
    }

    private index(): void {
        this.samples.forEach((sample, i) => {
            const key = this.key(Math.floor(sample.position.x / GRID), Math.floor(sample.position.z / GRID))
            let bucket = this.grid.get(key)
            if (!bucket) this.grid.set(key, (bucket = []))
            bucket.push(i)
        })
    }

    private key(cx: number, cz: number): number {
        return (cx + 4096) * 8192 + (cz + 4096)
    }

    // ------------------------------------------------------------------ queries

    /** Nearest sample within `maxDistance` (2D), or null. */
    nearest(x: number, z: number, maxDistance: number): TrackHit | null {
        const reach = Math.ceil(maxDistance / GRID)
        const cx = Math.floor(x / GRID)
        const cz = Math.floor(z / GRID)
        let best = -1
        let bestSq = maxDistance * maxDistance
        for (let ix = cx - reach; ix <= cx + reach; ix++) {
            for (let iz = cz - reach; iz <= cz + reach; iz++) {
                const bucket = this.grid.get(this.key(ix, iz))
                if (!bucket) continue
                for (const i of bucket) {
                    const p = this.samples[i].position
                    const dx = x - p.x
                    const dz = z - p.z
                    const d = dx * dx + dz * dz
                    if (d < bestSq) {
                        bestSq = d
                        best = i
                    }
                }
            }
        }
        return best < 0 ? null : this.hit(best, x, z, bestSq)
    }

    /** Nearest sample searching only around a previous index (race progress). */
    nearestLocal(x: number, z: number, hint: number, window = 14): TrackHit {
        const m = this.samples.length
        let best = hint
        let bestSq = Infinity
        for (let k = -window; k <= window; k++) {
            const i = (hint + k + m) % m
            const p = this.samples[i].position
            const d = (x - p.x) ** 2 + (z - p.z) ** 2
            if (d < bestSq) {
                bestSq = d
                best = i
            }
        }
        return this.hit(best, x, z, bestSq)
    }

    private hit(index: number, x: number, z: number, distanceSq: number): TrackHit {
        const sample = this.samples[index]
        const dx = x - sample.position.x
        const dz = z - sample.position.z
        const th = Math.hypot(sample.tangent.x, sample.tangent.z) || 1
        return {
            index,
            lateral: dx * sample.right.x + dz * sample.right.z,
            along: (dx * sample.tangent.x + dz * sample.tangent.z) / th,
            distanceSq,
        }
    }

    /** Road surface height at a hit, with the lateral offset clamped to the road plane. */
    heightAt(hit: TrackHit, lateralLimit = Infinity): number {
        const sample = this.samples[hit.index]
        const slope = sample.tangent.y / (Math.hypot(sample.tangent.x, sample.tangent.z) || 1)
        const lateral = THREE.MathUtils.clamp(hit.lateral, -lateralLimit, lateralLimit)
        return sample.position.y + hit.along * slope + lateral * Math.tan(sample.bank)
    }

    /** What the lap is made of, by share of distance (dirt with rollers counts as whoops). */
    mix(): Partial<Record<SurfaceId | 'whoops', number>> {
        return trackMix(this.samples)
    }

    /** Sample index at a distance from the start line. */
    /**
     * A distance where a car can be put down: never over a gap, nor within `runUp` metres short
     * of one (a car put down there, from rest, can't clear it): it goes `beyond` metres past the
     * gap instead. Recoveries need only clear the hole; race gates (respawn points too) want a
     * whole run-up, and sit well past the gap, where a car that drove out of it rejoins the road.
     */
    safeDistance(distance: number, runUp = 8, beyond = 6): number {
        const d = ((distance % this.length) + this.length) % this.length
        for (const span of this.gapSpans) {
            const into = (d - span.from + runUp + this.length) % this.length
            const size = (span.to - span.from + this.length) % this.length
            if (into < size + beyond + runUp) return (span.to + beyond) % this.length
        }
        return d
    }

    /**
     * Within `runUp` metres before a gap (or over it): a car there needs its speed to clear it, so
     * the after-the-flag cruise (Race COOL_DOWN_SPEED) leaves the throttle alone.
     */
    nearGap(distance: number, runUp = 90): boolean {
        const d = ((distance % this.length) + this.length) % this.length
        return this.gapSpans.some((span) => (span.to - d + this.length) % this.length < (span.to - span.from + this.length) % this.length + runUp)
    }

    /** Whether `distance` is on a kicker (its flanks cover the verge: nothing stands there). */
    onKicker(distance: number): boolean {
        const d = ((distance % this.length) + this.length) % this.length
        return this.kickerSpans.some((span) => (d - span.from + this.length) % this.length <= (span.to - span.from + this.length) % this.length)
    }

    indexAt(distance: number): number {
        const m = this.samples.length
        return ((Math.round(distance / this.spacing) % m) + m) % m
    }

    /** A pose on the road: position lifted above the surface, yaw facing along the track. */
    poseAt(distance: number, lateral = 0, lift = 1.4): { position: THREE.Vector3; yaw: number } {
        const sample = this.samples[this.indexAt(distance)]
        const position = sample.position.clone().addScaledVector(sample.right, lateral)
        position.y += lateral * Math.tan(sample.bank) + lift
        return { position, yaw: Math.atan2(-sample.tangent.z, sample.tangent.x) }
    }

    /** Height of the road surface at a lateral offset from a sample. */
    private roadY(sample: TrackSample, lateral: number): number {
        return sample.position.y + lateral * Math.tan(sample.bank)
    }

    private point(sample: TrackSample, lateral: number, dy = 0): THREE.Vector3 {
        return sample.position.clone().addScaledVector(sample.right, lateral).setY(this.roadY(sample, lateral) + dy)
    }

    // ------------------------------------------------------------------ meshes

    private buildRoad(seed: number): void {
        const m = this.samples.length
        const palette = { ...roadColors, ...this.def.colors }
        const colors = this.samples.map((sample) => new THREE.Color(palette[sample.surface]))
        // Soften surface changes over ~7 m
        const blended = colors.map((_, i) => {
            const c = new THREE.Color(0, 0, 0)
            for (let k = -2; k <= 2; k++) c.add(colors[(i + k + m) % m])
            return c.multiplyScalar(1 / 5)
        })

        const positions: number[] = []
        const vertexColors: number[] = []
        const line = new THREE.Color('#efe9dc')
        const push = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color) => {
            positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
            for (let k = 0; k < 3; k++) vertexColors.push(color.r, color.g, color.b)
        }

        const section = (sample: TrackSample) => {
            const half = sample.width / 2
            return [
                this.point(sample, -half - 0.35, -0.6),
                this.point(sample, -half),
                this.point(sample, -half + 0.32),
                this.point(sample, half - 0.32),
                this.point(sample, half),
                this.point(sample, half + 0.35, -0.6),
            ]
        }

        let previous = section(this.samples[0])
        for (let i = 0; i < m; i++) {
            const sample = this.samples[i]
            const next = section(this.samples[(i + 1) % m])
            if (sample.gap || this.samples[(i + 1) % m].gap) {
                previous = next
                continue
            }
            const asphalt = sample.surface === 'asphalt'
            const grain = 1 + (valueNoise(sample.distance * 0.35, 3.1, seed) - 0.5) * (asphalt ? 0.06 : 0.16)
            const base = blended[i].clone().multiplyScalar(grain)
            const berm = base.clone().multiplyScalar(0.86)
            const skirt = base.clone().multiplyScalar(0.62)
            const quadColors = [skirt, asphalt ? line : berm, base, asphalt ? line : berm, skirt]
            for (let j = 0; j < 5; j++) {
                // (right × forward) = +Y: counter-clockwise seen from above
                push(previous[j], next[j + 1], next[j], quadColors[j])
                push(previous[j], previous[j + 1], next[j + 1], quadColors[j])
            }
            previous = next
        }
        this.group.add(this.mesh(positions, vertexColors, 'road'))
    }

    private buildKerbs(): void {
        const positions: number[] = []
        const colors: number[] = []
        const red = new THREE.Color('#d92a1c')
        const white = new THREE.Color('#efe9dc')
        const m = this.samples.length
        for (let i = 0; i < m; i++) {
            const a = this.samples[i]
            const b = this.samples[(i + 1) % m]
            if (a.surface !== 'asphalt' || Math.abs(a.curvature) < 1 / 45 || a.gap || b.gap) continue
            const color = Math.floor(a.distance / 1.5) % 2 ? red : white
            for (const side of [-1, 1]) {
                const inner = (sample: TrackSample) => this.point(sample, side * (sample.width / 2 - 0.9), 0.012)
                const outer = (sample: TrackSample) => this.point(sample, side * sample.width / 2, 0.06)
                const quad = [inner(a), outer(a), outer(b), inner(b)]
                const order = side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
                for (const k of order) {
                    positions.push(quad[k].x, quad[k].y, quad[k].z)
                    colors.push(color.r, color.g, color.b)
                }
            }
        }
        if (positions.length) this.group.add(this.mesh(positions, colors, 'kerbs'))
    }

    private buildStartLine(): void {
        const positions: number[] = []
        const colors: number[] = []
        const sample = this.samples[0]
        const half = sample.width / 2
        const square = 0.75
        const columns = Math.floor(sample.width / square)
        const black = new THREE.Color('#141414')
        const white = new THREE.Color('#f4f1ea')
        const forward = new THREE.Vector3(sample.tangent.x, 0, sample.tangent.z).normalize()
        for (let row = 0; row < 2; row++) {
            for (let column = 0; column < columns; column++) {
                const l0 = -half + column * (sample.width / columns)
                const l1 = l0 + sample.width / columns
                const f0 = (row - 1) * square
                const f1 = f0 + square
                const corner = (lateral: number, along: number) =>
                    this.point(sample, lateral, 0.02).addScaledVector(forward, along)
                const quad = [corner(l0, f0), corner(l0, f1), corner(l1, f1), corner(l1, f0)]
                const color = (row + column) % 2 ? black : white
                for (const k of [0, 2, 1, 0, 3, 2]) {
                    positions.push(quad[k].x, quad[k].y, quad[k].z)
                    colors.push(color.r, color.g, color.b)
                }
            }
        }
        this.group.add(this.mesh(positions, colors, 'startLine'))
    }

    /**
     * Tabletop kickers: up-ramp → flat deck → landing ramp, across the whole road. Fast cars launch
     * off the lip and land on the down-ramp; slow cars just roll over. (A bare wedge with a vertical
     * back made the buggy seesaw nose-first off the lip at climbing speed.)
     * - No walls: past each road edge the deck runs down a flank into the verge. Half-road kickers
     *   with sheer sides left a lane beside them, and a car that clipped a side slid under the
     *   deck (its collider was only the top) and stuck there on its roof.
     * - On a bridge the deck runs out to the rails instead, and the rails rise with it.
     */
    private buildKickers(physics: Physics): void {
        const m = this.samples.length
        const yellow = new THREE.Color('#f2b21b')
        const dark = new THREE.Color('#2a2420')
        const side = new THREE.Color({ ...roadColors, ...this.def.colors }.dirt)
        const railed = this.railLine()
        for (const kicker of this.def.kickers) {
            const up = kicker.length
            const deck = kicker.table ?? 2
            const down = kicker.landing ?? up * 1.6
            const lip = this.indexAt(this.pointDistances[kicker.point] + kicker.offset)
            const first = lip - Math.round(up / this.spacing)
            const last = lip + Math.round((deck + down) / this.spacing)
            const lipRow = lip - first
            // No landing (a gap kicker): the deck ends at the lip, full height
            const profile = (s: number) => (s < up ? s / up : s <= up + deck || down <= 0 ? 1 : Math.max(0, 1 - (s - up - deck) / down)) * kicker.height
            this.kickerSpans.push({ from: this.samples[(first + m) % m].distance, to: this.samples[(last + m) % m].distance })

            // Each row across: left flank foot, left deck edge, right deck edge, right flank foot
            const rows: THREE.Vector3[][] = []
            const lifts: number[] = []
            for (let i = first; i <= last; i++) {
                const index = (i + m) % m
                const sample = this.samples[index]
                const lift = profile((i - first) * this.spacing)
                this.kickerLift.set(index, Math.max(lift, this.kickerLift.get(index) ?? 0))
                const rail = railed.get(index)
                const half = sample.width / 2 + (rail ?? KICKER_SHOULDER)
                const out = rail === undefined ? half + (lift + FLANK_BURY) * FLANK_RUN : half
                const foot = rail === undefined ? -FLANK_BURY : lift
                rows.push([this.point(sample, -out, foot), this.point(sample, -half, lift), this.point(sample, half, lift), this.point(sample, out, foot)])
                lifts.push(lift)
            }

            const positions: number[] = []
            const colors: number[] = []
            const vertices: number[] = []
            const indices: number[] = []
            rows.forEach((row) => row.forEach((p) => vertices.push(p.x, p.y, p.z)))
            const all = rows.flat()
            // One quad, drawn and solid; a flank squeezed to nothing beside a rail is skipped
            const quad = (i0: number, i1: number, i2: number, i3: number, color: THREE.Color) => {
                for (const [a, b, c] of [[i0, i2, i1], [i0, i3, i2]]) {
                    const [p, q, r] = [all[a], all[b], all[c]]
                    if (q.clone().sub(p).cross(r.clone().sub(p)).lengthSq() < 1e-8) continue
                    for (const v of [p, q, r]) {
                        positions.push(v.x, v.y, v.z)
                        colors.push(color.r, color.g, color.b)
                    }
                    indices.push(a, b, c)
                }
            }
            for (let k = 0; k < rows.length - 1; k++) {
                const a = k * 4
                const b = a + 4
                // Chevrons on the up-ramp, a yellow lip edge, dark deck and landing
                const top = k === lipRow - 1 || (k < lipRow && k % 2 === 1) ? yellow : dark
                quad(a + 1, b + 1, b + 2, a + 2, top)
                quad(a, b, b + 1, a + 1, side)
                quad(a + 2, b + 2, b + 3, a + 3, side)
            }
            // An end still standing (a gap kicker's lip) gets a face of its own
            for (const k of [0, rows.length - 1]) if (lifts[k] > 0.01) quad(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3, side)
            this.group.add(this.mesh(positions, colors, 'kicker', true))
            physics.addTrimesh(new Float32Array(vertices), new Uint32Array(indices), this.samples[(lip + m) % m].surface)
        }
    }

    /**
     * A bridge's railed samples, first to last: its span, plus a run-in and run-out over solid
     * road either side (none into a gap), and how far each end reaches past the span.
     */
    private railExtent(span: { from: number; to: number }): { first: number; last: number; before: number; after: number } {
        const m = this.samples.length
        const start = this.indexAt(span.from)
        const end = start + Math.round(((span.to - span.from + this.length) % this.length) / this.spacing)
        const reach = (from: number, step: number) => {
            let k = 0
            while (k < RAIL.runIn && !this.samples[(((from + step * (k + 1)) % m) + m) % m].gap) k++
            return k
        }
        const before = reach(start, -1)
        const after = reach(end, 1)
        return { first: start - before, last: end + after, before, after }
    }

    /** Every railed sample → how far out from the road edge its rails stand (flared on a run-in). */
    private railLine(): Map<number, number> {
        const m = this.samples.length
        const out = new Map<number, number>()
        for (const span of this.bridgeSpans) {
            const { first, last, before, after } = this.railExtent(span)
            for (let i = first; i <= last; i++) {
                // Only a full run-in flares; a short one (a gap's edge) stands straight
                const inRun = before === RAIL.runIn ? 1 - (i - first) / RAIL.runIn : 0
                const outRun = after === RAIL.runIn ? 1 - (last - i) / RAIL.runIn : 0
                out.set((i + m) % m, RAIL.out + RAIL.flare * Math.max(0, inRun, outRun))
            }
        }
        return out
    }

    /**
     * Bridges: a deep box girder under the deck and a low rail each side, both solid, so a car
     * that misses the jump line still crosses the canyon instead of dropping into it.
     */
    private buildBridges(physics: Physics): void {
        const m = this.samples.length
        const steel = new THREE.Color('#3a3b40')
        const rail = new THREE.Color('#e9e4d8')
        const stripe = new THREE.Color('#e0562a')
        // A rail stands its height over whatever a kicker lifts the road to
        const top = (i: number) => RAIL.height + (this.kickerLift.get((i + m) % m) ?? 0)
        const railLine = this.railLine()
        for (const span of this.bridgeSpans) {
            const { first, last } = this.railExtent(span)
            const positions: number[] = []
            const colors: number[] = []
            const quad = (p: THREE.Vector3[], color: THREE.Color) => {
                for (const k of [0, 1, 2, 0, 2, 3]) {
                    positions.push(p[k].x, p[k].y, p[k].z)
                    colors.push(color.r, color.g, color.b)
                }
            }
            for (const side of [-1, 1]) {
                const vertices: number[] = []
                const indices: number[] = []
                for (let i = first; i <= last; i++) {
                    const a = this.samples[(i + m) % m]
                    const b = this.samples[(i + 1 + m) % m]
                    const half = (sample: TrackSample) => side * (sample.width / 2 + RAIL.out)
                    const line = (sample: TrackSample, k: number) => side * (sample.width / 2 + (railLine.get((k + m) % m) ?? RAIL.out))
                    // Girder web, down to 2.2 m under the deck
                    if (i < last) {
                        quad([this.point(a, half(a), -0.6), this.point(a, half(a), -2.2), this.point(b, half(b), -2.2), this.point(b, half(b), -0.6)], steel)
                        const color = Math.floor(a.distance / 3) % 2 ? rail : stripe
                        quad([this.point(a, line(a, i), 0), this.point(a, line(a, i), top(i)), this.point(b, line(b, i + 1), top(i + 1)), this.point(b, line(b, i + 1), 0)], color)
                    }
                    for (const lift of [0, top(i)]) {
                        const p = this.point(a, line(a, i), lift)
                        vertices.push(p.x, p.y, p.z)
                    }
                    if (i > first) {
                        const v = (i - first) * 2
                        indices.push(v - 2, v, v + 1, v - 2, v + 1, v - 1)
                    }
                }
                physics.addTrimesh(new Float32Array(vertices), new Uint32Array(indices), 'asphalt')
            }
            // Girder soffit
            for (let i = first; i < last; i++) {
                const a = this.samples[(i + m) % m]
                const b = this.samples[(i + 1 + m) % m]
                const w = (sample: TrackSample) => sample.width / 2 + RAIL.out
                quad([this.point(a, -w(a), -2.2), this.point(a, w(a), -2.2), this.point(b, w(b), -2.2), this.point(b, -w(b), -2.2)], steel)
            }
            this.group.add(this.mesh(positions, colors, 'bridge', true))
        }
    }

    private buildColliders(physics: Physics): void {
        const m = this.samples.length
        // Find run starts (where the surface changes)
        // Runs start where the surface changes and where a gap ends; a run stops at a gap
        const starts: number[] = []
        for (let i = 0; i < m; i++) {
            const sample = this.samples[i]
            const previous = this.samples[(i - 1 + m) % m]
            if (!sample.gap && (sample.surface !== previous.surface || previous.gap)) starts.push(i)
        }
        if (!starts.length) starts.push(0)

        starts.forEach((start, r) => {
            const stop = starts[(r + 1) % starts.length]
            let count = ((stop - start + m) % m || m) + 1 // include the first sample of the next run
            for (let k = 0; k < count; k++) {
                if (!this.samples[(start + k) % m].gap) continue
                count = k
                break
            }
            if (count < 2) return
            const vertices: number[] = []
            const indices: number[] = []
            for (let k = 0; k < count; k++) {
                const sample = this.samples[(start + k) % m]
                const half = sample.width / 2 + 0.45
                for (const lateral of [-half, 0, half]) {
                    const p = this.point(sample, lateral)
                    vertices.push(p.x, p.y, p.z)
                }
                if (k > 0) {
                    const a = (k - 1) * 3
                    const b = k * 3
                    indices.push(a, b, b + 1, a, b + 1, a + 1, a + 1, b + 1, b + 2, a + 1, b + 2, a + 2)
                }
            }
            physics.addTrimesh(new Float32Array(vertices), new Uint32Array(indices), this.samples[start].surface)
        })
    }

    private mesh(positions: number[], colors: number[], name: string, castShadow = false): THREE.Mesh {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
        geometry.computeVertexNormals()
        const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide })
        const mesh = new THREE.Mesh(geometry, material)
        mesh.name = name
        mesh.receiveShadow = true
        mesh.castShadow = castShadow
        return mesh
    }

    /** Up vector helper for consumers placing props on the road. */
    static readonly up = UP
}

/**
 * The lap's centre line, every ~1.5 m from the start line: positions, tangents, widths, banking,
 * surfaces and whoops. Pure (no physics, no meshes), so the garage can preview a lap without
 * building it; Track builds the road and its colliders on top.
 */
export function sampleTrack(def: TrackDef): { samples: TrackSample[]; length: number; spacing: number; segmentDistances: number[] } {
    const samples: TrackSample[] = []
    const points = def.points
    const n = points.length
    // Carry attributes forward
    const widths: number[] = []
    const surfaces: SurfaceId[] = []
    const banks: number[] = []
    const whoops: number[] = []
    let width = points[0].width ?? 10
    let surface: SurfaceId = points[0].surface ?? 'asphalt'
    let whoop = 0
    for (const point of points) {
        width = point.width ?? width
        surface = point.surface ?? surface
        whoop = point.whoops ?? whoop
        widths.push(width)
        surfaces.push(surface)
        banks.push(point.bank ?? 0)
        whoops.push(whoop)
    }

    const curve = new THREE.CatmullRomCurve3(
        points.map((point) => new THREE.Vector3(point.x, point.y, point.z)),
        true,
        'centripetal',
    )

    // Dense pass, remembering which control segment each point came from
    const perSegment = 80
    const dense: { position: THREE.Vector3; t: number; distance: number }[] = []
    let total = 0
    for (let k = 0; k <= n * perSegment; k++) {
        const t = k / (n * perSegment)
        const position = curve.getPoint(t % 1)
        if (dense.length) total += position.distanceTo(dense[dense.length - 1].position)
        dense.push({ position, t, distance: total })
    }
    const length = total
    const segmentDistances = Array.from({ length: n }, (_, i) => dense[i * perSegment].distance)

    const count = Math.round(length / SPACING)
    const spacing = length / count
    const startOffset = ((def.startOffset % length) + length) % length
    let cursor = 0

    for (let i = 0; i < count; i++) {
        const s = (startOffset + i * spacing) % length
        // dense is monotonic in distance; restart the cursor when we wrap
        if (dense[cursor].distance > s) cursor = 0
        while (cursor < dense.length - 2 && dense[cursor + 1].distance < s) cursor++
        const a = dense[cursor]
        const b = dense[cursor + 1]
        const f = (s - a.distance) / Math.max(b.distance - a.distance, 1e-6)
        const position = a.position.clone().lerp(b.position, f)
        const u = (a.t + (b.t - a.t) * f) * n
        const segment = Math.min(Math.floor(u), n - 1)
        const local = u - Math.floor(u)
        const next = (segment + 1) % n
        const blend = local * local * (3 - 2 * local)

        samples.push({
            position,
            tangent: new THREE.Vector3(),
            right: new THREE.Vector3(),
            width: widths[segment] + (widths[next] - widths[segment]) * blend,
            bank: banks[segment] + (banks[next] - banks[segment]) * blend, // degrees for now
            surface: surfaces[segment],
            distance: i * spacing,
            curvature: 0,
            sink: whoops[segment], // whoop amplitude for now
            whoops: 0,
            segment,
            bridge: false,
            gap: false,
        })
    }

    // Rebase segment distances onto the start line
    const rebased = segmentDistances.map((d) => (((d - startOffset) % length) + length) % length)

    // Tangents, right vectors, curvature
    const m = samples.length
    const tangentH: THREE.Vector3[] = []
    for (let i = 0; i < m; i++) {
        const previous = samples[(i - 1 + m) % m].position
        const following = samples[(i + 1) % m].position
        const tangent = following.clone().sub(previous).normalize()
        samples[i].tangent.copy(tangent)
        const horizontal = new THREE.Vector3(tangent.x, 0, tangent.z).normalize()
        tangentH.push(horizontal)
        samples[i].right.set(-horizontal.z, 0, horizontal.x)
    }
    const rawCurvature = tangentH.map((_, i) => {
        const a = tangentH[(i - 2 + m) % m]
        const b = tangentH[(i + 2) % m]
        return (a.z * b.x - a.x * b.z) / (4 * spacing)
    })
    const smooth = (values: number[], radius: number) =>
        values.map((_, i) => {
            let sum = 0
            for (let k = -radius; k <= radius; k++) sum += values[(i + k + m) % m]
            return sum / (radius * 2 + 1)
        })
    const curvature = smooth(rawCurvature, 6)
    const whoopAmplitude = smooth(samples.map((sample) => sample.sink), 6)

    for (let i = 0; i < m; i++) {
        const sample = samples[i]
        sample.curvature = curvature[i]
        const autoBank = THREE.MathUtils.clamp(def.bankGain * curvature[i], -def.maxBank, def.maxBank)
        sample.bank = THREE.MathUtils.degToRad(autoBank + sample.bank)
        const amplitude = whoopAmplitude[i]
        if (amplitude > 0.001) sample.position.y += amplitude * (0.5 - 0.5 * Math.cos((2 * Math.PI * sample.distance) / 8))
        sample.sink = 0.14 + amplitude * 0.7
        sample.whoops = amplitude
    }

    return { samples, length, spacing, segmentDistances: rebased }
}

/** What a lap is made of, by share of distance (dirt with rollers counts as whoops). */
export function trackMix(samples: readonly TrackSample[]): Partial<Record<SurfaceId | 'whoops', number>> {
    const mix: Partial<Record<SurfaceId | 'whoops', number>> = {}
    for (const sample of samples) {
        const kind = sample.surface === 'dirt' && sample.whoops > 0.05 ? 'whoops' : sample.surface
        mix[kind] = (mix[kind] ?? 0) + 1 / samples.length
    }
    return mix
}
