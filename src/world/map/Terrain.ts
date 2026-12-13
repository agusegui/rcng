// Terrain: one heightfield grid shared by physics (Rapier heightfield) and rendering
// (faceted, vertex-coloured mesh). The render mesh uses Rapier's triangle split — each
// cell is cut along the (x+1, z) → (x, z+1) diagonal, verified by raycast in-browser —
// so what you see is exactly what the wheels touch.
//
// Heights = natural ground (hills, mesas, rim, creek) blended into the track corridor.
// A per-vertex surface map (sand / dirt / mud …) is sampled by the wheels when they hit
// the terrain, so going off-road on sand really is slower than on hard-pan.

import * as THREE from 'three/webgpu'
import type { SurfaceId } from '../../data/surfaces'
import type { Physics } from '../../physics/Physics'
import { fbm, smoothstep, valueNoise } from '../noise'
import type { Track } from './Track'
import type { FlatPad, TerrainColor, TerrainDef, WaterwayDef } from './types'

const surfaceIndex: SurfaceId[] = ['asphalt', 'dirt', 'sand', 'mud', 'snow', 'ice']

/** The desert defaults; a map overrides any of them (`TerrainDef.palette`). */
const desert: Record<TerrainColor, string> = {
    sand: '#ddae76',
    sandShade: '#cf9a64',
    hardpan: '#c08a5b',
    rock: '#a65c3e',
    rockBand: '#ba6e47',
    mesaTop: '#c99061',
    mud: '#6d4a36',
    ice: '#cfe6ee',
    snow: '#eef2f6',
    basalt: '#4a3d39',
}

export class Terrain {
    private readonly palette: Record<TerrainColor, THREE.Color>
    readonly size: number
    readonly cells: number
    readonly cell: number
    readonly half: number
    /** (cells+1)², index iz + ix * (cells + 1) — Rapier's layout. */
    readonly heights: Float32Array
    readonly surfaces: Uint8Array
    /** 1 where the road decides the ground (shoulders); 0 for natural ground cover. */
    private readonly corridor: Uint8Array
    readonly mesh: THREE.Mesh
    /** Flat apron from the terrain's edge to the horizon, so the world has no visible border. */
    readonly skirt: THREE.Mesh
    /** Mean height of the terrain's outer edge. */
    readonly edgeHeight: number
    readonly water: THREE.Mesh | null = null

    constructor(private readonly def: TerrainDef, track: Track, private readonly seed: number, physics: Physics, pads: FlatPad[] = []) {
        this.palette = Object.fromEntries(
            Object.entries({ ...desert, ...def.palette }).map(([key, value]) => [key, new THREE.Color(value)]),
        ) as Record<TerrainColor, THREE.Color>
        this.size = def.size
        this.cells = def.cells
        this.cell = def.size / def.cells
        this.half = def.size / 2
        const n = this.cells + 1
        this.heights = new Float32Array(n * n)
        this.surfaces = new Uint8Array(n * n)

        const corridor = (this.corridor = new Uint8Array(n * n)) // 1 = road / shoulder
        for (let ix = 0; ix < n; ix++) {
            for (let iz = 0; iz < n; iz++) {
                const x = -this.half + ix * this.cell
                const z = -this.half + iz * this.cell
                const index = iz + ix * n
                let h = this.natural(x, z)

                const hit = track.nearest(x, z, 36)
                if (hit) {
                    const sample = track.samples[hit.index]
                    const natural = h
                    const half = sample.width / 2
                    const edge = Math.abs(hit.lateral) - half
                    const road = track.heightAt(hit, half + 0.45) - sample.sink
                    // Flat shoulder just under the road, then ease back to the natural ground.
                    // The shoulder is wider than a cell so no terrain facet pokes through the road edge.
                    const shoulder = 1.6
                    if (edge < shoulder) {
                        h = road
                    } else {
                        const fall = THREE.MathUtils.clamp(Math.abs(h - road) * 1.7, 6, 28)
                        h = THREE.MathUtils.lerp(road, h, smoothstep(shoulder, shoulder + fall, edge))
                    }
                    // Under a bridge the ground may drop away (the canyon it spans) but never rise into the deck
                    if (sample.bridge) h = Math.min(h, natural)
                    else if (edge < 2.5) {
                        corridor[index] = 1
                        this.surfaces[index] = surfaceIndex.indexOf(sample.surface === 'asphalt' ? 'dirt' : sample.surface)
                    }
                }
                // Level pads (the paddock tent): flat inside, eased back to the ground around
                for (const pad of pads) {
                    const d = Math.hypot(x - pad.x, z - pad.z)
                    if (d < pad.radius + pad.blend) h = THREE.MathUtils.lerp(pad.height, h, smoothstep(pad.radius, pad.radius + pad.blend, d))
                }
                this.heights[index] = h
            }
        }

        // Ground cover where the road doesn't decide it
        for (let ix = 0; ix < n; ix++) {
            for (let iz = 0; iz < n; iz++) {
                const index = iz + ix * n
                if (corridor[index]) continue
                const x = -this.half + ix * this.cell
                const z = -this.half + iz * this.cell
                this.surfaces[index] = surfaceIndex.indexOf(this.cover(x, z, this.heights[index], this.slope(ix, iz)))
            }
        }

        this.mesh = this.buildMesh()
        const { skirt, edgeHeight } = this.buildSkirt()
        this.skirt = skirt
        this.edgeHeight = edgeHeight
        physics.addHeightfield(this.cells, this.heights, this.size, (x, z) => this.surfaceAt(x, z))
        if (def.creek) this.water = this.buildWater(def.creek)
    }

    // ------------------------------------------------------------------ shape

    private natural(x: number, z: number): number {
        const def = this.def
        let h = def.hills.amplitude * fbm(x / def.hills.scale, z / def.hills.scale, this.seed, 4)

        // Mesas: wobbly cliffs, a flat top and a debris skirt
        let mesa = 0
        def.mesas.forEach((m, i) => {
            const d = Math.hypot(x - m.x, z - m.z)
            const wobble = 1 + 0.16 * fbm(x * 0.025, z * 0.025, this.seed + 31 * (i + 1), 3)
            const edge = d - m.radius * wobble
            const top = smoothstep(9, -1, edge)
            const terrace = smoothstep(4, 1, edge) * 0.12
            const skirt = smoothstep(m.radius * 0.7, 0, edge) * 0.22
            mesa = Math.max(mesa, m.height * Math.max(top * (0.88 + terrace), skirt))
        })
        h += mesa

        for (const mound of def.mounds) {
            const d = Math.hypot(x - mound.x, z - mound.z)
            if (d < mound.radius) h += mound.height * (0.5 + 0.5 * Math.cos((Math.PI * d) / mound.radius))
        }

        // Craters: a flat floor, a steep inner wall up to a raised rim, a gentle outer apron
        for (const crater of def.craters ?? []) {
            const t = Math.hypot(x - crater.x, z - crater.z) / crater.radius
            if (t < 1) h += THREE.MathUtils.lerp(-crater.depth, crater.rim, smoothstep(0.35, 1, t) ** 1.6)
            else if (t < 1.8) h += crater.rim * (1 - smoothstep(1, 1.8, t))
        }

        // Dunes: parallel ridges, a long windward slope and a short steep lee face
        def.dunes?.forEach((field, i) => {
            const d = Math.hypot(x - field.x, z - field.z)
            if (d > field.radius) return
            const a = THREE.MathUtils.degToRad(field.direction)
            const along = (x * Math.cos(a) + z * Math.sin(a)) / field.wavelength + 0.35 * fbm(x * 0.02, z * 0.02, this.seed + 71 + i, 2)
            const p = along - Math.floor(along)
            const profile = p < 0.75 ? smoothstep(0, 0.75, p) : 1 - smoothstep(0.75, 1, p)
            h += field.height * profile * smoothstep(field.radius, field.radius * 0.45, d)
        })

        // Frozen lakes: levelled inside a wobbly shore, eased back outside it
        def.lakes?.forEach((lake, i) => {
            const shore = this.shore(x, z, lake.radius, 61 + i)
            const d = Math.hypot(x - lake.x, z - lake.z)
            if (d < shore + 10) h = THREE.MathUtils.lerp(lake.level, h, smoothstep(shore, shore + 10, d))
        })

        // Canyons: steep walls down to a narrow floor that ramps back up at both open ends
        for (const canyon of def.canyons ?? []) {
            const { distance, along } = polylineHit(x, z, canyon.points)
            const taper = canyon.taper ?? 0.22
            const ends = smoothstep(0, taper, along) * smoothstep(1, 1 - taper, along)
            const floor = canyon.width / 2 - 0.5
            h -= canyon.depth * ends * (1 - smoothstep(floor, floor + (canyon.wall ?? 3), distance))
        }

        // Rim: the play area sits in a bowl
        const extent = Math.max(Math.abs(x), Math.abs(z))
        const rim = smoothstep(def.rim.start, this.half, extent)
        h += def.rim.height * rim ** 1.4 * (0.7 + 0.6 * valueNoise(x * 0.02, z * 0.02, this.seed + 7))

        // Creek and pond
        if (def.creek) {
            const c = def.creek
            const d = distanceToPolyline(x, z, c.points)
            let carve = c.depth * (1 - smoothstep(c.width / 2 - 1, c.width / 2 + 6, d))
            if (c.pond) {
                const dp = Math.hypot(x - c.pond.x, z - c.pond.z)
                carve = Math.max(carve, c.pond.depth * (1 - smoothstep(c.pond.radius - 2, c.pond.radius + 7, dp)))
            }
            h -= carve
        }
        return h
    }

    /** A lake's shoreline radius at (x, z): wobbly, so it doesn't read as a circle. */
    private shore(x: number, z: number, radius: number, salt: number): number {
        return radius * (1 + 0.14 * fbm(x * 0.03, z * 0.03, this.seed + salt, 2))
    }

    /** The ground-cover zone (lake or zone) a point falls in, if any. */
    private zoneAt(x: number, z: number): SurfaceId | null {
        const blend = this.zoneBlend(x, z)
        return blend && blend.weight >= 0.5 ? blend.surface : null
    }

    /**
     * How much a zone's colour covers (x, z): a lake's shore is crisp (~1 m), a zone fades over
     * ~10 m so its edge doesn't show the grid's cells. Its surface applies where weight ≥ 0.5.
     */
    private zoneBlend(x: number, z: number): { surface: SurfaceId; weight: number; lake: boolean } | null {
        const def = this.def
        for (const [i, lake] of (def.lakes ?? []).entries()) {
            const edge = this.shore(x, z, lake.radius, 61 + i) - Math.hypot(x - lake.x, z - lake.z)
            if (edge > -1) return { surface: lake.surface, weight: smoothstep(-1, 1, edge), lake: true }
        }
        for (const zone of def.zones ?? []) {
            const wobble = 1 + 0.18 * fbm(x * 0.04, z * 0.04, this.seed + 83, 2)
            const edge = zone.radius * wobble - Math.hypot(x - zone.x, z - zone.z)
            if (edge > -5) return { surface: zone.surface, weight: smoothstep(-5, 5, edge), lake: false }
        }
        return null
    }

    /** In a zone's fading edge (not a lake's crisp shore): coloured by the blend, not by its cell. */
    private zoneEdge(x: number, z: number): boolean {
        const blend = this.zoneBlend(x, z)
        return !!blend && !blend.lake && blend.weight < 0.999
    }

    private cover(x: number, z: number, h: number, slope: number): SurfaceId {
        const def = this.def
        const zone = this.zoneAt(x, z)
        if (zone) return zone
        if (def.creek) {
            const c = def.creek
            const d = distanceToPolyline(x, z, c.points)
            const nearPond = c.pond ? Math.hypot(x - c.pond.x, z - c.pond.z) < c.pond.radius + 4 : false
            if (d < c.width / 2 + 3 || nearPond || h < c.level + 0.3) return 'mud'
        }
        if (slope > 0.85) return 'dirt'
        if (this.patchNoise(x, z) < def.ground.patchAmount) return def.ground.patches
        return def.ground.base
    }

    /** Ground-cover patches: fractal noise on a rotated domain (plain value noise reads as squares). */
    private patchNoise(x: number, z: number): number {
        const u = x * 0.8 - z * 0.6
        const v = x * 0.6 + z * 0.8
        return fbm(u * 0.03, v * 0.03, this.seed + 101, 3) * 0.5 + 0.5
    }

    private slope(ix: number, iz: number): number {
        const n = this.cells + 1
        const h = (i: number, j: number) => this.heights[Math.min(Math.max(j, 0), n - 1) + Math.min(Math.max(i, 0), n - 1) * n]
        const dx = (h(ix + 1, iz) - h(ix - 1, iz)) / (2 * this.cell)
        const dz = (h(ix, iz + 1) - h(ix, iz - 1)) / (2 * this.cell)
        return Math.hypot(dx, dz)
    }

    // ------------------------------------------------------------------ queries

    private vertexHeight(ix: number, iz: number): number {
        const n = this.cells + 1
        return this.heights[Math.min(Math.max(iz, 0), n - 1) + Math.min(Math.max(ix, 0), n - 1) * n]
    }

    /** Height on the same triangles Rapier uses (diagonal from (x1,z0) to (x0,z1)). */
    heightAt(x: number, z: number): number {
        const gx = (x + this.half) / this.cell
        const gz = (z + this.half) / this.cell
        const ix = Math.min(Math.max(Math.floor(gx), 0), this.cells - 1)
        const iz = Math.min(Math.max(Math.floor(gz), 0), this.cells - 1)
        const fx = Math.min(Math.max(gx - ix, 0), 1)
        const fz = Math.min(Math.max(gz - iz, 0), 1)
        const h00 = this.vertexHeight(ix, iz)
        const h10 = this.vertexHeight(ix, iz + 1)
        const h01 = this.vertexHeight(ix + 1, iz)
        const h11 = this.vertexHeight(ix + 1, iz + 1)
        return fx + fz < 1
            ? h00 + (h01 - h00) * fx + (h10 - h00) * fz
            : h11 + (h10 - h11) * (1 - fx) + (h01 - h11) * (1 - fz)
    }

    surfaceAt(x: number, z: number): SurfaceId {
        const n = this.cells + 1
        const ix = Math.min(Math.max(Math.round((x + this.half) / this.cell), 0), n - 1)
        const iz = Math.min(Math.max(Math.round((z + this.half) / this.cell), 0), n - 1)
        return surfaceIndex[this.surfaces[iz + ix * n]]
    }

    slopeAt(x: number, z: number): number {
        const ix = Math.round((x + this.half) / this.cell)
        const iz = Math.round((z + this.half) / this.cell)
        return this.slope(ix, iz)
    }

    // ------------------------------------------------------------------ meshes

    private buildMesh(): THREE.Mesh {
        const cells = this.cells
        const n = cells + 1
        const positions = new Float32Array(cells * cells * 18)
        const colors = new Float32Array(cells * cells * 18)
        const color = new THREE.Color()
        let o = 0

        const vertex = (ix: number, iz: number) => [-this.half + ix * this.cell, this.heights[iz + ix * n], -this.half + iz * this.cell]
        const triangle = (a: number[], b: number[], c: number[], ix: number, iz: number, salt: number) => {
            this.colorFor(a, b, c, ix, iz, salt, color)
            for (const p of [a, b, c]) {
                positions[o] = p[0]
                positions[o + 1] = p[1]
                positions[o + 2] = p[2]
                colors[o] = color.r
                colors[o + 1] = color.g
                colors[o + 2] = color.b
                o += 3
            }
        }

        for (let ix = 0; ix < cells; ix++) {
            for (let iz = 0; iz < cells; iz++) {
                const p00 = vertex(ix, iz)
                const p10 = vertex(ix, iz + 1)
                const p01 = vertex(ix + 1, iz)
                const p11 = vertex(ix + 1, iz + 1)
                triangle(p00, p10, p01, ix, iz, 0)
                triangle(p11, p01, p10, ix, iz, 1)
            }
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        geometry.computeVertexNormals()
        geometry.computeBoundingSphere()
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }))
        mesh.name = 'terrain'
        mesh.receiveShadow = true
        return mesh
    }

    private buildSkirt(): { skirt: THREE.Mesh; edgeHeight: number } {
        const cells = this.cells
        // Perimeter vertices, walked around the square
        const ring: [number, number][] = []
        for (let i = 0; i < cells; i++) ring.push([i, 0])
        for (let i = 0; i < cells; i++) ring.push([cells, i])
        for (let i = cells; i > 0; i--) ring.push([i, cells])
        for (let i = cells; i > 0; i--) ring.push([0, i])
        const edge = ring.map(([ix, iz]) => new THREE.Vector3(-this.half + ix * this.cell, this.vertexHeight(ix, iz), -this.half + iz * this.cell))
        const edgeHeight = edge.reduce((sum, p) => sum + p.y, 0) / edge.length
        const far = 3000
        const positions: number[] = []
        for (let i = 0; i < edge.length; i++) {
            const a = edge[i]
            const b = edge[(i + 1) % edge.length]
            const scaleA = far / Math.max(Math.abs(a.x), Math.abs(a.z))
            const scaleB = far / Math.max(Math.abs(b.x), Math.abs(b.z))
            const a2 = new THREE.Vector3(a.x * scaleA, edgeHeight - 1, a.z * scaleA)
            const b2 = new THREE.Vector3(b.x * scaleB, edgeHeight - 1, b.z * scaleB)
            for (const p of [a, b2, b, a, a2, b2]) positions.push(p.x, p.y, p.z)
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.computeVertexNormals()
        const skirt = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: this.palette.sandShade, roughness: 1, side: THREE.DoubleSide }))
        skirt.name = 'terrainSkirt'
        skirt.receiveShadow = false
        return { skirt, edgeHeight }
    }

    private colorFor(a: number[], b: number[], c: number[], ix: number, iz: number, salt: number, out: THREE.Color): void {
        const n = this.cells + 1
        const surface = surfaceIndex[this.surfaces[iz + ix * n]]
        const y = (a[1] + b[1] + c[1]) / 3
        // Face slope from the triangle normal
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
        const nx = uy * vz - uz * vy
        const ny = uz * vx - ux * vz
        const nz = ux * vy - uy * vx
        const steep = 1 - Math.abs(ny) / Math.hypot(nx, ny, nz)

        const palette = this.palette
        const x = (a[0] + b[0] + c[0]) / 3
        const z = (a[2] + b[2] + c[2]) / 3
        if (steep > 0.32) {
            out.copy(Math.floor(y / 2.4) % 2 ? palette.rock : palette.rockBand)
        } else if ((surface === 'mud' || surface === 'ice' || surface === 'snow') && !this.zoneEdge(x, z)) {
            // Flat cover; a zone's edge falls through to the natural cover, faded into the zone
            out.copy(this.surfaceColor(surface))
        } else if (y > 9 && steep < 0.12) {
            out.copy(palette.mesaTop)
        } else if (this.corridor[iz + ix * n]) {
            out.copy(surface === 'sand' ? palette.sand : palette.hardpan)
            if (steep > 0.18) out.lerp(palette.rock, 0.5)
        } else {
            // Natural cover: blend base → patches per triangle from the same noise the
            // surface map thresholds, so patches have soft edges instead of cell squares
            const ground = this.def.ground
            const base = this.surfaceColor(ground.base)
            out.copy(base).lerp(ground.base === 'sand' ? palette.sandShade : base.clone().multiplyScalar(0.92), valueNoise(x * 0.08, z * 0.08, this.seed + 5))
            if (ground.patches !== ground.base) {
                const patch = this.patchNoise(x, z)
                const amount = smoothstep(ground.patchAmount + 0.05, ground.patchAmount - 0.05, patch)
                out.lerp(this.surfaceColor(ground.patches), amount)
            }
            if (steep > 0.15) out.lerp(ground.base === 'dirt' ? palette.rock : palette.hardpan, 0.45)
            // Zones (dune fields, lakes) over the natural cover, faded at their edges
            const zone = this.zoneBlend(x, z)
            if (zone) {
                const tone = this.surfaceColor(zone.surface).clone()
                if (zone.surface === 'sand') tone.lerp(palette.sandShade, valueNoise(x * 0.08, z * 0.08, this.seed + 5) * 0.6)
                if (steep > 0.15) tone.lerp(palette.rock, 0.3)
                out.lerp(tone, zone.weight)
            }
        }
        // Per-facet grain keeps the low-poly look alive
        const grain = 1 + (hashCell(ix, iz, salt, this.seed) - 0.5) * 0.07
        out.multiplyScalar(grain)
    }

    /** The flat colour a ground cover reads as. */
    private surfaceColor(surface: SurfaceId): THREE.Color {
        const palette = this.palette
        switch (surface) {
            case 'sand':
                return palette.sand
            case 'dirt':
                return palette.hardpan
            case 'mud':
                return palette.mud
            case 'ice':
                return palette.ice
            case 'snow':
                return palette.snow
            case 'asphalt':
                return palette.basalt
        }
    }

    private buildWater(creek: WaterwayDef): THREE.Mesh {
        const positions: number[] = []
        const points = densify(creek.points, 3)
        const half = creek.width / 2 + 5
        for (let i = 0; i < points.length - 1; i++) {
            const [x0, z0] = points[i]
            const [x1, z1] = points[i + 1]
            const dx = x1 - x0
            const dz = z1 - z0
            const len = Math.hypot(dx, dz) || 1
            const rx = (-dz / len) * half
            const rz = (dx / len) * half
            const a = [x0 - rx, z0 - rz], b = [x0 + rx, z0 + rz], c = [x1 + rx, z1 + rz], d = [x1 - rx, z1 - rz]
            for (const p of [a, b, c, a, c, d]) positions.push(p[0], creek.level, p[1])
        }
        const ribbon = new THREE.BufferGeometry()
        ribbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        const group = new THREE.Group()
        const material = new THREE.MeshStandardMaterial({
            color: '#4e8a86',
            roughness: 0.1,
            metalness: 0.05,
            transparent: true,
            opacity: 0.78,
            side: THREE.DoubleSide,
        })
        const mesh = new THREE.Mesh(ribbon, material)
        mesh.name = 'water'
        ribbon.computeVertexNormals()
        if (creek.pond) {
            const pond = new THREE.Mesh(new THREE.CircleGeometry(creek.pond.radius + 6, 28), material)
            pond.rotation.x = -Math.PI / 2
            pond.position.set(creek.pond.x, creek.level, creek.pond.z)
            group.add(pond)
        }
        mesh.add(group)
        mesh.renderOrder = 1
        return mesh
    }
}

function hashCell(ix: number, iz: number, salt: number, seed: number): number {
    let h = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(salt + seed, 83492791)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function distanceToPolyline(x: number, z: number, points: [number, number][]): number {
    let best = Infinity
    for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i]
        const [bx, bz] = points[i + 1]
        const dx = bx - ax
        const dz = bz - az
        const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1)
        best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)))
    }
    return best
}

/** Distance from (x, z) to a polyline, and where along it (0..1) the nearest point lies. */
function polylineHit(x: number, z: number, points: [number, number][]): { distance: number; along: number } {
    let best = Infinity
    let bestAlong = 0
    let total = 0
    const lengths: number[] = []
    for (let i = 0; i < points.length - 1; i++) lengths.push(Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]))
    const length = lengths.reduce((sum, l) => sum + l, 0) || 1
    for (let i = 0; i < points.length - 1; i++) {
        const [x0, z0] = points[i]
        const [x1, z1] = points[i + 1]
        const dx = x1 - x0
        const dz = z1 - z0
        const t = THREE.MathUtils.clamp(((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1), 0, 1)
        const d = Math.hypot(x - (x0 + dx * t), z - (z0 + dz * t))
        if (d < best) {
            best = d
            bestAlong = (total + lengths[i] * t) / length
        }
        total += lengths[i]
    }
    return { distance: best, along: bestAlong }
}

function densify(points: [number, number][], step: number): [number, number][] {
    const out: [number, number][] = []
    for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i]
        const [bx, bz] = points[i + 1]
        const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step))
        for (let k = 0; k < count; k++) out.push([ax + ((bx - ax) * k) / count, az + ((bz - az) * k) / count])
    }
    out.push(points[points.length - 1])
    return out
}
