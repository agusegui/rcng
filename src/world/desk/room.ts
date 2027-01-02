// The studio the desks stand in, at their own scale (1 cm = 1.5 m): a wall of window where the sun comes
// from, shelves, a pinboard, posters, a wooden floor 73 cm down. It is built and lit once as the map
// loads, then photographed from between the desks with a wide-open lens into two cube maps, and only the
// pictures are kept: that soft room behind sharp little cars is what says they're miniatures.
//
//   by window   what daylight does to the room: the sun's patches on the floor, the sky outside
//   by lamp     what its own lamps do, and the city's lights after dark
//
// The day mixes the two (DayCycle, through `daylight`), so dusk reddens the one as the other comes up.
// They are drawn on a box the room's true size, so the walls slide past as they should when a car drives
// along the desk, and the same picture is what steel, lacquer and glass reflect.

import * as THREE from 'three/webgpu'
import { daylight } from '../../render/DayCycle'
import { mulberry32 } from '../noise'
import { bar, finish, finishMaterial, Parts, type Finish } from './parts'
import { posters } from './textures'
import { CM } from './types'

const { attribute, cubeTexture, float, normalize, positionWorld, positionLocal, uniform, uniformArray, vec3, cross, Fn, Loop, int } = THREE.TSL

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** The floor under the desktop's own height. */
export const FLOOR = 73 * CM
/** The walls (x, z), and the ceiling 2.75 m over the floor. */
const WALL = { west: -400, east: 510, north: -185, south: 520 }
const CEILING = 2.75 * 100 * CM - FLOOR
/** The window, in the west wall: z and y. */
const WINDOW = { from: -130, to: 400, sill: -8, head: 268 }
/** Where the picture is taken from: over the gap between the desks. */
const LENS = v(30, 26, 0)
const SIZE = 1024
/** How wide the lens is open: what a point of light far off spreads to (radians, half its disc). */
const BLUR = 0.017
const TAPS = 72

export class Room {
    readonly mesh: THREE.Mesh
    /** What the desk's things reflect; taken again when the light has changed enough to see. */
    readonly reflection: THREE.Texture
    private readonly day = uniform(new THREE.Color(1, 1, 1))
    private readonly lamps = uniform(0)
    private readonly scene = new THREE.Scene()
    private readonly generator: THREE.PMREMGenerator
    private readonly target: THREE.RenderTarget
    private shown = -1
    private shownAt = 0

    constructor(renderer: THREE.WebGPURenderer) {
        const [byWindow, byLamp] = photograph(renderer)
        const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false })
        const ray = normalize(positionWorld.sub(vec3(LENS.x, LENS.y, LENS.z)))
        material.colorNode = cubeTexture(byWindow.texture, ray).rgb.mul(this.day).add(cubeTexture(byLamp.texture, ray).rgb.mul(this.lamps))
        const [w, h, d] = [WALL.east - WALL.west, CEILING + FLOOR, WALL.south - WALL.north]
        const box = new THREE.BoxGeometry(w, h, d).translate((WALL.east + WALL.west) / 2, (CEILING - FLOOR) / 2, (WALL.south + WALL.north) / 2)
        this.mesh = new THREE.Mesh(box, material)
        this.mesh.name = 'desk:room'
        this.mesh.frustumCulled = false
        this.scene.add(new THREE.Mesh(box, material))
        this.generator = new THREE.PMREMGenerator(renderer)
        this.light()
        this.target = this.generator.fromScene(this.scene, 0, 1, 2000, { position: LENS }) as unknown as THREE.RenderTarget
        this.reflection = this.target.texture
        this.shown = this.key()
    }

    private key(): number {
        return Math.round(daylight.lamps * 16) * 100 + Math.round(daylight.outside.r * 16)
    }

    private light(): void {
        this.day.value.copy(daylight.outside)
        this.lamps.value = daylight.lamps
    }

    /** Each frame: the room in the hour's light. */
    update(): void {
        this.light()
        const key = this.key()
        // A few times a second at most, while the light is changing: each one is a good part of a frame
        const now = performance.now()
        if (key === this.shown || now - this.shownAt < 300) return
        this.shown = key
        this.shownAt = now
        this.generator.fromScene(this.scene, 0, 1, 2000, { position: LENS, renderTarget: this.target } as never)
    }
}

/** Build the studio, light it two ways, and take both pictures. */
function photograph(renderer: THREE.WebGPURenderer): [THREE.CubeRenderTarget, THREE.CubeRenderTarget] {
    const scene = new THREE.Scene()
    const mine: { dispose(): void }[] = []
    const keep = <T extends { dispose(): void }>(thing: T): T => (mine.push(thing), thing)
    const solid = new THREE.Mesh(keep(furnish()), keep(finishMaterial()))
    solid.castShadow = solid.receiveShadow = true
    scene.add(solid)

    // Two things that shine by themselves, each in its own picture
    const shine = (parts: Parts) => {
        const material = keep(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }))
        // `finish` carries how bright each thing is, since a colour stops at white
        material.colorNode = attribute<'vec3'>('color', 'vec3').mul(attribute<'vec2'>('finish', 'vec2').x)
        const mesh = new THREE.Mesh(keep(parts.merge()!), material)
        scene.add(mesh)
        return mesh
    }
    const outdoors = shine(outside())
    const indoors = shine(lights())
    const art = posters()
    keep(art)
    for (const [cell, x, y, w, h, wall] of POSTERS) {
        const sheet = keep(new THREE.PlaneGeometry(w, h))
        const at = sheet.getAttribute('uv')
        for (let i = 0; i < at.count; i++) at.setXY(i, (cell + at.getX(i)) / 4, at.getY(i))
        const mesh = new THREE.Mesh(sheet, keep(new THREE.MeshStandardNodeMaterial({ map: art, roughness: 0.8 })))
        if (wall === 'north') mesh.position.set(x, y, WALL.north + 3.4)
        else {
            mesh.position.set(x, y, WALL.south - 3.4)
            mesh.rotation.y = Math.PI
        }
        mesh.receiveShadow = true
        scene.add(mesh)
    }

    // The desks themselves, unseen from between them, but what's under them is in their shade
    const unseen = keep(new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false }))
    for (const [x, w] of [[-77.5, 225], [149, 200]]) {
        const top = new THREE.Mesh(keep(new THREE.BoxGeometry(w, 3, 135)), unseen)
        top.position.set(x, -4, 0)
        top.castShadow = true
        scene.add(top)
    }

    const fill = new THREE.HemisphereLight('#f4f1ea', '#a98058', 0)
    scene.add(fill)
    const by: { light: THREE.Light; window: number; lamp: number }[] = [{ light: fill, window: 0.95, lamp: 0.16 }]
    const sun = new THREE.DirectionalLight('#ffe9c8', 0)
    sun.position.set(-700, 560, 190)
    sun.target.position.set(60, -FLOOR, 90)
    Object.assign(sun.shadow.camera, { left: -520, right: 520, top: 420, bottom: -420, near: 50, far: 1900 })
    sun.shadow.mapSize.set(2048, 2048)
    by.push({ light: sun, window: 3.1, lamp: 0 })
    // The sky's light comes in from all over the window: three places on it stand for the rest
    for (const z of [-60, 130, 320]) {
        const pane = new THREE.SpotLight('#e9f0ff', 0, 0, 1.45, 1, 0.75)
        pane.position.set(WALL.west + 6, 150, z)
        pane.target.position.set(WALL.west + 400, 60, z)
        pane.shadow.mapSize.set(1024, 1024)
        pane.shadow.camera.near = 8
        pane.shadow.camera.far = 1200
        by.push({ light: pane, window: 62, lamp: 0 })
    }
    for (const [x, y, z, strength] of LAMPS) {
        const bulb = new THREE.PointLight('#ffc07a', 0, 0, 1)
        bulb.position.set(x, y, z)
        bulb.shadow.mapSize.set(512, 512)
        bulb.shadow.camera.near = 4
        bulb.shadow.camera.far = 1200
        by.push({ light: bulb, window: 0, lamp: strength })
    }
    for (const { light } of by) {
        scene.add(light)
        if (light instanceof THREE.HemisphereLight) continue
        light.castShadow = true
        if ('target' in light) scene.add((light as THREE.SpotLight).target)
        Object.assign((light as THREE.SpotLight).shadow, { bias: -0.002, normalBias: 1.2, radius: 4 })
    }

    const raw = keep(new THREE.CubeRenderTarget(SIZE, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }))
    const camera = new THREE.CubeCamera(2, 3000, raw as never)
    camera.position.copy(LENS)
    scene.add(camera)
    const before = { mapping: renderer.toneMapping, exposure: renderer.toneMappingExposure }
    renderer.toneMapping = THREE.NoToneMapping
    renderer.toneMappingExposure = 1
    const pictures = (['window', 'lamp'] as const).map((which) => {
        for (const entry of by) entry.light.intensity = entry[which]
        outdoors.visible = which === 'window'
        indoors.visible = which === 'lamp'
        camera.update(renderer as never, scene)
        return defocus(renderer, raw)
    })
    renderer.toneMapping = before.mapping
    renderer.toneMappingExposure = before.exposure
    for (const thing of mine) thing.dispose()
    for (const { light } of by) light.dispose()
    return pictures as [THREE.CubeRenderTarget, THREE.CubeRenderTarget]
}

/** The same picture through an open lens: every point of it spread to an even disc, so lamps far off turn to soft coins. */
function defocus(renderer: THREE.WebGPURenderer, from: THREE.CubeRenderTarget): THREE.CubeRenderTarget {
    const spiral = Array.from({ length: TAPS }, (_, i) => {
        const r = Math.sqrt((i + 0.5) / TAPS) * BLUR
        return new THREE.Vector2(Math.cos(i * 2.39996) * r, Math.sin(i * 2.39996) * r)
    })
    const taps = uniformArray(spiral, 'vec2')
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false })
    material.colorNode = Fn(() => {
        const ray = normalize(positionLocal)
        const side = normalize(cross(ray, vec3(0.31, 0.9, 0.29)))
        const up = cross(side, ray)
        const sum = vec3(0).toVar()
        Loop({ start: int(0), end: int(TAPS), type: 'int', condition: '<' }, ({ i }: { i: THREE.Node<'int'> }) => {
            const tap = taps.element(i) as unknown as THREE.Node<'vec2'>
            sum.addAssign(cubeTexture(from.texture, ray.add(side.mul(tap.x)).add(up.mul(tap.y))).level(float(2.2)).rgb)
        })
        return sum.div(TAPS)
    })()
    const scene = new THREE.Scene()
    const ball = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), material)
    scene.add(ball)
    const out = new THREE.CubeRenderTarget(SIZE, { type: THREE.HalfFloatType })
    const camera = new THREE.CubeCamera(1, 20, out as never)
    scene.add(camera)
    camera.update(renderer as never, scene)
    ball.geometry.dispose()
    material.dispose()
    return out
}

// ------------------------------------------------------------------ what's in it

/** Lamps: three over the desks, one on the cabinet, one standing in the corner. x, y, z, strength. */
const LAMPS: [x: number, y: number, z: number, strength: number][] = [
    [-95, 168, 40, 62],
    [150, 168, 40, 62],
    [-170, 46, 480, 46],
    [455, 92, 455, 52],
]
/** Which poster, its middle on the wall (x, y), and its size. */
const POSTERS: [cell: number, x: number, y: number, w: number, h: number, wall: 'north' | 'south'][] = [
    [0, 262, 132, 126, 168, 'north'],
    [1, -60, 150, 68, 90, 'north'],
    [2, 20, 146, 68, 90, 'north'],
    [3, 100, 152, 68, 90, 'north'],
    [1, 30, 128, 105, 140, 'south'],
    [3, 160, 128, 105, 140, 'south'],
]

const OAK: Finish = [0.62, 0]

/** Everything solid: walls, floor, shelves and what's on them. */
function furnish(): THREE.BufferGeometry {
    const parts = new Parts()
    const random = mulberry32(77)
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
    /** A box between two corners. */
    const block = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string, of: Finish = finish.paper) =>
        parts.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, of, new THREE.Matrix4().setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    const { west, east, north, south } = WALL
    const PLASTER = '#e9e3d7'

    // The floor: oak boards 18 cm wide, each its own tone, a hair between them
    block(west, -FLOOR - 6, north, east, -FLOOR - 1, south, '#4a3220')
    for (let z = north; z < south; z += 27)
        for (let x = west - random() * 200; x < east; ) {
            const long = 180 + random() * 190
            const tone = new THREE.Color('#b0855a').multiplyScalar(0.8 + random() * 0.36)
            block(Math.max(west, x + 0.5), -FLOOR - 1, z + 0.5, Math.min(east, x + long), -FLOOR, Math.min(south, z + 26.5), `#${tone.getHexString()}`, OAK)
            x += long
        }
    // A rug under the chairs
    block(-210, -FLOOR, 60, 300, -FLOOR + 1.6, 330, '#c9bfae', finish.cloth)
    for (let x = -196; x < 290; x += 24) block(x, -FLOOR + 1.6, 66, x + 8, -FLOOR + 1.8, 324, '#8f3a2c', finish.cloth)

    // Ceiling with its beams, and the walls; the window is the hole in the west one
    block(west, CEILING, north, east, CEILING + 6, south, '#f2eee6')
    for (let x = -300; x < east; x += 200) block(x - 11, CEILING - 24, north, x + 11, CEILING, south, '#ddd5c6')
    block(west, -FLOOR, north - 8, east, CEILING, north, PLASTER)
    block(west, -FLOOR, south, east, CEILING, south + 8, '#d9d1c2')
    block(east, -FLOOR, north, east + 8, CEILING, south, '#dfd7c9')
    block(west - 16, -FLOOR, north, west, WINDOW.sill, south, PLASTER)
    block(west - 16, WINDOW.head, north, west, CEILING, south, PLASTER)
    block(west - 16, WINDOW.sill, north, west, WINDOW.head, WINDOW.from, PLASTER)
    block(west - 16, WINDOW.sill, WINDOW.to, west, WINDOW.head, south, PLASTER)
    for (const [x0, z0, x1, z1] of [[west, north, east, north + 2.5], [west, south - 2.5, east, south], [east - 2.5, north, east, south]]) block(x0, -FLOOR, z0, x1, -FLOOR + 16, z1, '#f4f1ea')

    // Black steel bars across the window, a deep sill, and what stands on it
    const panes = 6
    for (let i = 0; i <= panes; i++) {
        const z = WINDOW.from + ((WINDOW.to - WINDOW.from) * i) / panes
        block(west - 9, WINDOW.sill, z - (i % 3 ? 2.2 : 4.5), west - 3, WINDOW.head, z + (i % 3 ? 2.2 : 4.5), '#1d1e20', finish.enamel)
    }
    for (const y of [WINDOW.sill + 2, 86, 180, WINDOW.head - 2]) block(west - 9, y - 2.4, WINDOW.from, west - 3, y + 2.4, WINDOW.to, '#1d1e20', finish.enamel)
    block(west - 4, WINDOW.sill - 5, WINDOW.from - 8, west + 30, WINDOW.sill, WINDOW.to + 8, '#f2eee6')
    for (let z = WINDOW.from + 12; z < WINDOW.to; z += 9) block(west + 4, -FLOOR + 14, z, west + 16, WINDOW.sill - 18, z + 6, '#eeeae1', finish.enamel)

    /** A run of books and boxes along a shelf: `place` turns a distance along it, a depth and a height into a box. */
    const COVERS = ['#c8281d', '#1f2023', '#f1ede4', '#e0a52c', '#2f4f7a', '#2c6e57', '#d9d2c4', '#8c3b2a', '#40454c', '#e9e4d8', '#b9b2a2', '#d86b3a']
    const fill = (length: number, high: number, place: (a0: number, a1: number, deep: number, tall: number, color: string) => void) => {
        let a = 4
        while (a < length - 10) {
            const kind = random()
            if (kind < 0.7) {
                // Standing books, a family of heights
                const base = high * (0.5 + random() * 0.3)
                for (let n = 3 + Math.floor(random() * 11); n > 0 && a < length - 6; n--) {
                    const wide = 2.2 + random() * 4.6
                    place(a, a + wide - 0.25, 24 + random() * 12, Math.min(high - 3, base * (0.86 + random() * 0.3)), pick(COVERS))
                    a += wide
                }
            } else if (kind < 0.86) {
                const wide = 34 + random() * 22
                if (a + wide < length - 4) place(a, a + wide, 38, high * (0.45 + random() * 0.25), pick(['#cdb491', '#e6e0d3', '#2a2b2e', '#c8281d']))
                a += wide + 3
            }
            a += 4 + random() * 16
        }
    }

    // East: shelves from the floor nearly to the ceiling, white, a steel frame
    const DEEP = 44
    const shelves = { from: -150, to: 330, step: 52 }
    block(east - 2, -FLOOR, shelves.from, east, 240, shelves.to, '#c9c1b2')
    for (let z = shelves.from; z <= shelves.to; z += 120) block(east - DEEP, -FLOOR, z - 1.5, east, 246, z + 1.5, '#232427', finish.enamel)
    for (let y = -FLOOR + 8; y < 250; y += shelves.step) {
        block(east - DEEP, y - 3, shelves.from, east, y, shelves.to, '#efebe2')
        for (let z = shelves.from; z < shelves.to; z += 120) if (y < 200) fill(117, shelves.step - 5, (a0, a1, deep, tall, color) => block(east - deep - 4, y, z + 2 + a0, east - 4, y + tall, z + 2 + a1, color, finish.card))
    }
    // and a door beside them
    block(east - 3, -FLOOR, 372, east, 198, 502, '#f5f2eb')
    block(east - 6, -FLOOR, 380, east - 2, 190, 494, '#c8281d', finish.lacquer)
    parts.add(bar(16, 1.6, 10), '#c9ccd0', finish.steel, new THREE.Matrix4().setPosition(east - 12, 40, 392))

    // North, behind the desks: a cork board of work in progress, two shelves, the big poster's frame
    block(-340, 54, north, -130, 196, north + 3, '#f4f1ea')
    block(-335, 59, north + 3, -135, 191, north + 4, '#c39a6b', finish.card)
    for (let i = 0; i < 34; i++) {
        const [w, h] = pick([[22, 30], [30, 22], [16, 22], [11, 11], [42, 30]])
        const [x, y] = [-328 + random() * (186 - w), 64 + random() * (120 - h)]
        const ink = pick(['#f6f3ec', '#f6f3ec', '#f6f3ec', '#ecc94b', '#c8281d', '#257a5c', '#c8763a', '#34507c', '#1f2023'])
        block(x, y, north + 4 + i * 0.02, x + w, y + h, north + 4.3 + i * 0.05, ink)
        if (ink === '#f6f3ec') for (let k = 0; k < 4; k++) block(x + 2, y + h - 4 - k * 3.4, north + 4.4 + i * 0.05, x + w * (0.4 + random() * 0.5), y + h - 3 - k * 3.4, north + 4.5 + i * 0.05, '#8d8a83')
    }
    block(194, 43, north, 330, 221, north + 3, '#1f2023', finish.enamel)
    for (const x of [-60, 20, 100]) block(x - 36, 102, north, x + 36, 198, north + 2.6, '#26272a', finish.enamel)
    for (const y of [46]) {
        block(-110, y - 3.5, north, 170, y, north + 30, '#b98c5c', OAK)
        fill(278, 42, (a0, a1, deep, tall, color) => block(-109 + a0, y, north + 1, -109 + a1, y + tall, north + 1 + Math.min(28, deep), color, finish.card))
    }
    // A plan chest under them
    block(-330, -FLOOR, north + 2, -150, -FLOOR + 108, north + 92, '#3a3c40', finish.enamel)
    for (let k = 0; k < 7; k++) {
        block(-327, -FLOOR + 6 + k * 14.4, north + 92, -153, -FLOOR + 18.6 + k * 14.4, north + 93, '#46494e', finish.enamel)
        for (const x of [-290, -195]) block(x, -FLOOR + 11 + k * 14.4, north + 93, x + 14, -FLOOR + 13 + k * 14.4, north + 95, '#c9ccd0', finish.steel)
    }

    // South, across the room: a long walnut cabinet, the frames over it, an armchair
    block(-300, -FLOOR + 22, south - 66, 210, 2, south, '#6e4526', OAK)
    for (let k = 0; k < 4; k++) block(-297 + k * 127, -FLOOR + 25, south - 67, -172 + k * 127, -1, south - 66, '#7c5030', OAK)
    for (const x of [-280, 190]) block(x - 3, -FLOOR, south - 60, x + 3, -FLOOR + 22, south - 6, '#1f2023', finish.enamel)
    block(-90, 2, south - 58, -28, 16, south - 10, '#2b2c2f', finish.plastic) // a record player
    parts.add(new THREE.CylinderGeometry(21, 21, 1.5, 40), '#141416', finish.plastic, new THREE.Matrix4().setPosition(-64, 17, south - 34))
    for (const x of [-250, 185]) block(x - 16, 2, south - 46, x + 16, 52, south - 12, '#201c19', finish.cloth) // speakers
    fill(90, 40, (a0, a1, deep, tall, color) => block(60 + a0, 2, south - 8 - deep, 60 + a1, 2 + tall, south - 8, color, finish.card))
    for (const x of [30, 160]) block(x - 57, 52, south - 3, x + 57, 204, south, '#1f2023', finish.enamel)
    block(300, -FLOOR + 30, 330, 410, -FLOOR + 66, 430, '#8c9a8e', finish.cloth)
    block(300, -FLOOR + 50, 420, 410, 8, 444, '#8c9a8e', finish.cloth)
    for (const x of [290, 410]) block(x, -FLOOR + 26, 330, x + 14, -FLOOR + 90, 440, '#82907f', finish.cloth)

    // The lamps' own bodies: two shades on long cords, one on the cabinet, one standing in the corner
    for (const x of [LAMPS[0][0], LAMPS[1][0]]) {
        const shade = new THREE.LatheGeometry([[3, 20], [5, 17], [20, 9], [31, -6], [32, -8], [30.5, -8], [19, 7]].map(([a, b]) => new THREE.Vector2(a, b)), 40)
        parts.add(shade, '#c8281d', finish.enamel, new THREE.Matrix4().setPosition(x, 176, 40))
        block(x - 0.6, 194, 39.4, x + 0.6, CEILING, 40.6, '#1d1e20')
    }
    parts.add(new THREE.CylinderGeometry(3, 9, 24, 24), '#f1ede4', finish.gloss, new THREE.Matrix4().setPosition(-170, 14, 480))
    parts.add(new THREE.CylinderGeometry(1.2, 1.2, 180, 10), '#1d1e20', finish.enamel, new THREE.Matrix4().setPosition(455, -FLOOR + 90, 455))
    parts.add(new THREE.CylinderGeometry(16, 18, 3, 30), '#1d1e20', finish.enamel, new THREE.Matrix4().setPosition(455, -FLOOR + 1.5, 455))
    return parts.merge()!
}

/** Past the window by day: a bright hazy sky over a few rooftops. */
function outside(): Parts {
    const parts = new Parts()
    const random = mulberry32(5)
    const sky = new THREE.PlaneGeometry(1, 1)
    for (let i = 0; i < 12; i++) {
        const t = i / 11
        const tone = new THREE.Color('#fbf3e4').lerp(new THREE.Color('#b9d2ee'), t)
        parts.add(sky.clone().rotateY(Math.PI / 2).scale(1, 130, 4000), `#${tone.getHexString()}`, [3 - t * 0.6, 0], new THREE.Matrix4().setPosition(-1900, -300 + i * 125, 100))
    }
    for (const [x, tone, low] of [[-1700, '#c3cad0', 60], [-1350, '#a3a9ad', 10], [-1000, '#8b8a86', -60]] as const)
        for (let z = -1400; z < 1600; ) {
            const wide = 90 + random() * 200
            const top = low + random() * 170
            parts.add(new THREE.BoxGeometry(90, 700, wide - 6), tone, [1.5 + random() * 0.35, 0], new THREE.Matrix4().setPosition(x, top - 350, z + wide / 2))
            z += wide
        }
    return parts
}

/** What shines once it's dark: bulbs and lampshades, and the city's windows outside. */
function lights(): Parts {
    const parts = new Parts()
    const random = mulberry32(9)
    for (const [i, [x, y, z]] of LAMPS.entries()) {
        if (i < 2) parts.add(new THREE.SphereGeometry(6, 16, 12), '#ffd9a0', [14, 0], new THREE.Matrix4().setPosition(x, y, z))
        else parts.add(new THREE.CylinderGeometry(15, 24, 32, 32, 1, true), '#ffcf96', [3.4, 0], new THREE.Matrix4().setPosition(x, y, z))
    }
    const sky = new THREE.PlaneGeometry(4000, 1500).rotateY(Math.PI / 2)
    parts.add(sky, '#22345e', [0.55, 0], new THREE.Matrix4().setPosition(-1890, 350, 100))
    const windows = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2)
    const hues = ['#ffc06a', '#ffd9a0', '#ff9d4d', '#ffe9c9', '#9cc4ff', '#ff6a4a']
    for (let i = 0; i < 260; i++) {
        const far = random()
        const size = 7 + random() * 9
        parts.add(windows.clone().scale(1, size, size * 0.8), hues[Math.floor(random() ** 1.6 * hues.length)], [3 + random() ** 3 * 20, 0], new THREE.Matrix4().setPosition(-960 - far * 700, -170 + random() ** 1.5 * 330, -1200 + random() * 2700))
    }
    return parts
}
