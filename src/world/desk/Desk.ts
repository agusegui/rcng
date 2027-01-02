// The desk a lap stands on (MapDef.desk): its birch top, and the things lying on it, built at their
// real sizes (1 cm = 1.5 m) from the map's data. Three kinds of draw: the big printed surfaces each
// with their own texture (birch, mat, paper, pages, the rule), everything else merged into one mesh
// whose vertices carry colour and finish (parts.ts), and a few printed words.
//
// Solid: every thing has colliders of its own shape, so a car can land on a book beside the road or
// nose into a pencil. The track's own surface lies just over whatever carries it. The desktop ends
// where it ends: past it there's only the fall (MapDef.floor, .deadly).

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { SurfaceId } from '../../data/surfaces'
import type { Physics } from '../../physics/Physics'
import type { Stage } from '../../render/Stage'
import type { Track } from '../map/Track'
import type { MapDef } from '../map/types'
import { mulberry32 } from '../noise'
import type { SetKit, SetMarker } from '../sets'
import type { Bench } from './bench'
import { suspension } from './bridge'
import { camera, photos, roll, strips } from './film'
import { liquidMetal } from './liquidMetal'
import { Loose } from './loose'
import { bar, blob, finish, finishMaterial, lie, on, Parts, plate, rod } from './parts'
import { FLOOR, Room } from './room'
import { throughWindow } from './sunlight'
import * as draw from './textures'
import { INK, PAPER, RED, type Key } from './textures'
import { KRAFT, worktable } from './worktable'
import { CM, type Along, type BookDef, type DeskDef, type Lie, type SheetDef } from './types'

const { texture: sample, positionWorld, positionLocal, uv, vec3, color, mix, step, abs, float, smoothstep } = THREE.TSL

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const rad = THREE.MathUtils.degToRad
const sheetSize = { A3: [63, 44.5], A4: [44.5, 31.5], A5: [31.5, 22.2] } as const
/** The desktop's thickness: 2 cm of ply. */
const TOP = 3
/** desk-metal.webp and desk-metal-car.webp, width over height. */
const METAL_ASPECT = 2.5
const CAR_ASPECT = 1.84
type Shade = ReturnType<typeof float>

export class Desk {
    readonly group = new THREE.Group()
    /** The lap's start arch and paddock, made of desk things too. */
    readonly sets: SetKit = new Map()
    /** What a car can shove about. */
    readonly loose: Loose | null = null
    /** The studio round the desks. */
    readonly room: Room
    private readonly parts = new Parts()
    private readonly blocks: THREE.BufferGeometry[] = []
    private readonly material = finishMaterial()
    private readonly random = mulberry32(21)
    /** What darkens the desktop round each thing (textures.contact). */
    private readonly footprints: Parameters<typeof draw.contact>[2] = []
    private readonly shade: (height: number, fade?: number) => Shade

    constructor(def: MapDef, private readonly desk: DeskDef, private readonly track: Track, private readonly physics: Physics, stage: Stage) {
        this.group.name = 'desk'
        this.room = new Room(stage.renderer)
        this.group.add(this.room.mesh)
        // Its floorboards, for whatever goes over the edge
        this.solid(new THREE.Matrix4().setPosition(50, -FLOOR, 165), [460, 20, 360], 0, -20, 0, 'asphalt')
        stage.scene.environment = this.room.reflection
        throughWindow(stage.sun)
        stage.scene.environmentIntensity = def.environment.indoor?.reflection ?? 1

        this.footprint(desk.mat, desk.mat.width, desk.mat.depth, desk.mat.height)
        for (const book of desk.books) if (!book.y) this.footprint(book, book.width, book.depth, book.height)
        this.footprint(desk.laptop, desk.laptop.width, desk.laptop.depth, desk.laptop.height)
        for (const lamp of desk.lamps) this.footprint(lamp, 21, 21, 3, true)
        for (const pencil of desk.pencils) this.footprint(pencil, 27 * (pencil.length ?? 1), 1, 1)
        for (const pen of desk.pens) this.footprint(pen, 21, 1.2, 1.2)
        for (const bottle of desk.bottles) this.footprint(bottle, 21, 9, 4)
        for (const tape of desk.tapes) this.footprint(tape, 9, 9, 2.8, true)
        for (const eraser of desk.erasers) this.footprint(eraser, 8.4, 3.4, 1.8)
        for (const clip of desk.clips) this.footprint(clip, 4.8, 3, 2.5)
        for (const camera of desk.cameras) this.footprint(camera, 20.6, 6, 8)
        for (const roll of desk.rolls) this.footprint(roll, 3.7, 3.7, 4, true)
        const { table } = desk
        if (table) {
            const box = (from: Along, to: Along, depth: number, height: number) => {
                const [a, b] = [from, to].map((d) => track.samples[track.indexAt(this.along(d))].position)
                this.footprint({ x: (a.x + b.x) / 2, z: a.z }, Math.abs(a.x - b.x), depth, height)
            }
            box(table.foam.from, table.foam.to, table.foam.width, 1)
            box(table.raft.from, [table.raft.from[0], table.raft.from[1] + table.raft.count * 1.21], 27, 1)
            box(table.spread.from, table.spread.to, table.spread.depth, 2)
            this.footprint(table.mug, 12.3, 12.3, 9, true)
            this.footprint(table.sharpener, 3.9, 2.4, 2)
            this.footprint({ x: table.kraft.to, z: table.kraft.z }, 6, table.kraft.depth, 6)
        }
        this.shade = this.pools(desk)

        this.top(desk, this.shade(0.2))
        this.mat()
        for (const book of desk.books) this.book(book)
        for (const ramp of desk.ramps) this.ramp(this.along(ramp.from), this.along(ramp.to), ramp.base, ramp.chevrons)
        this.rule()
        this.laptop()
        if (desk.tablet) this.tablet(desk.tablet)
        for (const lamp of desk.lamps) this.lamp(lamp)
        this.sheets(desk.sheets)
        for (const pencil of desk.pencils) this.pencil(this.frame(pencil), pencil.color, pencil.length ?? 1)
        for (const pen of desk.pens) this.pen(pen, pen.color)
        for (const spill of desk.glue) this.spill(spill, spill.radius, 'mud')
        for (const sheet of desk.acetate) this.spill(sheet, sheet.radius, 'ice')
        for (const bottle of desk.bottles) this.bottle(bottle)
        for (const eraser of desk.erasers) this.eraser(this.parts, this.frame(eraser), eraser.color, true)
        for (const tape of desk.tapes) this.tape(this.parts, this.frame(tape), tape.color, true)
        for (const clip of desk.clips) this.clip(this.parts, this.frame(clip), clip.color, true)
        const bench: Bench = {
            parts: this.parts,
            track,
            physics,
            random: this.random,
            along: (at) => this.along(at),
            frame: (lie) => this.frame(lie),
            mesh: (name, geometry, material) => this.mesh(name, geometry, material),
            solid: (...args) => this.solid(...args),
        }
        if (desk.span) suspension(bench, desk.span, (frame, color) => this.clip(this.parts, frame, color, false))
        for (const at of desk.cameras) camera(bench, at)
        const films: THREE.BufferGeometry[] = []
        for (const def of desk.rolls) roll(bench, def, films)
        strips(bench, films)
        photos(bench, desk.photos)
        if (table) {
            const shade = this.pools(table.desk)(0.2)
            this.top(table.desk, shade)
            this.blocks.push(...worktable(bench, table, shade, (frame, color) => this.pencil(frame, color, 1, false)))
            this.loose = new Loose(table, track, physics, mulberry32(5))
            this.group.add(this.loose.group)
        }

        const things = this.mesh('things', this.parts.merge()!, this.material)
        things.castShadow = true
        const block = new THREE.MeshStandardMaterial({ map: draw.pages(), roughness: 0.95 })
        const pages = this.mesh('pages', mergeGeometries(this.blocks.map((part) => (part.index ? part.toNonIndexed() : part)))!, block)
        pages.castShadow = true
        this.arch()
        this.paddock()
    }

    // ------------------------------------------------------------------ helpers

    private footprint(at: Lie, w: number, d: number, height: number, round = false): void {
        this.footprints.push({ x: at.x, z: at.z, w, d, yaw: at.yaw ?? 0, height, round })
    }

    /** How far a desktop is darkened round its things, for whatever lies lower than `height` on it: a book's cover is above them. */
    private pools({ x, z, width, depth }: { x: number; z: number; width: number; depth: number }): (height: number, fade?: number) => Shade {
        const map = draw.contact(width, depth, this.footprints.map((print) => ({ ...print, x: print.x - x, z: print.z - z })))
        const at = positionWorld.xz.sub(vec3(x, z, 0).xy).div(vec3(width, depth, 1).xy).add(0.5)
        return (height, fade = 0.5) => mix(sample(map, vec3(at.x, float(1).sub(at.y), 0).xy).r, float(1), smoothstep(height, height + fade, positionWorld.y)) as unknown as Shade
    }

    /** What lies under a spot: the mat, the brown paper or the bare desk. */
    private ground(x: number, z: number): number {
        const { mat, table } = this.desk
        if (table && x > table.kraft.from && x < table.kraft.to && Math.abs(z - table.kraft.z) < table.kraft.depth / 2) return KRAFT
        return Math.abs(x - mat.x) < mat.width / 2 && Math.abs(z - mat.z) < mat.depth / 2 ? mat.height : 0
    }

    private frame(at: Lie): THREE.Matrix4 {
        return lie(at.x, at.y ?? this.ground(at.x, at.z), at.z, at.yaw)
    }

    private along([point, offset]: Along): number {
        return this.track.pointDistances[point] + offset
    }

    private mesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
        const mesh = new THREE.Mesh(geometry, material)
        mesh.name = `desk:${name}`
        mesh.receiveShadow = true
        this.group.add(mesh)
        return mesh
    }

    /** A solid box: half extents, its middle in `frame`. */
    private solid(frame: THREE.Matrix4, half: [number, number, number], x = 0, y = 0, z = 0, surface?: SurfaceId): void {
        const position = v(0, 0, 0)
        const q = new THREE.Quaternion()
        on(frame, x, y, z).decompose(position, q, v(1, 1, 1))
        this.physics.addFixedBox({ halfExtents: half, position, rotation: { x: q.x, y: q.y, z: q.z, w: q.w }, surface })
    }

    /** One line of words printed on a surface facing local +y, reading along local +x. */
    private print(text: string, frame: THREE.Matrix4, width: number, height: number, ink: string): void {
        const geometry = new THREE.PlaneGeometry(width, height)
        geometry.rotateX(-Math.PI / 2)
        geometry.applyMatrix4(frame)
        const mask = draw.words(text, 1024, Math.round((1024 * height) / width))
        this.mesh(`print:${text}`, geometry, new THREE.MeshStandardMaterial({ color: ink, alphaMap: null, map: mask, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }))
    }

    // ------------------------------------------------------------------ the desk and what covers it

    /** A birch-ply desktop, with the pools its things leave on it (`shade`). */
    private top({ x, z, width, depth }: { x: number; z: number; width: number; depth: number }, shade: Shade): void {
        const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 })
        const grain = draw.birch()
        const place = positionWorld.xz.div(vec3(90, 45, 1).xy)
        // The same grain again, much finer, so it holds up under a car
        const fine = sample(grain, place.mul(5.37)).g.div(0.47).clamp(0.6, 1.35)
        const wood = sample(grain, place).rgb.mul(mix(float(1), fine, 0.38))
        material.colorNode = wood.mul(shade)
        const face = new THREE.PlaneGeometry(width - 0.5, depth - 0.5)
        face.rotateX(-Math.PI / 2)
        this.mesh('top', face.translate(x, 0, z), material)

        // The edge: a small round-over, then the plies
        const ply = draw.plies()
        const edges: THREE.BufferGeometry[] = []
        for (const [turn, length, out] of [[0, width, depth / 2], [90, depth, width / 2], [180, width, depth / 2], [270, depth, width / 2]]) {
            const side = new THREE.PlaneGeometry(length, TOP - 0.25)
            side.translate(0, -0.25 - (TOP - 0.25) / 2, out)
            const round = new THREE.PlaneGeometry(length - 0.25, Math.hypot(0.25, 0.25))
            round.rotateX(-Math.PI / 4)
            round.translate(0, -0.125, out - 0.125)
            for (const strip of [side, round]) {
                const at = strip.getAttribute('uv')
                for (let i = 0; i < at.count; i++) at.setXY(i, (at.getX(i) * length) / 24, strip === round ? 0.95 : at.getY(i))
                strip.rotateY(rad(turn))
                edges.push(strip)
            }
        }
        const edge = this.mesh('edge', mergeGeometries(edges)!.translate(x, 0, z), new THREE.MeshStandardMaterial({ map: ply, roughness: 0.6 }))
        edge.castShadow = true
        this.physics.addFixedBox({ halfExtents: [width / 2, TOP / 2, depth / 2], position: { x, y: -TOP / 2, z }, surface: 'asphalt' })

        // Its underside, seen on the way down
        this.parts.add(new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2), '#a5794e', finish.wood, new THREE.Matrix4().setPosition(x, -TOP, z))
        // Its legs, down to the floor
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.parts.add(new THREE.BoxGeometry(6, FLOOR - TOP, 6), '#26272a', finish.enamel, new THREE.Matrix4().setPosition(x + sx * (width / 2 - 9), -(FLOOR + TOP) / 2, z + sz * (depth / 2 - 9)))
    }

    private mat(): void {
        const { mat } = this.desk
        const grid = draw.matGrid()
        const five = 5 * CM
        // The grid stops short of the edge, at the last whole 5 cm
        const inner = [Math.floor(mat.width / five - 0.5) * five, Math.floor(mat.depth / five - 0.5) * five]
        const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.74 })
        const p = positionLocal.xz
        const inside = step(abs(p.x), float(inner[0] / 2 + 0.05)).mul(step(abs(p.y), float(inner[1] / 2 + 0.05)))
        const origin = vec3(inner[0] / 2, inner[1] / 2, 0).xy
        const line = sample(grid, p.add(origin).div(five)).r.mul(inside)
        material.colorNode = mix(color(mat.color), color(mat.print), line.mul(0.62)).mul(this.shade(mat.height + 0.2))
        const body = this.mesh('mat', plate(mat.width, mat.depth, mat.height, 2, 0.12, 6), material)
        body.position.set(mat.x, 0, mat.z)
        body.castShadow = false
        this.physics.addFixedBox({ halfExtents: [mat.width / 2, mat.height / 2, mat.depth / 2], position: { x: mat.x, y: mat.height / 2, z: mat.z }, surface: 'asphalt' })

        // Its printed margins: centimetre ticks and a number every five, along the front and the left
        const ticks: THREE.BufferGeometry[] = []
        const digits: THREE.BufferGeometry[] = []
        const y = mat.height + 0.012
        const flat = (w: number, d: number, x: number, z: number, turn = 0) => {
            const g = new THREE.PlaneGeometry(w, d)
            g.rotateX(-Math.PI / 2)
            g.rotateY(turn)
            return g.translate(mat.x + x, y, mat.z + z)
        }
        const [hx, hz] = [inner[0] / 2, inner[1] / 2]
        for (const [length, horizontal] of [[inner[0], true], [inner[1], false]] as const) {
            for (let mm = 0; mm <= (length / CM) * 10 + 0.01; mm++) {
                const d = (mm * CM) / 10
                const tick = mm % 50 === 0 ? 1.1 : mm % 10 === 0 ? 0.8 : mm % 5 === 0 ? 0.55 : 0.32
                ticks.push(horizontal ? flat(0.045, tick, -hx + d, hz + tick / 2) : flat(tick, 0.045, -hx - tick / 2, hz - d))
                if (mm % 50) continue
                const g = horizontal ? flat(3, 1.5, -hx + d, hz + 2.1) : flat(3, 1.5, -hx - 2.1, hz - d)
                const at = g.getAttribute('uv')
                for (let i = 0; i < at.count; i++) at.setX(i, (mm / 50 + at.getX(i)) / draw.NUMBERS)
                digits.push(g)
            }
        }
        // The cutting guides: 45° and 60° from the corner
        for (const angle of [45, 60]) {
            const length = Math.min(hz * 2, inner[1]) / Math.sin(rad(angle))
            const g = new THREE.PlaneGeometry(length, 0.08)
            g.rotateX(-Math.PI / 2)
            g.translate(length / 2, 0, 0)
            g.rotateY(rad(angle))
            ticks.push(g.translate(mat.x - hx, y, mat.z + hz))
        }
        const ink = { color: mat.print, roughness: 0.74, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }
        this.mesh('matTicks', mergeGeometries(ticks)!, new THREE.MeshStandardMaterial(ink))
        this.mesh('matNumbers', mergeGeometries(digits)!, new THREE.MeshStandardMaterial({ ...ink, map: draw.numbers(), transparent: true, depthWrite: false }))
    }

    /** Loose sheets, each a hair over the last, one corner lifting where no car will meet it. */
    private sheets(sheets: SheetDef[]): void {
        const geometries: THREE.BufferGeometry[] = []
        sheets.forEach((sheet, index) => {
            const [w, d] = sheetSize[sheet.size]
            const geometry = new THREE.PlaneGeometry(w, d, 28, 20)
            geometry.rotateX(-Math.PI / 2)
            const frame = lie(sheet.x, this.ground(sheet.x, sheet.z) + 0.012 + index * 0.009, sheet.z, sheet.yaw)
            const position = geometry.getAttribute('position')
            const corners = [v(-w / 2, 0, -d / 2), v(w / 2, 0, -d / 2), v(w / 2, 0, d / 2), v(-w / 2, 0, d / 2)].filter((corner) => {
                const world = corner.clone().applyMatrix4(frame)
                const hit = this.track.nearest(world.x, world.z, 40)
                return !hit || Math.abs(hit.lateral) > this.track.samples[hit.index].width / 2 + 9
            })
            const lifted = corners[Math.floor(this.random() * corners.length)]
            if (lifted)
                for (let i = 0; i < position.count; i++) {
                    // How far in from the corner along the sheet's diagonal there: the corner rolls up, it doesn't peak
                    const inward = (Math.abs(position.getX(i) - lifted.x) + Math.abs(position.getZ(i) - lifted.z)) / Math.SQRT2
                    const near = Math.max(0, 1 - inward / 13)
                    position.setY(i, near * near * 1.3)
                }
            const [cx, cy] = draw.printCell[sheet.print ?? 'blank']
            const at = geometry.getAttribute('uv')
            const inset = 0.004
            for (let i = 0; i < at.count; i++) at.setXY(i, (cx + inset + at.getX(i) * (1 - 2 * inset)) / 2, 1 - (cy + inset + (1 - at.getY(i)) * (1 - 2 * inset)) / 2)
            const tint = new THREE.Color(sheet.color ?? '#ffffff')
            geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(position.count * 3).map((_, i) => [tint.r, tint.g, tint.b][i % 3]), 3))
            geometry.computeVertexNormals()
            geometries.push(geometry.applyMatrix4(frame))
        })
        const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })
        material.colorNode = sample(draw.prints(this.track), uv()).rgb.mul(0.78).mul(this.shade(0.2, 0.15))
        const mesh = this.mesh('sheets', mergeGeometries(geometries)!, material)
        mesh.castShadow = true
    }

    /** A spill of glue, domed at its edge, or a clear sheet: thin, and its own surface to a tyre. */
    private spill(at: Lie, [rx, rz]: [number, number], surface: SurfaceId): void {
        const base = this.ground(at.x, at.z) + (surface === 'mud' ? 0.06 : 0)
        const frame = lie(at.x, base, at.z, at.yaw)
        const glue = surface === 'mud'
        if (glue) {
            const pools: [number, number, number, number][] = [[0, 0, rx, rz], [rx * 1.25, rz * 0.5, 0.9, 0.7], [rx * 1.05, -rz * 0.9, 0.6, 0.5], [-rx * 0.3, rz * 1.45, 1.1, 0.7]]
            for (const [x, z, a, b] of pools) {
                const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(blob(a, b, this.random)), { depth: 0.01, bevelEnabled: true, bevelThickness: 0.11, bevelSize: 0.35, bevelOffset: -0.35, bevelSegments: 4, curveSegments: 1 })
                geometry.rotateX(-Math.PI / 2)
                this.parts.add(geometry, '#f6f4ee', finish.wet, on(frame, x, 0, z))
            }
        } else {
            const clear = new THREE.MeshStandardMaterial({ color: '#cfe6ee', transparent: true, opacity: 0.3, roughness: 0.05, depthWrite: false })
            const mesh = this.mesh('acetate', plate(rx * 2, rz * 2, 0.04, 0.2, 0.01), clear)
            mesh.applyMatrix4(frame)
        }
        const outline = glue ? Array.from({ length: 24 }, (_, i) => new THREE.Vector2(Math.cos((i / 24) * Math.PI * 2) * rx * 0.95, Math.sin((i / 24) * Math.PI * 2) * rz * 0.95)) : [new THREE.Vector2(-rx, -rz), new THREE.Vector2(-rx, rz), new THREE.Vector2(rx, rz), new THREE.Vector2(rx, -rz)]
        const vertices: number[] = []
        for (const p of [new THREE.Vector2(0, 0), ...outline]) vertices.push(...v(p.x, glue ? 0.09 : 0.05, p.y).applyMatrix4(frame).toArray())
        const indices = outline.flatMap((_, i) => [0, ((i + 1) % outline.length) + 1, i + 1])
        this.physics.addTrimesh(new Float32Array(vertices), new Uint32Array(indices), surface)
    }

    // ------------------------------------------------------------------ what the road climbs

    /** A hardback: two boards, a rounded spine, a block of pages set in from the edges. Without a title, a wire-bound pad. */
    private book(book: BookDef): void {
        const { width: w, depth: d, height: h } = book
        const frame = lie(book.x, book.y ?? 0, book.z, book.yaw)
        const board = book.title ? 0.4 : 0.22
        const cover = finish.cloth
        const cut = book.title ? plate(w, d, board, 0.18, 0.07, 2) : plate(w, d, board, 1.4, 0.05, 4)
        this.parts.add(cut.clone(), book.cover, cover, on(frame, 0, h - board, 0))
        this.parts.add(cut, book.cover, cover, frame)
        const inset = book.title ? 0.55 : 0.12
        const block = new THREE.BoxGeometry(w - inset * 1.5, h - board * 2, d - inset * 2)
        const at = block.getAttribute('uv')
        for (let i = 0; i < at.count; i++) at.setXY(i, at.getX(i) * 4, (at.getY(i) * h) / 2.4)
        this.blocks.push(block.applyMatrix4(on(frame, -inset * 0.2, h / 2, 0)))
        if (book.title) {
            // The spine: a shallow round, and the hinge pressed beside it
            const round = new THREE.Shape()
            round.moveTo(0.12, 0.04)
            round.quadraticCurveTo(-0.95, h / 2, 0.12, h - 0.04)
            round.lineTo(0.6, h - 0.1).lineTo(0.6, 0.1)
            const spine = new THREE.ExtrudeGeometry(round, { depth: d - 0.16, bevelEnabled: false, curveSegments: 10 })
            this.parts.add(spine, book.cover, cover, on(frame, -w / 2, 0, -d / 2 + 0.08))
            const shadow = `#${new THREE.Color(book.cover).multiplyScalar(0.55).getHexString()}`
            this.parts.add(new THREE.BoxGeometry(0.22, 0.02, d - 0.3), shadow, cover, on(frame, -w / 2 + 1.25, h, 0))
            const ink = book.ink ?? PAPER
            const long = Math.min(d * 0.8, h * 7)
            this.print(book.title, on(frame, -w / 2 - 0.46, h / 2, 0).multiply(new THREE.Matrix4().makeBasis(v(0, 0, 1), v(-1, 0, 0), v(0, -1, 0))), long, h * 0.5, ink)
            this.print(book.title, on(frame, 0.8, h + 0.012, 0), w * 0.72, w * 0.72 * 0.3, ink)
        } else {
            for (let i = 0; i < 24; i++) {
                const loop = new THREE.TorusGeometry(h * 0.56, 0.1, 5, 14)
                loop.rotateY(Math.PI / 2)
                this.parts.add(loop, '#b9bcc0', finish.steel, on(frame, -w / 2 + 2 + ((w - 4) * i) / 23, h / 2, -d / 2 + 0.2))
            }
        }
        this.solid(frame, [w / 2, h / 2, d / 2], 0, h / 2, 0, book.surface)
    }

    /** Foam board under the road, as a model-maker builds a ramp: a deck, and sides cut to fit under it. */
    private ramp(from: number, to: number, base = 0, chevrons = 0): void {
        const m = this.track.samples.length
        const first = this.track.indexAt(from)
        const count = (this.track.indexAt(to) - first + m) % m
        const DECK = 0.75 // 5 mm board
        const rows = Array.from({ length: count + 1 }, (_, k) => {
            const s = this.track.samples[(first + k) % m]
            const half = s.width / 2 + 0.9
            const at = (lateral: number, y: number) => s.position.clone().addScaledVector(s.right, lateral).setY(Math.max(base, y))
            const top = s.position.y - 0.02
            return { l: at(-half, top), r: at(half, top), lb: at(-half, top - DECK), rb: at(half, top - DECK), lf: at(-half + 0.6, base), rf: at(half - 0.6, base), lt: at(-half + 0.6, top - DECK), rt: at(half - 0.6, top - DECK) }
        })
        const skin = (pick: (row: (typeof rows)[number]) => [THREE.Vector3, THREE.Vector3]) => {
            const positions: number[] = []
            for (let k = 0; k < count; k++) {
                const [a, b] = pick(rows[k])
                const [c, e] = pick(rows[k + 1])
                for (const p of [a, b, e, a, e, c]) positions.push(p.x, p.y, p.z)
            }
            const geometry = new THREE.BufferGeometry()
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
            geometry.computeVertexNormals()
            return geometry
        }
        const faces: [THREE.BufferGeometry, string][] = [
            [skin((row) => [row.l, row.r]), '#cfcabf'],
            // The cut edge shows the foam between its two papers
            [skin((row) => [row.lb, row.l]), '#dcd9d0'],
            [skin((row) => [row.r, row.rb]), '#dcd9d0'],
            [skin((row) => [row.lf, row.lt]), '#efece4'],
            [skin((row) => [row.rt, row.rf]), '#efece4'],
        ]
        const solid: number[] = []
        for (const [geometry, paint] of faces) {
            solid.push(...(geometry.getAttribute('position').array as Float32Array))
            this.parts.add(geometry, paint, finish.card)
        }
        this.physics.addTrimesh(new Float32Array(solid), new Uint32Array(solid.length / 3).map((_, i) => i), 'asphalt')
        // Its high end, where it has one: closed like the sides
        const end = rows[count]
        if (end.l.y > base + DECK * 2)
            for (const [p, q, low, lower, paint] of [[end.l, end.r, end.lb, end.rb, '#dcd9d0'], [end.lt, end.rt, end.lf, end.rf, '#efece4']] as const) {
                const face = new THREE.BufferGeometry()
                face.setAttribute('position', new THREE.Float32BufferAttribute([p, q, lower, p, lower, low].flatMap((corner) => corner.toArray()), 3))
                face.computeVertexNormals()
                this.parts.add(face, paint, finish.card)
            }
        this.chevrons(from, to, chevrons)
        if (base) return
        const a = rows[0].l
        const b = rows[count].r
        this.footprints.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, w: Math.abs(a.x - b.x), d: Math.abs(a.z - b.z), yaw: 0, height: 2 })
    }

    /** Arrows of red tape up a ramp, pointing the way. */
    private chevrons(from: number, to: number, count: number): void {
        const step = (to - from) / (count + 0.4)
        const spot = (lateral: number, d: number) => {
            const i = (d / this.track.spacing) % this.track.samples.length
            const [s, n] = [this.track.samples[Math.floor(i)], this.track.samples[(Math.floor(i) + 1) % this.track.samples.length]]
            return s.position.clone().lerp(n.position, i % 1).addScaledVector(s.right, lateral).add(v(0, 0.012, 0))
        }
        const positions: number[] = []
        for (let k = 0; k < count; k++) {
            const tip = from + step * (k + 1)
            for (const side of [-1, 1])
                for (let i = 0; i < 6; i++) {
                    const [l0, l1] = [side * i * 0.62, side * (i + 1) * 0.62]
                    const [d0, d1] = [tip - Math.abs(l0) * 0.75, tip - Math.abs(l1) * 0.75]
                    const [p, q, m, n] = [spot(l0, d0), spot(l1, d1), spot(l1, d1 - 1.25), spot(l0, d0 - 1.25)]
                    for (const c of side > 0 ? [p, m, q, p, n, m] : [p, q, m, p, m, n]) positions.push(c.x, c.y, c.z)
                }
        }
        if (!positions.length) return
        const tape = new THREE.BufferGeometry()
        tape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        tape.computeVertexNormals()
        this.parts.add(tape, RED, finish.paper)
    }

    /** The steel rule, lying from one thing to another. */
    private rule(): void {
        const { from, to, width } = this.desk.ruler
        const a = v(...from)
        const b = v(...to)
        const length = a.distanceTo(b)
        const thick = 0.15
        const along = b.clone().sub(a).normalize()
        const across = along.clone().cross(v(0, 1, 0)).normalize()
        const up = across.clone().cross(along)
        const frame = new THREE.Matrix4().makeBasis(along, up, across).setPosition(a.clone().add(b).multiplyScalar(0.5))
        this.parts.add(plate(length, width, thick, 0.4, 0.02, 4), '#b4b7ba', finish.steel, frame)
        const face = new THREE.PlaneGeometry(length - 0.06, width - 0.06)
        face.rotateX(-Math.PI / 2)
        face.applyMatrix4(on(frame, 0, thick + 0.006, 0))
        const mesh = this.mesh('rule', face, new THREE.MeshStandardMaterial({ map: draw.rule(length, width), metalness: 0.5, roughness: 0.62 }))
        mesh.castShadow = true
        this.solid(frame, [length / 2, thick / 2, width / 2], 0, thick / 2, 0, 'asphalt')
    }

    // ------------------------------------------------------------------ laptop and lamp

    private laptop(): void {
        const at = this.desk.laptop
        const { width: w, depth: d, height: h } = at
        const frame = lie(at.x, 0, at.z, at.yaw)
        const metal = '#b9bbbf'
        const parts = this.parts
        for (const x of [-1, 1]) for (const z of [-1, 1]) parts.add(new THREE.CylinderGeometry(1, 1, 0.16, 16), '#1a1b1d', finish.rubber, on(frame, x * (w / 2 - 4), 0.08, z * (d / 2 - 4)))
        parts.add(plate(w, d, h - 0.14, 1.9, 0.28, 8), metal, finish.aluminium, on(frame, 0, 0.14, 0))
        // The notch the lid lifts by, and the ports down the side
        parts.add(plate(7, 0.5, 0.02, 0.2, 0.005), '#8f9195', finish.aluminium, on(frame, 0, h - 0.002, d / 2 - 0.5))
        for (const [z, size] of [[-9, 1.3], [-5.5, 1.3], [-1, 1]]) parts.add(new THREE.BoxGeometry(0.04, 0.42, size), '#17181a', finish.plastic, on(frame, -w / 2 - 0.005, h * 0.52, z))
        // Trackpad: glass, a fine line round it
        const front = d / 2
        parts.add(plate(19.7, 11.4, 0.012, 0.8, 0.002), '#85878b', finish.aluminium, on(frame, 0, h, front - 7))
        parts.add(plate(19.5, 11.2, 0.016, 0.7, 0.002), '#b4b6ba', [0.62, 0.4], on(frame, 0, h, front - 7))

        // Keys: 19 mm apart, in the usual six rows
        const pitch = 1.9 * CM
        const rows: [string, number][][] = [
            [['esc', 1.5], ...Array.from({ length: 12 }, (_, i): [string, number] => [`F${i + 1}`, 1]), ['', 1]],
            [...[...'`1234567890-='].map((c): [string, number] => [c, 1]), ['delete', 1.5]],
            [['tab', 1.5], ...[...'QWERTYUIOP[]\\'].map((c): [string, number] => [c, 1])],
            [['caps', 1.75], ...[..."ASDFGHJKL;'"].map((c): [string, number] => [c, 1]), ['return', 1.75]],
            [['shift', 2.25], ...[...'ZXCVBNM,./'].map((c): [string, number] => [c, 1]), ['shift', 2.25]],
            [['fn', 1], ['ctrl', 1], ['opt', 1], ['cmd', 1.25], ['', 5], ['cmd', 1.25], ['opt', 1], ['←', 1], ['↓', 1], ['→', 1]],
        ]
        const board = { w: 14.5 * pitch, d: 5.6 * pitch }
        const middle = front - 14.2 - board.d / 2
        parts.add(plate(board.w + 0.9, board.d + 0.9, 0.01, 0.6, 0.002), '#26272a', finish.keys, on(frame, 0, h, middle))
        const keys: Key[] = []
        let z = -board.d / 2
        rows.forEach((row, r) => {
            const deep = r ? pitch : pitch * 0.6
            let x = -board.w / 2
            for (const [label, units] of row) {
                keys.push({ x: x + (units * pitch) / 2, z: z + deep / 2, w: units * pitch - 0.42, d: deep - 0.42, label })
                x += units * pitch
            }
            z += deep
        })
        const CAP = 0.24
        for (const key of keys) parts.add(plate(key.w, key.d, CAP, 0.32, 0.07, 2), '#1c1d20', finish.keys, on(frame, key.x, h + 0.01, middle + key.z))
        const legend = new THREE.PlaneGeometry(board.w, board.d)
        legend.rotateX(-Math.PI / 2)
        legend.applyMatrix4(on(frame, 0, h + CAP + 0.02, middle))
        const lit = new THREE.MeshStandardMaterial({ map: draw.legends(keys, board.w, board.d), transparent: true, depthWrite: false, roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0 })
        lit.emissiveMap = lit.map
        lit.userData.nightGlow = 0.7
        this.mesh('legends', legend, lit)

        // The lid, open 110°: aluminium behind, black glass in front, the screen lit
        const tall = 35
        const lid = on(frame, 0, h + 0.15, -d / 2 + 1.1, rad(-20))
        parts.add(bar(w * 0.8, 0.55, 12), '#2a2b2e', finish.plastic, on(frame, 0, h + 0.05, -d / 2 + 1))
        parts.add(plate(w, tall, 0.5, 1.9, 0.18, 8), metal, finish.aluminium, on(lid, 0, tall / 2 + 0.3, -0.55, Math.PI / 2))
        parts.add(plate(w - 0.5, tall - 0.5, 0.06, 1.7, 0.02, 8), '#0c0d0f', finish.glass, on(lid, 0, tall / 2 + 0.3, -0.05, Math.PI / 2))
        const view = new THREE.PlaneGeometry(w - 2.4, (w - 2.4) / 1.6)
        view.applyMatrix4(on(lid, 0, tall / 2 + 0.6, 0.08))
        this.metal('screen', view, 'desk-metal.webp', 1.6, METAL_ASPECT, 0.9, 0.23)

        this.solid(frame, [w / 2, h / 2, d / 2], 0, h / 2, 0, 'asphalt')
        this.solid(frame, [board.w / 2, CAP / 2, board.d / 2], 0, h + CAP / 2, middle, 'asphalt')
        this.solid(lid, [w / 2, tall / 2, 0.35], 0, tall / 2 + 0.3, -0.3)
    }

    /** A lit screen running Liquid Metal (Paper Shaders) over a mask: what it costs is only what's in sight of it. */
    private metal(name: string, plane: THREE.BufferGeometry, mask: string, aspect: number, maskAspect: number, fit: number, low = 0): void {
        const map = new THREE.TextureLoader().load(`/models/worlds/${mask}`)
        map.anisotropy = 8
        this.mesh(name, plane, liquidMetal(map, aspect, maskAspect, fit, low)).receiveShadow = false
    }

    /** A drawing tablet, flat on the mat: an aluminium tray, glass to the edge, a car in metal on its screen. */
    private tablet(at: NonNullable<DeskDef['tablet']>): void {
        const { width: w, depth: d, height: h } = at
        const frame = this.frame(at)
        this.parts.add(plate(w, d, h - 0.04, 1.3, 0.12, 8), '#b9bbbf', finish.aluminium, frame)
        this.parts.add(plate(w - 0.3, d - 0.3, 0.04, 1.2, 0.01, 8), '#0c0d0f', finish.keys, on(frame, 0, h - 0.04, 0))
        const [sw, sd] = [w - 2.2, d - 2.2]
        const view = new THREE.PlaneGeometry(sw, sd)
        view.rotateX(-Math.PI / 2)
        this.metal('tablet', view.applyMatrix4(on(frame, 0, h + 0.006, 0)), 'desk-metal-car.webp', sw / sd, CAR_ASPECT, 0.86)
        this.solid(frame, [w / 2, h / 2, d / 2], 0, h / 2, 0, 'asphalt')
    }

    /** An anglepoise: a heavy foot, two pairs of rods, a shade. At night it lights the back of the lap. */
    private lamp(at: DeskDef['lamps'][number]): void {
        const parts = this.parts
        const black = '#1d1e20'
        const foot = v(at.x, 0, at.z)
        const head = v(...at.head)
        const aim = v(at.aim[0], 0, at.aim[1])
        const profile = [[0, 0], [10.4, 0], [10.5, 0.3], [10.5, 1.2], [10, 1.6], [2.2, 2.2], [1.3, 3], [1.3, 5], [0, 5]].map(([x, y]) => new THREE.Vector2(x, y))
        parts.add(new THREE.LatheGeometry(profile, 48), black, finish.enamel, new THREE.Matrix4().setPosition(foot))
        const shoulder = foot.clone().setY(5)
        const elbow = v(...at.elbow)
        const neck = head.clone().add(v(5, 5, 0))
        const pair = (a: THREE.Vector3, b: THREE.Vector3) => {
            const side = b.clone().sub(a).cross(v(0, 1, 0)).normalize().multiplyScalar(0.8)
            for (const k of [-1, 1]) parts.add(rod(a.clone().addScaledVector(side, k), b.clone().addScaledVector(side, k), 0.38, 10), black, finish.enamel)
            // The spring that holds it
            const near = a.clone().lerp(b, 0.06)
            parts.add(rod(near, a.clone().lerp(b, 0.34), 0.5, 10), '#a9acb0', finish.steel)
        }
        pair(shoulder, elbow)
        pair(elbow, neck)
        for (const joint of [shoulder, elbow, neck]) {
            const knob = new THREE.CylinderGeometry(1.5, 1.5, 2.8, 20)
            knob.rotateX(Math.PI / 2)
            parts.add(knob, '#2b2c2f', finish.enamel, new THREE.Matrix4().setPosition(joint))
        }
        // The shade opens toward what it lights
        const down = aim.clone().sub(head).normalize()
        const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, -1, 0), down)).setPosition(head)
        const shell = [[1.6, 6.5], [2.6, 6.2], [3.4, 4], [6.8, 0.5], [8.4, -4.5], [8.6, -4.5]].map(([x, y]) => new THREE.Vector2(x, y))
        parts.add(new THREE.LatheGeometry(shell.slice().reverse(), 40), black, finish.enamel, turn)
        const lining = new THREE.LatheGeometry(shell.slice(1).map((p) => new THREE.Vector2(p.x - 0.2, p.y - 0.1)), 40)
        parts.add(lining, '#f5f0e4', finish.paper, turn)
        parts.add(new THREE.CylinderGeometry(1.7, 1.7, 1.4, 20), black, finish.enamel, on(turn, 0, 6.8, 0))
        const bulb = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffdf9e', emissiveIntensity: 0, roughness: 0.4 })
        bulb.userData.nightGlow = 3.2
        this.mesh('bulb', new THREE.SphereGeometry(2.3, 20, 14).applyMatrix4(on(turn, 0, 0.6, 0)), bulb)
        const light = new THREE.SpotLight('#ffcf8f', 0, 0, rad(44), 0.75, 0)
        light.userData.nightGlow = 3
        light.position.copy(head)
        light.target.position.copy(aim)
        this.group.add(light, light.target)
        this.physics.addFixedCylinder({ x: foot.x, y: 1, z: foot.z }, 1, 10.4)
        this.physics.addFixedCylinder({ x: foot.x, y: 24, z: foot.z }, 22, 1.6)
    }

    // ------------------------------------------------------------------ small things

    /** A hexagonal pencil lying on a flat: lacquer, a sharpened cone, a brass-and-rubber end. */
    private pencil(frame: THREE.Matrix4, color: string, share: number, solid = true): void {
        const across = 0.525 // half of 7 mm, flat to flat
        const R = across / Math.cos(Math.PI / 6)
        const total = 18 * CM * share
        const [cone, band, rubber] = [3.1, 1.9, 1.3]
        const body = total - cone - band - rubber
        const at = (x: number) => on(frame, x - total / 2, across, 0, rad(30))
        const parts = this.parts
        parts.add(bar(rubber, 0.5, 14), '#d98880', finish.rubber, at(rubber / 2))
        parts.add(bar(band, 0.56, 16), '#c9ccd0', finish.steel, at(rubber + band / 2))
        for (const k of [0.3, 0.5, 0.7]) parts.add(bar(0.12, 0.6, 16), '#aeb1b5', finish.steel, at(rubber + band * k))
        parts.add(bar(body, R, 6), color, finish.lacquer, at(rubber + band + body / 2), true)
        const wood = cone * 0.74
        parts.add(bar(wood, R * 0.97, 12, R * 0.3), '#dcb684', finish.wood, at(total - cone + wood / 2))
        parts.add(bar(cone - wood, R * 0.3, 10, 0.03), '#3a3a3d', [0.35, 0.2], at(total - (cone - wood) / 2))
        if (solid) this.solid(frame, [total / 2 - 0.8, across, across], -0.6, across, 0)
    }

    private pen(at: Lie, color: string): void {
        const frame = this.frame(at)
        const R = 0.62
        const parts = this.parts
        parts.add(bar(13.5, R, 20), color, finish.plastic, on(frame, -3, R, 0))
        parts.add(bar(7.5, R * 1.12, 20), '#17181a', finish.plastic, on(frame, 7, R * 1.12, 0))
        parts.add(bar(0.5, R * 1.15, 20), '#c9ccd0', finish.steel, on(frame, 3.4, R * 1.15, 0))
        parts.add(plate(6, 0.55, 0.22, 0.25, 0.05), '#c9ccd0', finish.steel, on(frame, 6.6, R * 2.35, 0))
        this.solid(frame, [10.5, R, R], 0, R, 0)
    }

    /** A bottle of white glue on its side, its red nozzle toward local +x. */
    private bottle(at: Lie): void {
        const profile = [[0, 0], [4, 0], [4.6, 0.5], [4.7, 1.4], [4.7, 11.5], [4.3, 13.2], [2.6, 14.8], [1.9, 15.2], [0, 15.2]].map(([x, y]) => new THREE.Vector2(x, y))
        const squash = new THREE.Matrix4().makeScale(1, 0.62, 1)
        const thick = 4.7 * 0.62
        const frame = this.frame(at)
        const side = (x: number) => on(frame, x, thick, 0).multiply(squash).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2))
        const parts = this.parts
        parts.add(new THREE.LatheGeometry(profile, 32), '#f3f1ea', finish.plastic, side(-10.5))
        parts.add(new THREE.CylinderGeometry(4.76, 4.76, 6.4, 32, 1, true), RED, finish.paper, side(-4.2))
        const round = (x: number) => on(frame, x, thick, 0, 0, 0, -Math.PI / 2)
        parts.add(new THREE.CylinderGeometry(1.75, 2, 1.7, 24), RED, finish.plastic, round(5.5))
        for (let i = 0; i < 24; i++) parts.add(new THREE.BoxGeometry(0.1, 1.5, 0.16), '#b31d14', finish.plastic, round(5.5).multiply(new THREE.Matrix4().makeRotationY((i / 24) * Math.PI * 2)).multiply(new THREE.Matrix4().setPosition(1.9, 0, 0)))
        parts.add(new THREE.CylinderGeometry(0.35, 1.5, 4.2, 20), RED, finish.plastic, round(8.4))
        this.solid(frame, [8, thick, 4.6], -3, thick, 0)
        this.solid(frame, [2.8, 1.6, 1.6], 7.6, thick, 0)
    }

    /** An eraser in its card sleeve. */
    private eraser(parts: Parts, frame: THREE.Matrix4, color: string, solid: boolean): void {
        parts.add(plate(8.4, 3.3, 1.75, 0.5, 0.22, 4), '#f4f2ec', finish.rubber, frame)
        parts.add(plate(5.6, 3.42, 1.87, 0.1, 0.04, 2), color, finish.card, on(frame, -1.2, -0.05, 0))
        parts.add(plate(1.1, 3.46, 1.9, 0.1, 0.04, 2), color === '#f2efe8' ? RED : PAPER, finish.card, on(frame, 0.2, -0.06, 0))
        if (solid) this.solid(frame, [4.2, 0.88, 1.65], 0, 0.88, 0)
    }

    /** A roll of tape lying flat, its card core showing. */
    private tape(parts: Parts, frame: THREE.Matrix4, color: string, solid: boolean): void {
        const H = 2.8
        const ring = (r0: number, r1: number, h: number) => new THREE.LatheGeometry([[r0, 0], [r1 - 0.06, 0], [r1, 0.06], [r1, h - 0.06], [r1 - 0.06, h], [r0, h], [r0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 48)
        parts.add(ring(3.2, 4.6, H), color, [0.5, 0], frame)
        parts.add(ring(2.85, 3.22, H - 0.12), '#b9946a', finish.card, on(frame, 0, 0.06, 0))
        if (!solid) return
        const at = new THREE.Vector3().setFromMatrixPosition(frame)
        this.physics.addFixedCylinder({ x: at.x, y: at.y + H / 2, z: at.z }, H / 2, 4.6)
    }

    /** A binder clip standing on its mouth, its wires folded flat. */
    private clip(parts: Parts, frame: THREE.Matrix4, color: string, solid: boolean): void {
        const wedge = new THREE.Shape([new THREE.Vector2(-1.5, 0), new THREE.Vector2(1.5, 0), new THREE.Vector2(0.22, 2.7), new THREE.Vector2(-0.22, 2.7)])
        const body = new THREE.ExtrudeGeometry(wedge, { depth: 4.6, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 })
        body.rotateY(Math.PI / 2)
        parts.add(body, color, finish.enamel, on(frame, -2.3, 0.08, 0), true)
        for (const side of [-1, 1]) {
            const wire = new THREE.CatmullRomCurve3([v(-1.5, 2.65, 0.3), v(-1.2, 1.9, 0.75), v(-0.9, 0.7, 1.35), v(0, 0.35, 1.55), v(0.9, 0.7, 1.35), v(1.2, 1.9, 0.75), v(1.5, 2.65, 0.3)].map((p) => p.multiply(v(1, 1, side)).add(v(0, 0.15, side * 0.1))))
            parts.add(new THREE.TubeGeometry(wire, 28, 0.13, 6), '#c9ccd0', finish.steel, frame)
        }
        if (solid) this.solid(frame, [2.4, 1.35, 1.2], 0, 1.35, 0)
    }

    // ------------------------------------------------------------------ start arch and paddock

    /** A triangular scale resting on two glue sticks, the start lights hung under it. Local +x is down the road. */
    private arch(): void {
        const parts = new Parts()
        const start = this.track.samples[0]
        const reach = start.width / 2 + 2.9
        const HIGH = 11.4
        for (const side of [-1, 1]) {
            const at = new THREE.Matrix4().setPosition(0, -0.02, side * reach)
            parts.add(new THREE.CylinderGeometry(1.72, 1.72, 1.1, 36), RED, finish.plastic, on(at, 0, 0.55, 0))
            for (let i = 0; i < 30; i++) parts.add(new THREE.BoxGeometry(0.1, 0.9, 0.14), '#b31d14', finish.plastic, on(at, 0, 0.55, 0, 0, (i / 30) * Math.PI * 2).multiply(new THREE.Matrix4().setPosition(1.72, 0, 0)))
            parts.add(new THREE.CylinderGeometry(1.6, 1.6, 7.1, 36), '#f3f1ea', finish.plastic, on(at, 0, 4.65, 0))
            parts.add(new THREE.CylinderGeometry(1.625, 1.625, 1.5, 36), INK, finish.card, on(at, 0, 3.4, 0))
            const cap = [[0, HIGH], [1.5, HIGH], [1.72, HIGH - 0.22], [1.74, 8.2], [0, 8.2]].map(([x, y]) => new THREE.Vector2(x, y))
            parts.add(new THREE.LatheGeometry(cap.reverse(), 36), RED, finish.plastic, at)
        }
        // The scale: 16 cm long, its faces 18 mm, lying on one of them
        const long = 24
        const side = 2.7
        const tall = (side * Math.sqrt(3)) / 2
        const section = new THREE.Shape([new THREE.Vector2(-side / 2, 0), new THREE.Vector2(side / 2, 0), new THREE.Vector2(0, tall)])
        const scale = new THREE.ExtrudeGeometry(section, { depth: long - 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 })
        scale.translate(0, 0.05, -long / 2)
        parts.add(scale, '#eeeae0', finish.plastic, new THREE.Matrix4().setPosition(0, HIGH, 0), true)
        // Millimetres down the face the grid sees, and the lights on threads
        const face = (z: number, up: number) => v(-side / 2 + (up / side) * (side / 2) - 0.085, HIGH + 0.05 + (up / side) * tall + 0.05, z)
        for (let mm = 0; mm <= 150; mm++) {
            const z = -11.25 + mm * 0.15
            const tick = mm % 10 === 0 ? 0.62 : mm % 5 === 0 ? 0.45 : 0.28
            const g = new THREE.PlaneGeometry(0.045, tick)
            g.rotateY(-Math.PI / 2)
            g.rotateZ(-Math.PI / 6)
            parts.add(g, INK, finish.card, new THREE.Matrix4().setPosition(face(z, 0.12 + tick / 2)))
        }
        const LIGHTS = 6.4
        for (const z of [-2.4, 2.4]) parts.add(rod(v(0, LIGHTS + 0.5, z), v(0, HIGH, z), 0.05, 6), INK, finish.cloth)
        parts.add(plate(1, 6.2, 1.3, 0.3, 0.08), '#1b1c1f', finish.plastic, new THREE.Matrix4().setPosition(0, LIGHTS - 0.65, 0))
        const markers: SetMarker[] = []
        // A mark's +y faces the grid (−x here), its top toward local −z
        const facing = new THREE.Matrix4().makeBasis(v(0, 0, 1), v(-1, 0, 0), v(0, -1, 0))
        for (let i = 0; i < 3; i++) markers.push({ name: `lamp${i}`, role: 'lamp', index: i, matrix: new THREE.Matrix4().setPosition(-0.52, LIGHTS, (i - 1) * 1.9).multiply(facing).scale(v(0.5, 0.16, 0.5)) })
        const plaque = face(0, 1.78)
        markers.push({ name: 'name', role: 'sign', index: 0, matrix: new THREE.Matrix4().setPosition(plaque).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 6)).multiply(facing).scale(v(7.4, 1, 0.62)) })
        for (const k of [-1, 1]) markers.push({ name: `stick${k}`, role: 'cyl', index: 0, matrix: new THREE.Matrix4().setPosition(0, 5.5, k * reach).scale(v(1.7, 5.5, 1.7)) })
        this.sets.set('arch', { meshes: { solid: parts.merge(), cloth: null, glow: null }, markers, material: this.material })
    }

    /** The pit: a square of grey board on the mat, a folded card with its name, and what was at hand round it. Local +x opens to the road. */
    private paddock(): void {
        const parts = new Parts()
        const at = (x: number, y: number, z: number, yaw = 0) => lie(x, y, z, yaw)
        parts.add(plate(8.4, 7.8, 0.14, 0.15, 0.03, 2), '#a5a095', finish.card, at(-0.2, 0, 0))
        parts.add(plate(1.1, 7.8, 0.05, 0.02, 0.01, 1), '#9c978c', finish.card, new THREE.Matrix4().makeRotationZ(-0.14).setPosition(4.5, 0.03, 0))
        // Red tape round the deck
        for (const [w, d, x, z] of [[8, 0.16, -0.2, -3.6], [8, 0.16, -0.2, 3.6], [0.16, 7.36, -4.1, 0]]) parts.add(new THREE.BoxGeometry(w, 0.006, d), RED, [0.5, 0], at(x, 0.143, z))
        // A folded card, standing like a tent
        const lean = 0.32
        for (const side of [-1, 1]) {
            const leaf = new THREE.BoxGeometry(0.05, 3.1, 7)
            leaf.translate(0, -1.55, 0)
            leaf.rotateZ(side * lean)
            parts.add(leaf, PAPER, finish.card, at(-5.7, 2.96, 0))
        }
        const facing = new THREE.Matrix4().makeBasis(v(0, 0, -1), v(1, 0, 0), v(0, -1, 0))
        const markers: SetMarker[] = [
            { name: 'card', role: 'sign', index: 0, matrix: new THREE.Matrix4().setPosition(-5.7 + Math.sin(lean) * 1.5 + 0.05, 2.96 - Math.cos(lean) * 1.5 + 0.02, 0).multiply(new THREE.Matrix4().makeRotationZ(lean)).multiply(facing).scale(v(3.1, 1, 0.62)) },
            { name: 'fill', role: 'light', index: 0, matrix: new THREE.Matrix4().setPosition(1.5, 7.5, 2.5) },
            { name: 'card', role: 'box', index: 0, matrix: new THREE.Matrix4().setPosition(-5.7, 1.5, 0).scale(v(1, 1.5, 3.5)) },
            { name: 'eraser', role: 'box', index: 0, matrix: at(-2.6, 0.9, -7.2, 24).scale(v(4.2, 0.9, 1.7)) },
            { name: 'tape', role: 'cyl', index: 0, matrix: at(-4.6, 1.4, 8.8).scale(v(4.6, 1.4, 4.6)) },
        ]
        this.eraser(parts, at(-2.6, 0, -7.2, 24), RED, false)
        this.tape(parts, at(-4.6, 0, 8.8), INK, false)
        this.clip(parts, at(-9.5, 0, -4.4, 70), INK, false)
        // Two sticky notes and a dropped pencil stub
        parts.add(plate(7.6, 7.6, 0.5, 0.02, 0.01, 1), '#ecc94b', finish.paper, at(3.2, 0, 9.2, 14))
        this.sets.set('paddock', { meshes: { solid: parts.merge(), cloth: null, glow: null }, markers, material: this.material })
    }
}
