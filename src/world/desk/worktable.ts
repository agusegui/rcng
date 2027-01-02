// The second desk, mid-job: the off-road half of the lap, made only of what lies on a worktable. Brown
// paper off the roll is the dirt road, its edges drawn in marker; a ridged sheet of packing foam is the
// whoops; pencils side by side are the log crossing; an open photo book is the hill, with its gutter to
// clear. What's loose (crumpled paper, sharpenings) is in loose.ts.

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Bench } from './bench'
import { bar, blob, finish, lie, on, plate } from './parts'
import * as draw from './textures'
import { RED } from './textures'
import { CM, type TableDef } from './types'

const { texture: sample, uv } = THREE.TSL
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
type Shade = ReturnType<typeof THREE.TSL.float>

/** The brown paper's thickness, as far as a car is concerned. */
export const KRAFT = 0.03
/** A pencil, flat to flat, and corner to corner (how far apart they lie side by side). */
const PENCIL = 1.05
const PITCH = PENCIL / Math.cos(Math.PI / 6)

export function worktable(bench: Bench, def: TableDef, shade: Shade, pencil: (frame: THREE.Matrix4, color: string) => void): THREE.BufferGeometry[] {
    kraft(bench, def, shade)
    foam(bench, def)
    raft(bench, def, pencil)
    coffee(bench, def)
    sharpener(bench, def)
    return spread(bench, def)
}

/** The road's own heights between two distances, `half` m either side of its middle, and the walls under its edges down to `base`. */
function strip(bench: Bench, from: number, to: number, half: number, base: number): { top: THREE.BufferGeometry; walls: THREE.BufferGeometry; rows: THREE.Vector3[] } {
    const { track } = bench
    const m = track.samples.length
    const first = track.indexAt(from)
    const count = (track.indexAt(to) - first + m) % m
    const rows = Array.from({ length: count + 1 }, (_, k) => track.samples[(first + k) % m])
    const middles = rows.map((row) => row.position.clone().setY(row.position.y - 0.02))
    const side = (k: number, s: number) => middles[k].clone().addScaledVector(rows[k].right, s * half)
    const top = new THREE.BufferGeometry()
    top.setAttribute('position', new THREE.Float32BufferAttribute(middles.flatMap((_, k) => [...side(k, -1).toArray(), ...side(k, 1).toArray()]), 3))
    top.setIndex(Array.from({ length: count }, (_, k) => [k * 2, k * 2 + 1, k * 2 + 3, k * 2, k * 2 + 3, k * 2 + 2]).flat())
    top.computeVertexNormals()
    const wall: number[] = []
    const quad = (a: THREE.Vector3, b: THREE.Vector3) => {
        const [c, d] = [b.clone().setY(base), a.clone().setY(base)]
        for (const p of [a, b, c, a, c, d]) wall.push(p.x, p.y, p.z)
    }
    for (let k = 0; k < count; k++) {
        quad(side(k, -1), side(k + 1, -1))
        quad(side(k + 1, 1), side(k, 1))
    }
    quad(side(0, 1), side(0, -1))
    quad(side(count, -1), side(count, 1))
    const walls = new THREE.BufferGeometry()
    walls.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3))
    walls.computeVertexNormals()
    return { top, walls, rows: middles }
}

/** Texture coordinates straight down from above, `tile` m to a repeat. */
function planar(geometry: THREE.BufferGeometry, place: (x: number, y: number, z: number) => [number, number]): THREE.BufferGeometry {
    const position = geometry.getAttribute('position')
    const at = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) at.set(place(position.getX(i), position.getY(i), position.getZ(i)), i * 2)
    geometry.setAttribute('uv', new THREE.BufferAttribute(at, 2))
    return geometry
}

function solidOf(bench: Bench, geometry: THREE.BufferGeometry, surface: 'dirt' | 'asphalt' | 'mud'): void {
    const position = geometry.getAttribute('position')
    const index = geometry.index ? new Uint32Array(geometry.index.array) : Uint32Array.from({ length: position.count }, (_, i) => i)
    bench.physics.addTrimesh(new Float32Array(position.array), index, surface)
}

/** Brown paper, run off its roll across the desk and taped down where it starts; the road is drawn on it. */
function kraft(bench: Bench, def: TableDef, shade: Shade): void {
    const { from, to, z, depth, roll: R } = def.kraft
    const [width, x] = [to - from, (from + to) / 2]
    const face = new THREE.PlaneGeometry(width, depth)
    face.rotateX(-Math.PI / 2)
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.86 })
    const paper = draw.kraft(bench.track, { x: from, z: z - depth / 2, width, depth }, def)
    material.colorNode = sample(paper, uv()).rgb.mul(shade)
    bench.mesh('kraft', face.translate(x, KRAFT, z), material)
    bench.physics.addFixedBox({ halfExtents: [width / 2, KRAFT / 2, depth / 2], position: { x, y: KRAFT / 2, z }, surface: 'dirt' })

    // What's left on the roll, and the card tube inside
    const frame = on(lie(to, KRAFT + R, z), 0, 0, 0, Math.PI / 2)
    bench.parts.add(new THREE.CylinderGeometry(R, R, depth, 64, 1, true), '#b3977a', finish.card, frame)
    for (const end of [-1, 1]) {
        for (let k = 0; k < 9; k++) {
            const ring = new THREE.RingGeometry(1.9 + ((R - 1.9) * k) / 9, 1.9 + ((R - 1.9) * (k + 1)) / 9, 48)
            bench.parts.add(ring, k % 2 ? '#9f8467' : '#b3977a', finish.card, on(lie(to, KRAFT + R, z), 0, 0, (end * depth) / 2, 0, end < 0 ? Math.PI : 0))
        }
        bench.parts.add(new THREE.CylinderGeometry(1.9, 1.9, 0.5, 32, 1, true), '#6d4e2e', finish.card, on(frame, 0, end * (depth / 2 - 0.25), 0))
        bench.parts.add(new THREE.CircleGeometry(1.6, 32), '#2c2017', finish.card, on(lie(to, KRAFT + R, z), 0, 0, end * (depth / 2 + 0.01), 0, end < 0 ? Math.PI : 0))
    }
    bench.physics.addFixedBox({ halfExtents: [R * 0.92, R, depth / 2], position: { x: to, y: R, z } })
    for (const at of [-0.47, -0.16, 0.06, 0.47]) bench.parts.add(plate(6.2, 3.6, 0.03, 0.03, 0.005, 1), '#e3d6b4', finish.paper, lie(from + 1.2, KRAFT + 0.005, z + at * depth, at * 9))
}

/** Packing foam, cut in ridges. */
function foam(bench: Bench, def: TableDef): void {
    const { top, walls } = strip(bench, bench.along(def.foam.from), bench.along(def.foam.to), def.foam.width / 2, KRAFT)
    solidOf(bench, top, 'dirt')
    solidOf(bench, walls, 'dirt')
    planar(top, (x, _, z) => [x / 5, z / 5])
    planar(walls, (x, y, z) => [(x + z) / 5, y / 5])
    const skin = new THREE.MeshStandardMaterial({ map: draw.foam(), vertexColors: true, roughness: 0.97 })
    const block = mergeGeometries([top.toNonIndexed(), walls])!
    // Little light gets down between the ridges
    const position = block.getAttribute('position')
    const tones = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++) tones.fill(0.42 + 0.85 * THREE.MathUtils.smoothstep(position.getY(i), 0.1, 1.25), i * 3, i * 3 + 3)
    block.setAttribute('color', new THREE.BufferAttribute(tones, 3))
    bench.mesh('foam', block, skin).castShadow = true
}

/** Pencils side by side across the road, points and ends by turns. A wheel feels each one. */
function raft(bench: Bench, def: TableDef, pencil: (frame: THREE.Matrix4, color: string) => void): void {
    const { position: at, tangent: dir } = bench.track.samples[bench.track.indexAt(bench.along(def.raft.from))]
    const colors = ['#e8b42c', '#e8b42c', '#c8281d', '#e8b42c', '#1f2023', '#e8b42c', '#2c6e57']
    for (let i = 0; i < def.raft.count; i++) {
        const out = (i + 0.5) * PITCH
        const frame = lie(at.x + dir.x * out, KRAFT, at.z + dir.z * out + Math.sin(i * 2.3) * 0.7, i % 2 ? 90 : -90)
        pencil(frame, colors[i % colors.length])
        bench.solid(frame, [12.6, PENCIL / 2, 0.3], 0, PENCIL / 2, 0, 'dirt')
    }
}

/** A photo book left open: its two halves of pages rise to the spine and roll over into the gutter. Returns the page edges, which share the books' material. */
function spread(bench: Bench, def: TableDef): THREE.BufferGeometry[] {
    const { from, to, depth, edge, cover } = def.spread
    const [a, b] = [bench.along(from), bench.along(to)]
    const ends = [a, b].map((d) => bench.track.samples[bench.track.indexAt(d)].position)
    const [x, z] = [(ends[0].x + ends[1].x) / 2, ends[0].z]
    const long = Math.abs(ends[0].x - ends[1].x)
    bench.parts.add(plate(long + 1, depth + 1, 0.3, 0.3, 0.06, 3), cover, finish.cloth, lie(x, KRAFT, z))
    bench.solid(lie(x, KRAFT, z), [long / 2 + 0.5, 0.15, depth / 2 + 0.5], 0, 0.15, 0, 'asphalt')

    // The printed pages between the two fanned edges
    const pages = strip(bench, a + edge, b - edge, depth / 2, 0.3)
    const left = Math.min(...pages.rows.map((row) => row.x))
    const wide = Math.max(...pages.rows.map((row) => row.x)) - left
    planar(pages.top, (px, _, pz) => [(px - left) / wide, 1 - (pz - z + depth / 2) / depth])
    bench.mesh('spread', pages.top, new THREE.MeshStandardMaterial({ map: draw.spread(wide, depth), roughness: 0.55 })).castShadow = true
    const fans = [strip(bench, a, a + edge, depth / 2, 0.3), strip(bench, b - edge, b, depth / 2, 0.3)]
    for (const part of [pages, ...fans]) {
        solidOf(bench, part.top, 'asphalt')
        solidOf(bench, part.walls, 'asphalt')
    }
    return [
        ...fans.map((fan) => planar(fan.top, (_, py, pz) => [pz / 8, py / 1.2]).toNonIndexed()),
        ...[pages, ...fans].map((part) => planar(part.walls, (px, py, pz) => [(px + pz) / 8, py / 1.6])),
    ]
}

/** A mug, and what went over the side: mud to a tyre, on the inside of the bend. */
function coffee(bench: Bench, def: TableDef): void {
    const { mug, spill } = def
    const frame = lie(mug.x, KRAFT, mug.z, mug.yaw)
    const [R, H] = [4.1 * CM, 9.4 * CM]
    const profile = [[0, 0.3], [R - 1, 0.3], [R - 0.8, 0], [R - 0.3, 0.1], [R, 0.9], [R, H - 0.25], [R - 0.12, H], [R - 0.42, H], [R - 0.55, H - 0.3], [R - 0.55, 1], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y))
    bench.parts.add(new THREE.LatheGeometry(profile, 56), RED, finish.gloss, frame)
    const handle = new THREE.CatmullRomCurve3([v(R - 0.2, H * 0.8, 0), v(R + 2.6, H * 0.82, 0), v(R + 4, H * 0.55, 0), v(R + 2.9, H * 0.27, 0), v(R - 0.2, H * 0.2, 0)])
    bench.parts.add(new THREE.TubeGeometry(handle, 40, 0.85, 12), RED, finish.gloss, frame)
    bench.parts.add(new THREE.CircleGeometry(R - 0.5, 48).rotateX(-Math.PI / 2), '#2a150b', finish.wet, on(frame, 0, H * 0.72, 0))
    bench.physics.addFixedCylinder({ x: mug.x, y: H / 2, z: mug.z }, H / 2, R)
    // The run down its side, and the pool
    bench.parts.add(new THREE.CapsuleGeometry(0.32, H * 0.8, 4, 8), '#3a1d0e', finish.wet, on(frame, R - 0.18, H * 0.52, 1.2).multiply(new THREE.Matrix4().makeScale(0.4, 1, 1)))
    const [rx, rz] = spill.radius
    const pool = lie(spill.x, KRAFT + 0.04, spill.z, spill.yaw)
    for (const [x, z, a, b] of [[0, 0, rx, rz], [rx * 1.16, -rz * 0.5, 0.9, 0.7], [rx * 0.75, rz * 1.2, 1.2, 0.8], [-rx * 0.2, -rz * 1.35, 0.7, 0.6], [rx * 1.3, rz * 0.3, 0.45, 0.4]]) {
        const drop = new THREE.ExtrudeGeometry(new THREE.Shape(blob(a, b, bench.random, a > 4 ? 140 : 48)), { depth: 0.005, bevelEnabled: true, bevelThickness: 0.06, bevelSize: Math.min(0.25, b * 0.3), bevelOffset: -Math.min(0.25, b * 0.3), bevelSegments: 4, curveSegments: 1 })
        bench.parts.add(drop.rotateX(-Math.PI / 2), '#34190c', finish.wet, on(pool, x, 0, z))
    }
    const rim = Array.from({ length: 24 }, (_, i) => v(Math.cos((i / 24) * Math.PI * 2) * rx * 0.95, 0.065, Math.sin((i / 24) * Math.PI * 2) * rz * 0.95))
    const points = [v(0, 0.065, 0), ...rim].flatMap((p) => p.applyMatrix4(pool).toArray())
    bench.physics.addTrimesh(new Float32Array(points), new Uint32Array(rim.flatMap((_, i) => [0, ((i + 1) % 24) + 1, i + 1])), 'mud')
}

/** A wedge sharpener in metal, its blade screwed to the slope. */
function sharpener(bench: Bench, def: TableDef): void {
    const frame = lie(def.sharpener.x, KRAFT, def.sharpener.z, def.sharpener.yaw)
    const side = new THREE.Shape([new THREE.Vector2(-1.9, 0), new THREE.Vector2(1.9, 0), new THREE.Vector2(1.9, 1.5), new THREE.Vector2(-1.9, 2.3)])
    const block = new THREE.ExtrudeGeometry(side, { depth: 2.3, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 2 }).translate(0, 0.07, -1.15)
    bench.parts.add(block, '#a9acb0', finish.aluminium, frame, true)
    const slope = on(frame, 0, 1.99, 0, 0, 0, -Math.atan2(0.8, 3.8))
    bench.parts.add(plate(3.3, 1.35, 0.09, 0.05, 0.02, 2), '#cfd2d6', finish.steel, on(slope, 0, 0, 0.1))
    bench.parts.add(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 20), '#8e9195', finish.steel, on(slope, 0, 0.14, 0.1))
    bench.parts.add(bar(0.03, 0.62, 24), '#17181a', finish.rubber, on(frame, -2, 1.15, 0))
    for (const z of [-1, 1]) for (let i = 0; i < 7; i++) bench.parts.add(new THREE.BoxGeometry(0.09, 1, 0.06), '#85888c', finish.aluminium, on(frame, -0.9 + i * 0.3, 0.85, z * 1.24))
    bench.solid(frame, [1.95, 1, 1.2], 0, 1, 0)
}
