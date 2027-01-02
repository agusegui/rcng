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
import { lookPart } from '../../core/flags'
import type { Physics } from '../../physics/Physics'
import { valueNoise } from '../noise'
import { coverOf, groundMaterial } from './groundLook'
import { reliefFade, reliefHeight, reliefShape, reliefWeights, tap, type ReliefSample, type ReliefWeights } from './relief'
import type { Terrain } from './Terrain'
import { TrackMarks } from './TrackMarks'
import { APRON, natural, TRAIL, trailMaterial } from './trail'
import type { IslandDef, TrackDef } from './types'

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
/** The road takes the ground's detail (core/flags: on unless ?ground=0 or ?classic); trails bring the relief. */
const RELIEF = lookPart('relief') || TRAIL
const GROUND = lookPart('ground') || RELIEF

/** Something the track leaves for Scenery to place (?trail): a rock bedded in a natural kicker's flank. */
export interface Dressing {
    position: THREE.Vector3
    size: number
    yaw: number
}

/**
 * ?trail: a trail's edge, past the collider's 0.45 m shoulder, slopes down over `run` metres to
 * just above the terrain's corridor (which sits `sink` under the road), in the collider and the mesh.
 */
const TRAIL_EDGE = { run: 1.55 }

/** A natural kicker (?trail): an earth mound, its lift (m) at u metres from `from`. */
interface Mound {
    from: number
    span: number
    lift: (u: number) => number
    surface: SurfaceId
}

/** One grid of the trail's mesh being built (buildTrail). */
class Grid {
    readonly positions: number[] = []
    readonly colors: number[] = []
    readonly grounds: number[] = []
    readonly covers: number[] = []
    readonly groundCovers: number[] = []
    readonly frame: number[] = []
    readonly edges: number[] = []
    readonly weights: number[] = []
    readonly shapes: number[] = []
    readonly index: number[] = []
    /** Where the mesh fades into the terrain, the terrain's normal and how much to take it (0..1). */
    readonly terrainNormals: number[] = []
    readonly blend: number[] = []
    get count(): number {
        return this.positions.length / 3
    }
    /**
     * Everything but the position (and the normals) goes in one interleaved buffer: WebGPU allows a
     * pipeline 8 vertex buffers, and as separate attributes these would take 10.
     */
    geometry(): THREE.BufferGeometry {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
        const fields: [string, number[], number][] = [
            ['color', this.colors, 3],
            ['ground', this.grounds, 3],
            ['cover', this.covers, 4],
            ['groundCover', this.groundCovers, 4],
            ['track', this.frame, 2],
            ['edge', this.edges, 1],
            ['relief', this.weights, 4],
            ['shape', this.shapes, 2],
        ]
        const stride = fields.reduce((sum, [, , size]) => sum + size, 0)
        const data = new Float32Array(this.count * stride)
        const buffer = new THREE.InterleavedBuffer(data, stride)
        let offset = 0
        for (const [name, values, size] of fields) {
            for (let v = 0; v < this.count; v++) for (let k = 0; k < size; k++) data[v * stride + offset + k] = values[v * size + k]
            geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset))
            offset += size
        }
        geometry.setIndex(this.index)
        geometry.computeVertexNormals()
        // Shade like the terrain where it meets it: its own facets there would draw a line along the edge
        const normals = geometry.getAttribute('normal') as THREE.BufferAttribute
        const own = new THREE.Vector3()
        const ground = new THREE.Vector3()
        for (let v = 0; v < this.count; v++) {
            const k = this.blend[v]
            if (k <= 0) continue
            own.fromBufferAttribute(normals, v)
            ground.fromArray(this.terrainNormals, v * 3)
            own.lerp(ground, k).normalize()
            normals.setXYZ(v, own.x, own.y, own.z)
        }
        return geometry
    }
}

/** A smooth maximum: max(a, b) with the corner rounded over about k. */
function smax(a: number, b: number, k: number): number {
    const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k))
    return a + (b - a) * h + k * h * (1 - h)
}

const smooth01 = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
}

/** Slots painted on the starting grid: the player and three rivals. */
export const GRID_SLOTS = 4
/** The pole car's centre, metres short of the line: the longest nose (2.3 m) stops behind its box. */
const GRID_FRONT = 4.5
/** Slot to slot along the road, the columns alternating: each nose is level with the tail beside it. */
const GRID_PITCH = 4.5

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
    /** Every car's tyre marks (?trail), in the track's own coordinates. */
    readonly marks: TrackMarks | null
    /** Rocks the natural kickers bed in their flanks (?trail), for Scenery. */
    readonly dressing: Dressing[] = []
    /** Natural obstacles in the trail (?trail): `TrackDef.islands`. */
    readonly islands: IslandDef[]
    /** The natural kickers (?trail): earth mounds the trail's mesh rises into. */
    private readonly mounds: Mound[] = []
    /** The look's parts (core/flags), all off where the lap lies on other things (`TrackDef.tape`). */
    private readonly trails: boolean
    private readonly reliefs: boolean
    private readonly grounds: boolean
    /** A car this far under the road has come off it (m). */
    readonly sunk: number
    /** A car below this is out (the map's `floor`; World sets it). */
    floor = -20
    /** The starting grid's pole column: the inside of the first bend (-1 left, 1 right). */
    private readonly poleSide: -1 | 1

    constructor(private readonly def: TrackDef, physics: Physics, private readonly seed: number) {
        this.group.name = 'track'
        const drawn = def.tape === undefined
        this.trails = TRAIL && drawn
        this.reliefs = RELIEF && drawn
        this.grounds = GROUND && drawn
        this.sunk = def.sunk ?? 4
        const { samples, length, spacing, segmentDistances } = sampleTrack(def)
        this.samples = samples
        this.length = length
        this.spacing = spacing
        this.pointDistances = segmentDistances
        this.sectorStarts = def.sectors.map((sector, index) => (index === 0 ? 0 : segmentDistances[sector.fromPoint]))
        this.markBridges()
        if (this.trails) this.patch()
        this.islands = this.trails ? (def.islands ?? []).map((island) => ({ ...island })) : []
        this.marks = this.trails ? new TrackMarks(this) : null
        this.index()
        if (def.tape) this.buildTape(def.tape)
        else {
            this.buildRoad(seed)
            this.buildKerbs()
        }
        this.buildStartLine()
        const bend = samples.find((sample) => Math.abs(sample.curvature) > 1 / 80)
        this.poleSide = bend && bend.curvature < 0 ? 1 : -1
        this.buildGrid()
        this.buildColliders(physics)
        if (this.reliefs) physics.relief = (x, z, state) => this.reliefAt(x, z, state)
        this.buildKickers(physics)
        this.buildBridges(physics)
    }

    /**
     * ?trail: the trail's meshes, once the terrain is built: their aprons ease down onto it and take
     * its colour, and a natural kicker's flanks run down to it.
     */
    dress(terrain: Terrain, physics: Physics): void {
        if (this.trails) this.buildTrail(terrain, physics)
    }

    /** ?trail: mud holes and the like (`TrackDef.patches`): stretches of the road with another surface. */
    private patch(): void {
        for (const patch of this.def.patches ?? []) {
            const first = this.indexAt(patch.at)
            const count = Math.max(1, Math.round(patch.length / this.spacing))
            for (let k = 0; k < count; k++) {
                const sample = this.samples[(first + k) % this.samples.length]
                if (!sample.gap && !sample.bridge) sample.surface = patch.surface
            }
        }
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

    /**
     * How fast each sample can be taken and still come down on the road (speed units; Infinity where
     * nothing throws a car up). A car off a kicker or a crest flies straight on while the road bends
     * away, further with less `gravity` (the map's `airGravity`). For the rivals' lines.
     */
    flightSpeeds(gravity: number): number[] {
        const m = this.samples.length
        const at = (i: number) => this.samples[((i % m) + m) % m]
        const height = (i: number) => (at(i).gap ? -Infinity : at(i).position.y + (this.kickerLift.get(((i % m) + m) % m) ?? 0))
        const back = Math.max(1, Math.round(2 / this.spacing))
        return this.samples.map((from, i) => {
            const start = height(i)
            const slope = (start - height(i - back)) / (back * this.spacing)
            if (!Number.isFinite(slope)) return Infinity
            const run = Math.hypot(from.tangent.x, from.tangent.z) || 1
            const [dx, dz] = [from.tangent.x / run, from.tangent.z / run]
            for (let speed = 12; speed <= 30; speed++) {
                const drop = (9.81 * gravity * (1 + slope * slope)) / (2 * speed * speed)
                for (let k = 1; k * this.spacing < 90; k++) {
                    const d = k * this.spacing
                    if (start + slope * d - drop * d * d > height(i + k) + 0.05) continue
                    if (d < 6) break // the wheels never really left
                    const to = at(i + k)
                    const lateral = (from.position.x + dx * d - to.position.x) * to.right.x + (from.position.z + dz * d - to.position.z) * to.right.z
                    if (Math.abs(lateral) > to.width / 2 - 3.5) return speed - 1
                    break
                }
            }
            return Infinity
        })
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

    /**
     * Grid slot `slot` (0 = pole): its distance (on a sample, so `poseAt` puts a car exactly on it)
     * and its offset to the right of the centre line. Two columns down the middle of each half of
     * the road, staggered: pole on the inside of the first bend, each slot after it one pitch
     * further back, in the other column.
     */
    gridSlot(slot: number): { distance: number; lateral: number } {
        const steps = Math.round(GRID_FRONT / this.spacing) + slot * Math.round(GRID_PITCH / this.spacing)
        const sample = this.samples[(this.samples.length - steps) % this.samples.length]
        const side = slot % 2 ? -this.poleSide : this.poleSide
        return { distance: sample.distance, lateral: (side * sample.width) / 4 }
    }

    /** Height of the road surface at a lateral offset from a sample. */
    private roadY(sample: TrackSample, lateral: number): number {
        return sample.position.y + lateral * Math.tan(sample.bank)
    }

    private point(sample: TrackSample, lateral: number, dy = 0): THREE.Vector3 {
        return sample.position.clone().addScaledVector(sample.right, lateral).setY(this.roadY(sample, lateral) + dy)
    }

    // ------------------------------------------------------------------ meshes

    /** Each sample's road colour: its surface's, blended over ~7 m where it changes, with a grain along. */
    private roadBases(seed: number): THREE.Color[] {
        const m = this.samples.length
        const palette = { ...roadColors, ...this.def.colors }
        const colors = this.samples.map((sample) => new THREE.Color(palette[sample.surface]))
        return colors.map((_, i) => {
            const c = new THREE.Color(0, 0, 0)
            // ?trail: tarmac and trail meet at a clean edge, without the blend's brown band
            const kind = (k: number) => natural(this.samples[(k + m) % m].surface)
            for (let k = -2; k <= 2; k++) c.add(colors[(this.trails && kind(i + k) !== kind(i) ? i : i + k + m) % m])
            const grain = 1 + (valueNoise(this.samples[i].distance * 0.35, 3.1, seed) - 0.5) * (this.samples[i].surface === 'asphalt' ? 0.06 : 0.16)
            return c.multiplyScalar(grain / 5)
        })
    }

    private buildRoad(seed: number): void {
        const m = this.samples.length
        const positions: number[] = []
        const vertexColors: number[] = []
        const cover: number[] = []
        const frame: number[] = []
        let surface: [number, number, number, number] = [0, 1, 0, 0]
        const line = new THREE.Color('#efe9dc')
        const push = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, ...at: number[]) => {
            positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
            frame.push(...at)
            for (let k = 0; k < 3; k++) {
                vertexColors.push(color.r, color.g, color.b)
                cover.push(...surface)
            }
        }

        const across = (sample: TrackSample) => {
            const half = sample.width / 2
            return [-half - 0.35, -half, -half + 0.32, half - 0.32, half, half + 0.35]
        }
        const section = (sample: TrackSample) => across(sample).map((l, j) => this.point(sample, l, j === 0 || j === 5 ? -0.6 : 0))

        // ?relief: where the road has relief, a finer shaped grid (buildRelief) takes the middle quad's place;
        // ?trail: the road off the tarmac is a trail instead (buildTrail, once the terrain is there)
        const bases = this.roadBases(seed)
        let previous = section(this.samples[0])
        for (let i = 0; i < m; i++) {
            const sample = this.samples[i]
            const following = this.samples[(i + 1) % m]
            const next = section(following)
            if (sample.gap || following.gap || this.trail(i)) {
                previous = next
                continue
            }
            const asphalt = sample.surface === 'asphalt'
            surface = coverOf(sample.surface)
            const base = bases[i]
            const berm = base.clone().multiplyScalar(0.86)
            const skirt = base.clone().multiplyScalar(0.62)
            const quadColors = [skirt, asphalt ? line : berm, base, asphalt ? line : berm, skirt]
            // (s, l) of each corner, for the tyre marks (?trail)
            const s0 = sample.distance
            const s1 = i + 1 === m ? this.length : following.distance
            const l0 = across(sample)
            const l1 = across(following)
            for (let j = 0; j < 5; j++) {
                if (j === 2 && this.shaped(i)) continue
                // (right × forward) = +Y: counter-clockwise seen from above
                push(previous[j], next[j + 1], next[j], quadColors[j], s0, l0[j], s1, l1[j + 1], s1, l1[j])
                push(previous[j], previous[j + 1], next[j + 1], quadColors[j], s0, l0[j], s0, l0[j + 1], s1, l1[j + 1])
            }
            previous = next
        }
        const road = this.mesh(positions, vertexColors, 'road', false, this.grounds ? cover : undefined)
        if (this.marks) {
            road.geometry.setAttribute('track', new THREE.Float32BufferAttribute(frame, 2))
            road.material = groundMaterial({ side: THREE.DoubleSide, marks: this.marks })
        }
        this.group.add(road)
        if (this.reliefs && !this.trails) this.buildRelief(bases)
    }

    /**
     * ?trail: where a trail's edge shows at `s` on one side (m from the centre line), as trailMaterial
     * draws it (the same noise, read on the CPU): Scenery lines it with stones and grass.
     */
    trailEdge(s: number, side: number): number {
        const sample = this.samples[this.indexAt(s)]
        const right = side > 0
        return sample.width / 2 + (tap(s / 17, right ? 0.77 : 0.27, 0) - 0.5) * 1.8 + (tap(s / 4.5, right ? 0.93 : 0.41, 3) - 0.5) * 0.7
    }

    /** ?trail: whether `s` is on a trail (natural ground, off bridges), so Scenery can dress it. */
    onTrail(s: number): boolean {
        return this.trail(this.indexAt(s))
    }

    /** ?trail: how far a trail's edge comes down by its foot (m): to 2 cm over the terrain's corridor. */
    private trailDrop(sample: TrackSample): number {
        return Math.max(0.02, sample.sink - 0.02)
    }

    /** ?trail: whether the road between sample `i` and the next is a trail (natural ground, off any bridge). */
    private trail(i: number): boolean {
        if (!this.trails) return false
        const a = this.samples[i]
        const b = this.samples[(i + 1) % this.samples.length]
        return !a.gap && !b.gap && !a.bridge && !b.bridge && (natural(a.surface) || natural(b.surface))
    }

    /** Whether the road between sample `i` and the next has relief (?relief): either end does. */
    private shaped(i: number): boolean {
        if (!this.reliefs) return false
        const has = (sample: TrackSample) => reliefWeights(sample.surface).some((v) => v > 0)
        const a = this.samples[i]
        const b = this.samples[(i + 1) % this.samples.length]
        return !a.gap && !b.gap && (has(a) || has(b))
    }

    /**
     * The middle of the road where it has relief (?relief): a grid every 0.5 m along and ~0.2 m
     * across, raised and dented by the relief's coarse shape (all but the washboard, which the
     * shader bumps in). Rows are shared along each run, the column count is the same for the whole
     * lap, and the relief fades to nothing at the berms, so it meets the flat road without a crack.
     * Physics doesn't see this mesh: the wheels read the same heights (reliefAt).
     */
    private buildRelief(bases: THREE.Color[]): void {
        const m = this.samples.length
        const ROWS = 3
        const inset = 0.32
        const columns = Math.ceil((Math.max(...this.samples.map((sample) => sample.width)) - 2 * inset) / 0.2)
        const positions: number[] = []
        const colors: number[] = []
        const cover: number[] = []
        const frame: number[] = []
        const weights: number[] = []
        const shapes: number[] = []
        const index: number[] = []
        const color = new THREE.Color()

        const row = (i: number, u: number): number => {
            const first = positions.length / 3
            const a = this.samples[i]
            const b = this.samples[(i + 1) % m]
            const s = a.distance + ((i + 1 === m ? this.length : b.distance) - a.distance) * u
            const half = a.width / 2 + (b.width / 2 - a.width / 2) * u
            const wa = reliefWeights(a.surface)
            const wb = reliefWeights(b.surface)
            const w = wa.map((v, k) => v + (wb[k] - v) * u)
            const ca = coverOf(a.surface)
            const cb = coverOf(b.surface)
            color.copy(bases[i]).lerp(bases[(i + 1) % m] ?? bases[i], u)
            for (let c = 0; c <= columns; c++) {
                const t = c / columns
                const la = (a.width / 2 - inset) * (2 * t - 1)
                const lb = (b.width / 2 - inset) * (2 * t - 1)
                const l = la + (lb - la) * u
                const p = this.point(a, la).lerp(this.point(b, lb), u)
                const fade = reliefFade(l, half)
                const wf = w.map((v) => v * fade) as ReliefWeights
                const shape = reliefShape(s, l, wf)
                positions.push(p.x, p.y + shape.height, p.z)
                shapes.push(shape.height, shape.sunk)
                colors.push(color.r, color.g, color.b)
                cover.push(...ca.map((v, k) => v + (cb[k] - v) * u))
                frame.push(s, l)
                weights.push(...wf)
            }
            return first
        }
        // (right × forward) = +Y: counter-clockwise seen from above, as the road's quads
        const stitch = (back: number, front: number) => {
            for (let c = 0; c < columns; c++) index.push(back + c, front + c + 1, front + c, back + c, back + c + 1, front + c + 1)
        }

        let open = -1
        for (let i = 0; i < m; i++) {
            if (!this.shaped(i)) {
                open = -1
                continue
            }
            for (let k = 0; k < ROWS; k++) {
                const next = row(i, k / ROWS)
                if (open >= 0) stitch(open, next)
                open = next
            }
            // Close the run where it ends (and at the lap's end: s runs on to `length` there)
            if (i + 1 === m || !this.shaped(i + 1)) {
                stitch(open, row(i, 1))
                open = -1
            }
        }
        if (!index.length) return

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
        geometry.setAttribute('cover', new THREE.Float32BufferAttribute(cover, 4))
        geometry.setAttribute('track', new THREE.Float32BufferAttribute(frame, 2))
        geometry.setAttribute('relief', new THREE.Float32BufferAttribute(weights, 4))
        geometry.setAttribute('shape', new THREE.Float32BufferAttribute(shapes, 2))
        geometry.setIndex(index)
        geometry.computeVertexNormals()
        const mesh = new THREE.Mesh(geometry, groundMaterial({ side: THREE.DoubleSide, relief: true }))
        mesh.name = 'relief'
        mesh.receiveShadow = true
        this.group.add(mesh)
    }

    /**
     * ?trail: the trail, one grid per run of natural road. Across: the road and the collider's
     * shoulders every ~0.2 m (as the relief's grid, with its ruts), then an apron of 12 columns a
     * side that eases down onto the terrain and tucks its last edge under it. Each vertex carries
     * the trail's colour and cover and the natural ground's under it (Terrain.colorAt / coverAt),
     * and trailMaterial decides per pixel which shows: past the trail's wandering edge, the ground.
     * A natural kicker is the same grid raised into an earth mound, in a mesh of its own that casts
     * a shadow, and the mound's collider is that mesh.
     */
    private buildTrail(terrain: Terrain, physics: Physics): void {
        const m = this.samples.length
        const bases = this.roadBases(this.seed)
        const INNER = Math.ceil((Math.max(...this.samples.map((sample) => sample.width)) + 0.9) / 0.2)
        const OUTER = 12
        const columns = INNER + 2 * OUTER
        /** How much of the road's own colour a trail keeps over the ground it crosses. */
        const keep: Record<SurfaceId, number> = { asphalt: 1, dirt: 0.6, sand: 0.4, mud: 0.9, snow: 0.35, ice: 0.7 }
        const dirt = coverOf('dirt')
        const trail = new Grid()
        const mound = new Grid()
        const ground = new THREE.Color()
        const own = new THREE.Color()
        const p = new THREE.Vector3()
        const q = new THREE.Vector3()
        const normal = new THREE.Vector3()

        const row = (grid: Grid, i: number, u: number): number => {
            const first = grid.count
            const a = this.samples[i]
            const b = this.samples[(i + 1) % m]
            const s = a.distance + ((i + 1 === m ? this.length : b.distance) - a.distance) * u
            const half = a.width / 2 + (b.width / 2 - a.width / 2) * u
            const quiet = 1 - this.calm(s)
            const wa = reliefWeights(a.surface)
            const wb = reliefWeights(b.surface)
            const w = wa.map((v, k) => (v + (wb[k] - v) * u) * quiet)
            const ca = coverOf(a.surface)
            const cb = coverOf(b.surface)
            const cover = ca.map((v, k) => v + (cb[k] - v) * u)
            const strength = keep[a.surface] + (keep[b.surface] - keep[a.surface]) * u
            const base = bases[i].clone().lerp(bases[(i + 1) % m], u)
            const lift = this.liftAt(s)
            const drop = this.trailDrop(a) + (this.trailDrop(b) - this.trailDrop(a)) * u
            // A mound's flanks run out as far as they need to reach the ground
            const extent = Math.max(APRON, lift > 0 ? KICKER_SHOULDER + (lift + 0.35) * FLANK_RUN * 1.3 + 0.8 : 0) - 0.45
            const across = (h: number, c: number) => {
                if (c < OUTER) return -(h + 0.45 + extent * Math.pow((OUTER - c) / OUTER, 1.5))
                if (c > OUTER + INNER) return h + 0.45 + extent * Math.pow((c - OUTER - INNER) / OUTER, 1.5)
                return (h + 0.45) * ((2 * (c - OUTER)) / INNER - 1)
            }
            for (let c = 0; c <= columns; c++) {
                const la = across(a.width / 2, c)
                const lb = across(b.width / 2, c)
                const l = la + (lb - la) * u
                p.copy(this.point(a, la)).lerp(q.copy(this.point(b, lb)), u)
                const road = p.y
                const d = Math.abs(l) - half
                const floor = terrain.heightAt(p.x, p.z)
                // The road plane over the collider's width, its sloped edge (as the collider), then onto the ground
                const foot = 0.45 + TRAIL_EDGE.run
                let y = road
                if (d > 0.45 && d <= foot) y = road - (drop * (d - 0.45)) / TRAIL_EDGE.run
                else if (d > foot) y = road - drop + (floor - 0.025 - (road - drop)) * smooth01(foot, foot + 0.5, d)
                let raised = 0
                if (lift > 0) {
                    // Flat deck to the shoulder, rolled over into a lumpy flank that wanders a little along
                    const run = FLANK_RUN * (1 + (valueNoise(s * 0.3, l < 0 ? 2.7 : 7.9, this.seed) - 0.5) * 0.6)
                    const x = d - KICKER_SHOULDER
                    const r = 1.1
                    const drop = x <= -r ? 0 : x >= r ? x / run : ((x + r) * (x + r)) / (4 * r * run)
                    const flank = smooth01(-0.3, 1.2, x) * Math.min(1, lift / 0.6)
                    // Gentle (±8 cm over ~3.5 m): steeper lumps stopped a slow car climbing out along the flank (ramp_bench)
                    const lumps = (valueNoise(s * 0.28, l * 0.28 + 4.1, this.seed + 5) - 0.5) * 0.16 * flank
                    // The hump rides on whichever is lower, the road or the ground beside it: on a crest
                    // its flanks follow the hill down (measured from the road they ended in a 1.7 m wall
                    // where the ground fell away), and in a cut they still run into the bank
                    const hump = smax(0, lift - drop + lumps, 0.25)
                    const top = smax(y, Math.min(y, road) + hump, 0.25)
                    raised = smooth01(0.02, 0.3, top - y)
                    y = top
                }
                // Past the edge's foot the mesh lies on the terrain and shades as it does; its last edge tucks under
                const blend = (c === 0 || c === columns ? 1 : smooth01(foot - 0.2, foot + 0.5, d)) * (1 - raised)
                if (c === 0 || c === columns) y = Math.min(y, floor - 0.12)
                grid.blend.push(blend)
                terrain.normalAt(p.x, p.z, normal)
                grid.terrainNormals.push(normal.x, normal.y, normal.z)
                const fade = reliefFade(l, half)
                const wf = w.map((v) => v * fade) as ReliefWeights
                const shape = wf.some((v) => v > 0) ? reliefShape(s, l, wf) : { height: 0, sunk: 0 }
                grid.positions.push(p.x, y + shape.height, p.z)
                grid.shapes.push(shape.height, shape.sunk)
                grid.weights.push(...wf)
                grid.frame.push(s, l)
                grid.edges.push(half)
                // The ground: the terrain's own, or the trail's earth heaped up on a mound's flanks
                terrain.colorAt(p.x, p.z, ground).lerp(base, raised * 0.8)
                const under = terrain.coverAt(p.x, p.z).map((v, k) => v + (dirt[k] - v) * raised)
                own.copy(ground).lerp(base, strength)
                grid.colors.push(own.r, own.g, own.b)
                grid.grounds.push(ground.r, ground.g, ground.b)
                grid.covers.push(...cover)
                grid.groundCovers.push(...under)
            }
            return first
        }
        // (right × forward) = +Y: counter-clockwise seen from above, as the road's quads
        const stitch = (grid: Grid, back: number, front: number) => {
            for (let c = 0; c < columns; c++) grid.index.push(back + c, front + c + 1, front + c, back + c, back + c + 1, front + c + 1)
        }
        const gridOf = (i: number): Grid | null => {
            if (!this.trail(i)) return null
            const a = this.samples[i].distance
            const b = i + 1 === m ? this.length : this.samples[i + 1].distance
            return this.onMound(a) || this.onMound(b) ? mound : trail
        }

        let open = -1
        let current: Grid | null = null
        for (let i = 0; i < m; i++) {
            const grid = gridOf(i)
            if (grid !== current) open = -1
            current = grid
            if (!grid) continue
            const rows = grid === mound ? 6 : 3
            for (let k = 0; k < rows; k++) {
                const next = row(grid, i, k / rows)
                if (open >= 0) stitch(grid, open, next)
                open = next
            }
            // Close the run where it ends, or where it turns into a mound (and at the lap's end)
            if (i + 1 === m || gridOf(i + 1) !== grid) {
                stitch(grid, open, row(grid, i, 1))
                open = -1
            }
        }

        const material = trailMaterial(this.marks, this.islands)
        for (const [grid, name] of [[trail, 'trail'], [mound, 'mound']] as const) {
            if (!grid.index.length) continue
            const mesh = new THREE.Mesh(grid.geometry(), material)
            mesh.name = name
            mesh.receiveShadow = true
            mesh.castShadow = grid === mound
            this.group.add(mesh)
        }
        if (mound.index.length) {
            physics.addTrimesh(new Float32Array(mound.positions), new Uint32Array(mound.index), this.mounds[0].surface)
            this.bedRocks(terrain)
        }
    }

    /** Rocks half-buried along a mound's flanks, where they come down to the ground (for Scenery). */
    private bedRocks(terrain: Terrain): void {
        let k = 0
        for (const mound of this.mounds) {
            for (let u = 0; u < mound.span; u += 1.1) {
                for (const side of [-1, 1]) {
                    const r = valueNoise(u * 0.9 + mound.from, side * 3.3, this.seed + 17)
                    if (r < 0.45) continue
                    const lift = mound.lift(u)
                    if (lift < 0.15) continue
                    const sample = this.samples[this.indexAt(mound.from + u)]
                    const out = sample.width / 2 + KICKER_SHOULDER + (lift + 0.1) * FLANK_RUN + (r - 0.45) * 2
                    const position = this.point(sample, side * out)
                    position.y = terrain.heightAt(position.x, position.z) - 0.08
                    this.dressing.push({ position, size: 0.22 + (r - 0.45) * 0.9, yaw: k++ * 2.39996 })
                }
            }
        }
    }

    /**
     * The road's relief under (x, z) (?relief, relief.ts): its height and world slope, in the
     * track's own frame, with the surface weights blended between samples as the road mesh blends
     * them. `state.reliefHint` keeps the last sample, so the search stays local.
     */
    reliefAt(x: number, z: number, state: { reliefHint: number }): ReliefSample | null {
        const m = this.samples.length
        let hit = state.reliefHint >= 0 ? this.nearestLocal(x, z, state.reliefHint) : null
        if (!hit || hit.distanceSq > 100) hit = this.nearest(x, z, 12)
        if (!hit) return null
        state.reliefHint = hit.index
        const sample = this.samples[hit.index]
        const other = this.samples[hit.along >= 0 ? (hit.index + 1) % m : (hit.index - 1 + m) % m]
        const spacing = Math.abs(other.distance - sample.distance + (Math.abs(other.distance - sample.distance) > this.length / 2 ? this.length : 0)) || 1
        const t = Math.min(1, Math.abs(hit.along) / spacing)
        const a = reliefWeights(sample.surface)
        const b = reliefWeights(other.surface)
        const l = hit.lateral
        let s = sample.distance + hit.along
        if (s < 0) s += this.length
        // No ruts on a natural kicker (?trail): its mound is smooth, as its mesh
        const fade = reliefFade(l, (sample.width + (other.width - sample.width) * t) / 2) * (this.mounds.length ? 1 - this.calm(s) : 1)
        const w = a.map((v, k) => (v + (b[k] - v) * t) * fade) as ReliefWeights
        if (!w[0] && !w[1] && !w[2] && !w[3]) return { height: 0, slopeX: 0, slopeZ: 0 }
        const e = 0.04
        const ds = (reliefHeight(s + e, l, w) - reliefHeight(s - e, l, w)) / (2 * e)
        const dl = (reliefHeight(s, l + e, w) - reliefHeight(s, l - e, w)) / (2 * e)
        const th = Math.hypot(sample.tangent.x, sample.tangent.z) || 1
        return {
            height: reliefHeight(s, l, w),
            slopeX: (sample.tangent.x / th) * ds + sample.right.x * dl,
            slopeZ: (sample.tangent.z / th) * ds + sample.right.z * dl,
        }
    }

    /** The lap's edges as two strips of tape stuck to whatever it runs over (`TrackDef.tape`); none where it's too narrow (a ruler shows its own) or the road is loose ground, which has no formal edge. */
    private buildTape(tape: string): void {
        const positions: number[] = []
        const m = this.samples.length
        const WIDTH = 0.5
        const bare = (sample: TrackSample) => sample.gap || sample.width < 8 || sample.surface !== 'asphalt'
        // A bend's edge in steps of half a metre: between samples, curved through their neighbours
        const STEPS = 3
        const edge = (i: number, side: number, inset: number) => {
            const sample = this.samples[(i + m) % m]
            return this.point(sample, side * (sample.width / 2 - inset), 0.025)
        }
        const curve = new THREE.CatmullRomCurve3()
        for (let i = 0; i < m; i++) {
            const around = [-1, 0, 1, 2].map((k) => this.samples[(i + k + m) % m])
            if (bare(around[1]) || bare(around[2])) continue
            for (const side of [-1, 1]) {
                const line = (inset: number) => {
                    const ends = [edge(i, side, inset), edge(i + 1, side, inset)]
                    // Beside a gap or a step there's no neighbour to curve through
                    if (around.some((sample) => bare(sample)) || Math.abs(around[1].curvature) < 1 / 200) return [0, 1, 2, 3].map((k) => ends[0].clone().lerp(ends[1], k / STEPS))
                    curve.points = [edge(i - 1, side, inset), ...ends, edge(i + 2, side, inset)]
                    return [0, 1, 2, 3].map((k) => curve.getPoint((1 + k / STEPS) / 3))
                }
                const inner = line(WIDTH)
                const outer = line(0)
                for (let k = 0; k < STEPS; k++) {
                    const quad = [inner[k], outer[k], outer[k + 1], inner[k + 1]]
                    for (const q of side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) positions.push(quad[q].x, quad[q].y, quad[q].z)
                }
            }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.computeVertexNormals()
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: tape, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }))
        mesh.name = 'tape'
        mesh.receiveShadow = true
        this.group.add(mesh)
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
     * A box painted for each grid slot, open to the rear like a race grid's: a bar across the
     * slot just ahead of the car's nose, and a short leg back down each side past the front wheels.
     */
    private buildGrid(): void {
        const positions: number[] = []
        const colors: number[] = []
        const white = new THREE.Color('#f4f1ea')
        // Slot box, car space (m): half its width, the bar's front and back edges, the legs' ends
        const half = 1.5
        const bar = [3, 2.75]
        const leg = { width: 0.15, back: 0.9 }
        const paint = (distance: number, l0: number, l1: number, a0: number, a1: number) => {
            const quad = [this.roadPoint(distance + a0, l0), this.roadPoint(distance + a1, l0), this.roadPoint(distance + a1, l1), this.roadPoint(distance + a0, l1)]
            for (const k of [0, 2, 1, 0, 3, 2]) {
                positions.push(quad[k].x, quad[k].y, quad[k].z)
                colors.push(white.r, white.g, white.b)
            }
        }
        for (let slot = 0; slot < GRID_SLOTS; slot++) {
            const { distance, lateral } = this.gridSlot(slot)
            paint(distance, lateral - half, lateral + half, bar[1], bar[0])
            paint(distance, lateral - half, lateral - half + leg.width, leg.back, bar[1])
            paint(distance, lateral + half - leg.width, lateral + half, leg.back, bar[1])
        }
        this.group.add(this.mesh(positions, colors, 'grid'))
    }

    /** A point on the road surface (just above it), between samples: `distance` along, `lateral` right. */
    private roadPoint(distance: number, lateral: number): THREE.Vector3 {
        const m = this.samples.length
        const at = (((distance / this.spacing) % m) + m) % m
        const i = Math.floor(at)
        return this.point(this.samples[i], lateral, 0.02).lerp(this.point(this.samples[(i + 1) % m], lateral, 0.02), at - i)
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
            if (this.mound(first, last, lip, down, profile)) continue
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
     * ?trail: a kicker out on natural ground becomes an earth mound: the same profile with its toe,
     * lip and landing rounded over ~1.6 m, the deck running out past the road and rolling over into
     * flanks that come down to the ground. buildTrail raises the trail's mesh into it and gives it
     * its collider. One next to a bridge or a gap, or on the tarmac, stays a built ramp.
     */
    private mound(first: number, last: number, lip: number, down: number, profile: (s: number) => number): boolean {
        const m = this.samples.length
        const surface = this.samples[(lip + m) % m].surface
        if (!this.trails || !natural(surface) || down <= 0) return false
        const railed = this.railLine()
        for (let i = first - 3; i <= last + 3; i++) {
            const sample = this.samples[(i + m) % m]
            if (sample.gap || sample.bridge || railed.has((i + m) % m)) return false
        }
        // u runs from one sample before the toe, so the rounding has room
        const ramp = (s: number) => Math.max(0, profile(s))
        const lift = (u: number) => {
            let sum = 0
            for (let k = -4; k <= 4; k++) sum += ramp(u - this.spacing + k * 0.2)
            return sum / 9
        }
        const from = this.samples[(first - 1 + m) % m].distance
        const span = (last - first + 2) * this.spacing
        this.mounds.push({ from, span, lift, surface })
        this.kickerSpans.push({ from, to: this.samples[(last + 1 + m) % m].distance })
        for (let i = first - 1; i <= last + 1; i++) {
            const index = (i + m) % m
            this.kickerLift.set(index, Math.max(lift((i - first + 1) * this.spacing), this.kickerLift.get(index) ?? 0))
        }
        return true
    }

    /** Where `s` falls on a mound: metres from its start, or −1 off them all. */
    private onMound(s: number): { mound: Mound; u: number } | null {
        for (const mound of this.mounds) {
            const u = (((s - mound.from) % this.length) + this.length) % this.length
            if (u <= mound.span) return { mound, u }
        }
        return null
    }

    /** How high the mounds lift the trail at `s` (m). */
    private liftAt(s: number): number {
        const on = this.onMound(s)
        return on ? on.mound.lift(on.u) : 0
    }

    /** 1 on a mound, fading out over 3 m either side: the trail has no ruts there. */
    private calm(s: number): number {
        let calm = 0
        for (const mound of this.mounds) {
            const u = (((s - mound.from) % this.length) + this.length) % this.length
            const d = u <= mound.span ? 0 : Math.min(u - mound.span, this.length - u)
            calm = Math.max(calm, 1 - smooth01(0, 3, d))
        }
        return calm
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
            // ?trail: off the tarmac the road's edge slopes down to the ground over 1.55 m (trailEdge)
            // instead of stopping 0.14 m above it, so a trail has no kerb, felt or seen
            const sloped = this.trails && natural(this.samples[start].surface)
            const row = sloped ? 5 : 3
            for (let k = 0; k < count; k++) {
                const sample = this.samples[(start + k) % m]
                const half = sample.width / 2 + 0.45
                const points: [number, number][] = sloped
                    ? [[-(half + TRAIL_EDGE.run), -this.trailDrop(sample)], [-half, 0], [0, 0], [half, 0], [half + TRAIL_EDGE.run, -this.trailDrop(sample)]]
                    : [[-half, 0], [0, 0], [half, 0]]
                for (const [lateral, dy] of points) {
                    const p = this.point(sample, lateral, dy)
                    vertices.push(p.x, p.y, p.z)
                }
                if (k > 0) {
                    const a = (k - 1) * row
                    const b = k * row
                    for (let c = 0; c < row - 1; c++) indices.push(a + c, b + c, b + c + 1, a + c, b + c + 1, a + c + 1)
                }
            }
            const collider = physics.addTrimesh(new Float32Array(vertices), new Uint32Array(indices), this.samples[start].surface)
            if (this.reliefs) physics.markRelief(collider)
        })
    }

    private mesh(positions: number[], colors: number[], name: string, castShadow = false, cover?: number[]): THREE.Mesh {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
        if (cover) geometry.setAttribute('cover', new THREE.Float32BufferAttribute(cover, 4))
        geometry.computeVertexNormals()
        const material = cover
            ? groundMaterial({ side: THREE.DoubleSide })
            : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide })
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

    if (def.profile) applyProfile(samples, def.profile.map(({ point, offset, y }) => ({ at: (((rebased[point] + offset) % length) + length) % length, y })), length)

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

/** Heights straight from `stops` (round the lap), each corner eased over one sample. */
function applyProfile(samples: TrackSample[], stops: { at: number; y: number }[], length: number): void {
    stops.sort((a, b) => a.at - b.at)
    const height = (d: number) => {
        const k = stops.findIndex((stop) => stop.at > d)
        const b = stops[k < 0 ? 0 : k]
        const a = stops[(k < 0 ? stops.length : k || stops.length) - 1]
        const span = (b.at - a.at + length) % length || length
        return a.y + ((b.y - a.y) * ((d - a.at + length) % length)) / span
    }
    const raw = samples.map((sample) => height(sample.distance))
    const m = samples.length
    samples.forEach((sample, i) => (sample.position.y = (raw[(i - 1 + m) % m] + 2 * raw[i] + raw[(i + 1) % m]) / 4))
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
