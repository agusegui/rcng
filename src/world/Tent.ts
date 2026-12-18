// The paddock: where cars are built between runs. Procedural low-poly. It began as the
// striped tent on the Paper board "Garage — Tent Concept" (Nano Banana 3,
// art/garage/refs/tent.jpg) and was opened up (2026-12-12): no roof, so the camera can look
// down on the car. What's left is an open-air pad: a plank deck with a steel turntable under
// the car, a free-standing backdrop with the team sign between two floodlight masts, bunting
// down the sides, a red tool chest, a bench, tire stacks, cans and barrels.
//
// Since 2026-12-17 a lap can bring its own paddock (MapDef.sets, src/world/sets.ts): a set
// modelled in Blender from the NB3 boards on the Paper page "World — Paddock · Arch" (Red Mesa: a
// rally bivouac round an open container workshop). The turntable, the deck's collider and its
// ramp stay the same everywhere; the set brings the rest, its sign and fill light on its marks.
// Without a set (the proving grid, ?sets=0) the procedural camp below stands.
//
// Local frame: +x points out of the opening (toward the road), +y up. The car is shown
// on the deck facing out. Everything static is merged into a few meshes.

import * as THREE from 'three/webgpu'
import { clamp } from '../core/maths'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Physics } from '../physics/Physics'
import { addPieceColliders, pieceMeshes, signMesh, type SetPiece } from './sets'

const DECK_TOP = 0.14
const BACK = -4.2
const FRONT = 3.6
const HALF_WIDTH = 3.6
/** The backdrop's height, the floodlight masts', and the bunting posts' at the front corners. */
const BACKDROP = 2.5
const MAST = 3.7
const POST = 1.75
/** Turntable radius: a disc in the deck under the show car. */
const TURNTABLE = 2.7

const COLORS = {
    canvas: '#efe6d2',
    canvasShade: '#ddd2bb',
    stripe: '#c8402f',
    steel: '#5d6066',
    plank: '#9a6f45',
    plankDark: '#83603d',
    red: '#c8231a',
    redDark: '#8f1a14',
    black: '#1c1c1e',
    rubber: '#232326',
    olive: '#56693b',
    wood: '#a47b4b',
    woodDark: '#7c5a35',
    yellow: '#e8b830',
    white: '#f2eee6',
    orange: '#e8742a',
    grey: '#8f9194',
}

function paint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    flat.deleteAttribute('uv')
    flat.computeVertexNormals()
    const c = new THREE.Color(color)
    const count = flat.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3)
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return flat
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rotY = 0): THREE.BufferGeometry {
    const g = new THREE.BoxGeometry(w, h, d)
    if (rotY) g.rotateY(rotY)
    g.translate(x, y, z)
    return paint(g, color)
}

function cylinder(r: number, h: number, x: number, y: number, z: number, color: string, segments = 10): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(r, r, h, segments)
    g.translate(x, y, z)
    return paint(g, color)
}

/** A thin rod between two points (poles, beams, ropes). */
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, color: string, segments = 6): THREE.BufferGeometry {
    const length = a.distanceTo(b)
    const g = new THREE.CylinderGeometry(radius, radius, length, segments)
    g.translate(0, length / 2, 0)
    const direction = b.clone().sub(a).normalize()
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction))
    g.translate(a.x, a.y, a.z)
    return paint(g, color)
}

/** One flat quad (two triangles), coloured. Winding a→b→c→d counter-clockwise from the front. */
function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: string): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]), 3))
    return paint(g, color)
}

function triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: string): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c].flatMap((v) => [v.x, v.y, v.z]), 3))
    return paint(g, color)
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export class Tent {
    /** Pad radius the terrain levels and the scenery keeps clear. */
    static readonly radius = 8
    readonly group = new THREE.Group()
    /** Where the show car stands (local), facing out. */
    private readonly showSpot = v(-0.2, DECK_TOP, 0)
    private readonly turntable: THREE.Mesh

    /**
     * `set`: the lap's own paddock from its set kit, in place of the procedural camp; `glow`, how
     * bright its lamps burn where the day doesn't turn (DayCycle lights them at night where it does).
     */
    constructor(private readonly physics: Physics, position: THREE.Vector3, readonly yaw: number, set: SetPiece | null = null, glow = 0) {
        this.group.name = 'tent'
        this.group.position.copy(position)
        this.group.rotation.y = yaw

        const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
        this.turntable = this.mesh('tent:turntable', this.turntableParts(), solid)
        this.turntable.position.copy(this.showSpot)
        this.turntable.receiveShadow = true
        this.group.add(this.turntable)

        if (set) {
            this.group.add(...pieceMeshes(set, 'tent', glow))
            for (const marker of set.markers) {
                if (marker.role === 'sign') this.group.add(signMesh('RCNG · PADDOCK', marker))
                else if (marker.role === 'light') this.group.add(this.fill(new THREE.Vector3().setFromMatrixPosition(marker.matrix)))
            }
        } else {
            const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })
            const frame = this.mesh('tent:frame', [...this.deck(), ...this.masts(), ...this.props()], solid)
            frame.castShadow = true
            frame.receiveShadow = true
            const canvas = this.mesh('tent:canvas', [...this.backdrop(), ...this.bunting()], cloth)
            canvas.castShadow = true
            canvas.receiveShadow = true
            this.group.add(frame, canvas, this.sign(), ...this.lamps())
        }
        this.addColliders(set)
    }

    /** Turn the deck's disc with the show car (the spin that shows a rear engine's lid). */
    setTurntable(yaw: number): void {
        this.turntable.rotation.y = yaw
        // The world is static (World freezes its matrices once), so the disc's has to be renewed here
        this.turntable.updateMatrix()
    }

    /** World pose for the car on the deck, dropped from `lift` m. */
    carPose(lift = 0.9): { position: THREE.Vector3; yaw: number } {
        const position = this.showSpot.clone().setY(DECK_TOP + lift).applyAxisAngle(v(0, 1, 0), this.yaw).add(this.group.position)
        return { position, yaw: this.yaw }
    }

    /**
     * A close look down into an open engine bay `ahead` m in front of the car's spot, `height`
     * m above the deck: steeply down from above the opening, now that there's no roof to stay
     * under. Returns the orbit elevation (rad) and distance (m).
     */
    bayView(ahead: number, height: number): { elevation: number; radius: number } {
        const elevation = 0.9
        // Close enough to fill the frame with the bay, far enough to keep the hood in view
        return { elevation, radius: clamp(2.9 + height * 0.3 + ahead * 0.15, 3.1, 3.9) }
    }

    private mesh(name: string, parts: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh {
        const mesh = new THREE.Mesh(mergeGeometries(parts)!, material)
        mesh.name = name
        return mesh
    }

    // ------------------------------------------------------------------ structure

    private deck(): THREE.BufferGeometry[] {
        const parts: THREE.BufferGeometry[] = []
        // Planks run front to back, alternating tone
        const width = 7.8
        const count = 13
        for (let i = 0; i < count; i++) {
            const z = -width / 2 + (i + 0.5) * (width / count)
            parts.push(box(8.4, DECK_TOP, width / count - 0.03, -0.2, DECK_TOP / 2, z, i % 2 ? COLORS.plank : COLORS.plankDark))
        }
        // Drive-off ramp at the opening
        const ramp = new THREE.BoxGeometry(1.0, 0.06, width)
        ramp.rotateZ(-Math.atan2(DECK_TOP, 1.0))
        ramp.translate(4.5, DECK_TOP / 2 - 0.02, 0)
        parts.push(paint(ramp, COLORS.plankDark))
        return parts
    }

    /** Two floodlight masts behind the backdrop's ends, and short bunting posts at the front corners. */
    private masts(): THREE.BufferGeometry[] {
        const parts: THREE.BufferGeometry[] = []
        const x0 = BACK - 0.1
        const x1 = FRONT - 0.2
        const z = HALF_WIDTH - 0.2
        for (const side of [-1, 1]) {
            parts.push(rod(v(x0, 0, side * z), v(x0, MAST, side * z), 0.07, COLORS.steel))
            // A foot plate
            parts.push(box(0.36, 0.04, 0.36, x0, 0.02, side * z, COLORS.steel))
            // Guy ropes out behind, to stakes
            const top = v(x0, MAST - 0.3, side * z)
            const stake = v(x0 - 1.6, 0, side * (z + 1.3))
            parts.push(rod(top, stake, 0.012, '#d9cfb8', 4))
            parts.push(cylinder(0.05, 0.3, stake.x, 0.1, stake.z, COLORS.steel, 5))
            // Bunting posts at the front corners, capped
            parts.push(rod(v(x1, 0, side * z), v(x1, POST, side * z), 0.05, COLORS.steel))
            parts.push(cylinder(0.08, 0.06, x1, POST + 0.03, side * z, COLORS.stripe, 8))
        }
        parts.push(rod(v(x0, BACKDROP, -z), v(x0, BACKDROP, z), 0.045, COLORS.steel))
        return parts
    }

    /** A steel disc flush in the deck under the car, with a hazard-striped rim. */
    private turntableParts(): THREE.BufferGeometry[] {
        const parts: THREE.BufferGeometry[] = []
        const top = 0.012
        parts.push(cylinder(TURNTABLE - 0.18, top, 0, top / 2, 0, '#6d7076', 40))
        // Rim: alternating yellow and black segments
        const segments = 28
        for (let i = 0; i < segments; i++) {
            const a0 = (i / segments) * Math.PI * 2
            const a1 = ((i + 1) / segments) * Math.PI * 2
            const ring = new THREE.RingGeometry(TURNTABLE - 0.2, TURNTABLE, 2, 1, a0, a1 - a0)
            ring.rotateX(-Math.PI / 2)
            ring.translate(0, top + 0.002, 0)
            parts.push(paint(ring, i % 2 ? COLORS.black : COLORS.yellow))
        }
        // Tread plates: a few raised bars across the disc, so its turning reads
        for (const dz of [-1.2, -0.4, 0.4, 1.2]) {
            const half = Math.sqrt((TURNTABLE - 0.3) ** 2 - dz * dz)
            parts.push(box(half * 2, 0.008, 0.05, 0, top + 0.004, dz, '#5a5d63'))
        }
        return parts
    }

    /** The free-standing backdrop between the masts: the team sign's wall. */
    private backdrop(): THREE.BufferGeometry[] {
        const x = BACK
        const z = HALF_WIDTH - 0.2
        return [
            quad(v(x, 0, z), v(x, 0, -z), v(x, BACKDROP, -z), v(x, BACKDROP, z), COLORS.canvas),
            // Its back, so it isn't see-through from behind
            quad(v(x - 0.02, 0, -z), v(x - 0.02, 0, z), v(x - 0.02, BACKDROP, z), v(x - 0.02, BACKDROP, -z), COLORS.canvasShade),
            // Mud skirt and a red band along the top
            quad(v(x + 0.01, 0, z), v(x + 0.01, 0, -z), v(x + 0.01, 0.45, -z), v(x + 0.01, 0.45, z), COLORS.canvasShade),
            quad(v(x + 0.01, BACKDROP - 0.18, z), v(x + 0.01, BACKDROP - 0.18, -z), v(x + 0.01, BACKDROP, -z), v(x + 0.01, BACKDROP, z), COLORS.stripe),
        ]
    }

    /** Flags: across the back between the mast tops, and down each side to the front posts. */
    private bunting(): THREE.BufferGeometry[] {
        const parts: THREE.BufferGeometry[] = []
        const colors = [COLORS.stripe, COLORS.white, COLORS.orange, COLORS.olive]
        const x0 = BACK - 0.1
        const x1 = FRONT - 0.2
        const z = HALF_WIDTH - 0.2
        const string = (a: THREE.Vector3, b: THREE.Vector3, flags: number, sag: number, offset: number) => {
            const at = (t: number) => a.clone().lerp(b, t).setY(a.y + (b.y - a.y) * t - Math.sin(Math.PI * t) * sag)
            for (let i = 0; i < flags; i++) {
                const t0 = (i + 0.1) / flags
                const t1 = (i + 0.9) / flags
                const p0 = at(t0)
                const p1 = at(t1)
                const tip = at((t0 + t1) / 2)
                tip.y -= 0.3
                parts.push(triangle(p0, p1, tip, colors[(i + offset) % colors.length]))
            }
        }
        string(v(x0, MAST - 0.25, -z), v(x0, MAST - 0.25, z), 14, 0.5, 0)
        for (const side of [-1, 1]) string(v(x0, MAST - 0.25, side * z), v(x1, POST, side * z), 12, 0.35, side > 0 ? 2 : 1)
        return parts
    }

    // ------------------------------------------------------------------ dressing

    private props(): THREE.BufferGeometry[] {
        const parts: THREE.BufferGeometry[] = []
        const y = DECK_TOP

        // Red tool chest, back left, drawers facing the car
        const chest = { x: BACK + 0.55, z: -HALF_WIDTH + 0.95 }
        parts.push(box(0.55, 0.95, 0.85, chest.x, y + 0.5, chest.z, COLORS.red))
        parts.push(box(0.5, 0.42, 0.8, chest.x - 0.02, y + 1.2, chest.z, COLORS.red))
        for (let i = 0; i < 5; i++) parts.push(box(0.02, 0.02, 0.6, chest.x + 0.285, y + 0.22 + i * 0.17, chest.z, COLORS.redDark))
        for (let i = 0; i < 2; i++) parts.push(box(0.02, 0.02, 0.6, chest.x + 0.25, y + 1.1 + i * 0.14, chest.z, COLORS.redDark))
        for (const dz of [-0.33, 0.33]) parts.push(cylinder(0.05, 0.05, chest.x + 0.15, y + 0.03, chest.z + dz, COLORS.black, 6))

        // Workbench against the back wall
        const bench = { x: BACK + 0.45, z: -1.1 }
        parts.push(box(0.7, 0.08, 1.6, bench.x, y + 0.9, bench.z, COLORS.wood))
        parts.push(box(0.6, 0.05, 1.45, bench.x, y + 0.3, bench.z, COLORS.woodDark))
        for (const dx of [-0.28, 0.28]) for (const dz of [-0.72, 0.72]) parts.push(box(0.07, 0.9, 0.07, bench.x + dx, y + 0.45, bench.z + dz, COLORS.woodDark))
        parts.push(box(0.22, 0.16, 0.3, bench.x + 0.05, y + 1.02, bench.z - 0.45, COLORS.grey)) // vise
        parts.push(box(0.3, 0.2, 0.45, bench.x, y + 1.04, bench.z + 0.35, COLORS.red)) // toolbox
        parts.push(cylinder(0.06, 0.18, bench.x + 0.1, y + 1.03, bench.z - 0.05, COLORS.yellow, 6)) // can of grease
        parts.push(box(0.36, 0.3, 0.42, bench.x, y + 0.48, bench.z + 0.35, COLORS.olive)) // crate under

        // Tire stacks: back right, and two by the front right pole
        const tire = (x: number, z: number, level: number) => {
            parts.push(cylinder(0.42, 0.28, x, y + 0.14 + level * 0.29, z, COLORS.rubber, 12))
            parts.push(cylinder(0.2, 0.29, x, y + 0.14 + level * 0.29, z, COLORS.black, 8))
        }
        for (let i = 0; i < 4; i++) tire(BACK + 0.7, HALF_WIDTH - 0.85, i)
        for (let i = 0; i < 2; i++) tire(FRONT - 1.0, HALF_WIDTH - 0.75, i)

        // Jerry cans, crates, generator
        for (const [dz, color] of [[0, COLORS.olive], [0.22, COLORS.olive], [0.44, COLORS.red]] as const) {
            parts.push(box(0.36, 0.46, 0.17, BACK + 1.45, y + 0.23, -HALF_WIDTH + 0.4 + dz, color))
        }
        parts.push(box(0.65, 0.6, 0.65, BACK + 1.55, y + 0.3, HALF_WIDTH - 0.6, COLORS.wood))
        parts.push(box(0.5, 0.45, 0.5, BACK + 1.55, y + 0.83, HALF_WIDTH - 0.6, COLORS.woodDark, 0.4))
        const gen = { x: 1.2, z: HALF_WIDTH - 0.7 }
        parts.push(box(0.75, 0.5, 0.5, gen.x, y + 0.3, gen.z, COLORS.yellow))
        parts.push(box(0.6, 0.36, 0.38, gen.x, y + 0.3, gen.z, COLORS.black))
        parts.push(box(0.2, 0.04, 0.1, gen.x + 0.18, y + 0.57, gen.z, COLORS.black))

        // Barrels outside the corners, banded
        const barrel = (x: number, z: number) => {
            parts.push(cylinder(0.3, 0.88, x, 0.44, z, COLORS.red, 12))
            for (const h of [0.22, 0.66]) parts.push(cylinder(0.305, 0.1, x, h, z, COLORS.white, 12))
        }
        barrel(FRONT + 0.6, -HALF_WIDTH - 0.6)
        barrel(FRONT + 1.15, -HALF_WIDTH - 0.3)
        barrel(BACK - 0.7, HALF_WIDTH + 0.4)
        return parts
    }

    private sign(): THREE.Mesh {
        const canvas = document.createElement('canvas')
        canvas.width = 1024
        canvas.height = 160
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#e0241b'
        ctx.fillRect(0, 0, 1024, 160)
        ctx.fillStyle = '#ffffff'
        ctx.font = '900 92px Archivo, system-ui, sans-serif'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.fillText('RCNG · PADDOCK', 512, 86)
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.53), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7 }))
        sign.name = 'tent:sign'
        sign.position.set(BACK + 0.03, BACKDROP - 0.58, 0)
        sign.rotation.y = Math.PI / 2
        return sign
    }

    /** Floodlight heads on the masts, aimed at the show car, and a warm fill over the deck. */
    private lamps(): THREE.Object3D[] {
        const housing = new THREE.MeshStandardMaterial({ color: '#2b2c30', roughness: 0.6, metalness: 0.3 })
        const lens = new THREE.MeshStandardMaterial({ color: '#fff1cc', emissive: '#ffcf80', emissiveIntensity: 2.5 })
        const objects: THREE.Object3D[] = []
        const x0 = BACK - 0.1
        for (const side of [-1, 1]) {
            const head = new THREE.Group()
            head.position.set(x0 + 0.12, MAST - 0.05, side * (HALF_WIDTH - 0.2))
            head.lookAt(this.showSpot.clone().setY(1))
            const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.2), housing)
            const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.22), lens)
            glow.position.z = 0.101
            head.add(box, glow)
            objects.push(head)
        }
        objects.push(this.fill(v(-1.6, 3.4, 0)))
        return objects
    }

    /** One warm fill light for the deck (no shadows: the sun does those). */
    private fill(position: THREE.Vector3): THREE.PointLight {
        const light = new THREE.PointLight('#ffc77a', 34, 14, 1.6)
        light.position.copy(position)
        return light
    }

    // ------------------------------------------------------------------ physics

    private addColliders(set: SetPiece | null): void {
        const q = new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), this.yaw)
        const rotation = { x: q.x, y: q.y, z: q.z, w: q.w }
        const world = (local: THREE.Vector3) => local.applyQuaternion(q).add(this.group.position)
        const fixedBox = (half: [number, number, number], center: THREE.Vector3, surface?: 'asphalt') =>
            this.physics.addFixedBox({ halfExtents: half, position: world(center), rotation, surface })

        fixedBox([4.2, DECK_TOP / 2, 3.9], v(-0.2, DECK_TOP / 2, 0), 'asphalt')
        const ramp = new THREE.Quaternion().setFromAxisAngle(v(0, 0, 1), -Math.atan2(DECK_TOP, 1.0)).premultiply(q)
        this.physics.addFixedBox({
            halfExtents: [0.5, 0.03, 3.9],
            position: world(v(4.5, DECK_TOP / 2 - 0.02, 0)),
            rotation: { x: ramp.x, y: ramp.y, z: ramp.z, w: ramp.w },
            surface: 'asphalt',
        })
        if (set) {
            this.group.updateMatrix()
            addPieceColliders(this.physics, set, this.group.matrix)
            return
        }
        fixedBox([0.06, BACKDROP / 2, HALF_WIDTH], v(BACK - 0.05, BACKDROP / 2, 0))
        fixedBox([0.3, 0.7, 0.45], v(BACK + 0.55, DECK_TOP + 0.7, -HALF_WIDTH + 0.95)) // chest
        fixedBox([0.38, 0.5, 0.85], v(BACK + 0.45, DECK_TOP + 0.5, -1.1)) // bench
        for (const z of [-HALF_WIDTH + 0.2, HALF_WIDTH - 0.2]) {
            const p = world(v(FRONT - 0.2, POST / 2, z))
            this.physics.addFixedCylinder({ x: p.x, y: p.y, z: p.z }, POST / 2, 0.08)
        }
        const stack = world(v(BACK + 0.7, 0.7, HALF_WIDTH - 0.85))
        this.physics.addFixedCylinder({ x: stack.x, y: stack.y, z: stack.z }, 0.7, 0.42)
        const front = world(v(FRONT - 1.0, 0.4, HALF_WIDTH - 0.75))
        this.physics.addFixedCylinder({ x: front.x, y: front.y, z: front.z }, 0.4, 0.42)
    }
}
