// Exhaust and boost plumbing, run between the engine parts' own ports at fit time.
//
// Each part in /models/engines/<car>.glb carries its ports as glTF extras (userData.rcng, a
// JSON string in engine space; art/engines/build_engines.py):
//   block   ports per bank + the bank's outward direction, collector and floor drop; the
//           waypoints of the turbo feed, of the turbo's downpipe and of the charge pipe
//   intake  inlet (where the charge pipe lands)
//   turbo   inlet (turbine flange), exhaust (turbine outlet), charge (compressor outlet)
// So a header runs from every port to its bank's collector; bank 0's collector feeds the
// turbine (under a blower it drops straight through the floor instead, like every other
// bank); the turbine's outlet turns down through the floor; the compressor's outlet
// curls over to the intake. At the tail, tips styled by the turbo sit on the car's own
// pipe ends (vehicles.ts `exhaust`). Everything here is merged into one palette-textured mesh.

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { TurboId } from '../data/parts'
import type { VehicleSpec } from '../data/vehicles'

export type Point = [number, number, number]

export interface BlockPorts {
    ports: Point[][]
    dirs: Point[]
    collectors: Point[]
    drops: Point[]
    feed: Point[]
    down: Point[]
    downDrop: Point
    via: Point[]
}

export interface TurboPorts {
    inlet?: Point
    exhaust?: Point
    charge?: Point
    /** Present on a Roots blower: no turbine, no charge pipe. */
    blower?: number[]
}

/** Parts palette cells (art/palette/build_palette.py PARTS_ORDER). */
const cells = ['block', 'iron', 'alu', 'aluDark', 'chrome', 'black', 'cream', 'tan', 'olive', 'red', 'redDark', 'gold', 'goldDark', 'blue', 'hose', 'copper', 'paint', 'orange'] as const
export type Cell = (typeof cells)[number]

/** glTF UVs: v runs top-down, so cell row r sits at 1 − (r + 0.5) / 8. */
function cellUv(cell: Cell): [number, number] {
    const i = cells.indexOf(cell)
    return [((i % 8) + 0.5) / 8, 1 - (Math.floor(i / 8) + 0.5) / 8]
}

function paintUv(geometry: THREE.BufferGeometry, cell: Cell): THREE.BufferGeometry {
    const [u, v] = cellUv(cell)
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v)
    return geometry
}

/** A part's extras, parsed (null when it has none or they don't parse). */
export function readPorts<T>(object: THREE.Object3D | null | undefined): T | null {
    const raw = object?.userData?.rcng
    if (typeof raw !== 'string') return null
    try {
        return JSON.parse(raw) as T
    } catch {
        return null
    }
}

const vec = (p: Point) => new THREE.Vector3(p[0], p[1], p[2])

/** Low-poly: a ring every 4 cm of pipe, 6 sides (8 for the fat downpipe and charge pipe). */
function tube(points: THREE.Vector3[], radius: number, cell: Cell, sides = 6): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal')
    const segments = Math.max(3, Math.min(18, Math.round(curve.getLength() / 0.04)))
    return paintUv(new THREE.TubeGeometry(curve, segments, radius, sides, false), cell)
}

/** Out of the port along its direction, then a sweep down to the collector. */
function header(port: Point, dir: Point, collector: Point): THREE.Vector3[] {
    const p = vec(port)
    const d = vec(dir).normalize()
    const c = vec(collector)
    const out = p.clone().addScaledVector(d, 0.035)
    const sweep = p.clone().addScaledVector(d, 0.085).lerp(c, 0.35)
    return [p, out, sweep, c]
}

export interface PlumbingStyle {
    header: Cell
    /** Bores (m): each header; the collector pipes (turbo feed, floor drops); the downpipe. */
    radius: number
    feed: number
    down: number
    pipe: Cell
    charge: Cell
}

/**
 * Per car: the family's header finish and bores. Anti-lag wraps its headers in gold foil. The
 * Safari's are slim: its feed and downpipe squeeze down 4 cm pockets between the barrels and
 * the firewall.
 */
export const plumbingStyles: Record<string, PlumbingStyle> = {
    buggy01: { header: 'copper', radius: 0.017, feed: 0.025, down: 0.029, pipe: 'aluDark', charge: 'alu' },
    safari02: { header: 'alu', radius: 0.014, feed: 0.015, down: 0.016, pipe: 'aluDark', charge: 'alu' },
    wedge03: { header: 'alu', radius: 0.022, feed: 0.033, down: 0.037, pipe: 'aluDark', charge: 'alu' },
    trail04: { header: 'aluDark', radius: 0.019, feed: 0.028, down: 0.032, pipe: 'iron', charge: 'alu' },
    hatch05: { header: 'alu', radius: 0.016, feed: 0.024, down: 0.028, pipe: 'aluDark', charge: 'alu' },
    ridge06: { header: 'aluDark', radius: 0.018, feed: 0.026, down: 0.03, pipe: 'iron', charge: 'alu' },
}

/** The bay's pipes, in engine space: headers, feed, downpipes, charge pipe. */
export function buildPlumbing(block: BlockPorts, turbo: TurboPorts | null, inlet: Point | null, turboId: TurboId, base: PlumbingStyle): THREE.BufferGeometry | null {
    const style = turboId === 'antilag' ? { ...base, header: 'goldDark' as Cell, charge: 'hose' as Cell } : base
    const turbine = turbo && !turbo.blower && turbo.inlet && turbo.exhaust ? turbo : null
    const r = style.radius
    const parts: THREE.BufferGeometry[] = []
    block.ports.forEach((bank, i) => {
        const collector = block.collectors[i]
        if (!collector) return
        for (const port of bank) parts.push(tube(header(port, block.dirs[i] ?? [0, -1, 0], collector), r, style.header))
        if (turbine && i === 0) parts.push(tube([collector, ...block.feed, turbine.inlet!].map(vec), style.feed, style.header))
        else if (block.drops[i]) parts.push(tube([collector, block.drops[i]].map(vec), style.feed, style.pipe))
    })
    if (turbine) {
        parts.push(tube([turbine.exhaust!, ...block.down, block.downDrop].map(vec), style.down, style.pipe, 8))
        if (turbine.charge && inlet) parts.push(tube([turbine.charge, ...block.via, inlet].map(vec), 0.024, style.charge, 8))
    }
    if (!parts.length) return null
    const merged = mergeGeometries(parts)
    for (const part of parts) part.dispose()
    return merged
}

/** A sleeve along −x (the tail): `from` → `to` metres behind the pipe end, radii at each end. */
function sleeve(end: THREE.Vector3, from: number, to: number, r0: number, r1: number, cell: Cell, open: boolean): THREE.BufferGeometry {
    const geometry = new THREE.CylinderGeometry(r1, r0, to - from, 12, 1, open)
    geometry.rotateZ(Math.PI / 2) // +y (r1, the far end) → −x
    geometry.translate(end.x - (from + to) / 2, end.y, end.z)
    return paintUv(geometry, cell)
}

/** The tail tips (chassis space): every turbo brings its own. */
export function buildTips(exhaust: NonNullable<VehicleSpec['exhaust']>, turboId: TurboId): THREE.BufferGeometry | null {
    const r = exhaust.radius
    const parts: THREE.BufferGeometry[] = []
    for (const point of exhaust.tips) {
        const end = vec(point)
        if (exhaust.pipe) parts.push(sleeve(end, -exhaust.pipe, 0, r, r, 'aluDark', false))
        parts.push(sleeve(end, -0.01, 0.006, r * 0.8, r * 0.8, 'black', false)) // the dark bore
        switch (turboId) {
            case 'blower':
                parts.push(sleeve(end, -0.07, 0.012, r * 1.25, r * 1.25, 'chrome', true))
                break
            case 'twin':
                parts.push(sleeve(end, -0.08, 0.02, r * 1.45, r * 1.45, 'chrome', true))
                parts.push(sleeve(end, -0.02, 0.01, r * 1.12, r * 1.12, 'alu', true))
                break
            case 'single':
                parts.push(sleeve(end, -0.1, 0.035, r * 1.2, r * 2, 'iron', true))
                break
            case 'antilag':
                parts.push(sleeve(end, -0.08, 0.02, r * 1.3, r * 1.55, 'blue', true))
                parts.push(sleeve(end, -0.09, -0.07, r * 1.4, r * 1.4, 'goldDark', false))
                break
        }
    }
    if (!parts.length) return null
    const merged = mergeGeometries(parts)
    for (const part of parts) part.dispose()
    return merged
}
