// The photographer's corner: a 35 mm camera, its film and its prints, at their real sizes.

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Bench } from './bench'
import { finish, on, plate, type Finish } from './parts'
import { film as filmStrip, words } from './textures'
import { CM, type Lie, type RollDef } from './types'

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const CHROME = '#c3c5c7'
const LEATHER = '#1e1f21'
const BLACK = '#17181a'
const satin: Finish = [0.42, 0.7]

/** A round thing standing on `frame`'s y = `y`. */
const disc = (radius: number, height: number, sides = 32, top = radius) => new THREE.CylinderGeometry(top, radius, height, sides)

/** A single-lens reflex, 14 cm wide, standing on its base: leatherette between two chromed plates, the lens toward local +z. */
export function camera(bench: Bench, at: Lie): void {
    const { parts } = bench
    const frame = bench.frame(at)
    const [W, D] = [20.6, 4.9]
    const BASE = 1.3
    const TOP = 9.6
    parts.add(plate(W, D, BASE, 2.1, 0.12, 8), CHROME, satin, frame)
    parts.add(plate(W - 0.1, D - 0.1, TOP - BASE, 2.05, 0.02, 8), LEATHER, finish.rubber, on(frame, 0, BASE, 0))
    parts.add(plate(W, D, 1.9, 2.1, 0.16, 8), CHROME, satin, on(frame, 0, TOP, 0))
    // The prism's hump over the lens, its sides cut back, the eyepiece behind
    const hump = new THREE.Shape([v2(-3.7, 0), v2(3.7, 0), v2(2.1, 2.5), v2(-2.1, 2.5)])
    const prism = new THREE.ExtrudeGeometry(hump, { depth: 4.5, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.14, bevelSegments: 2 })
    parts.add(prism, CHROME, satin, on(frame, 0, TOP + 1.8, -2.1), true)
    parts.add(new THREE.BoxGeometry(1.7, 0.16, 1.9), BLACK, finish.plastic, on(frame, 0, TOP + 4.5, -0.4))
    parts.add(new THREE.BoxGeometry(3, 2, 0.5), BLACK, finish.rubber, on(frame, 0, TOP + 2.2, -2.5))
    // Dials: rewind crank, shutter speeds, the wind lever, the release
    const top = TOP + 1.9
    const knurled = (x: number, z: number, radius: number, height: number, y = top) => {
        parts.add(disc(radius, height, 36), CHROME, finish.steel, on(frame, x, y + height / 2, z))
        for (let i = 0; i < 30; i++) {
            const a = (i / 30) * Math.PI * 2
            parts.add(new THREE.BoxGeometry(0.08, height * 0.8, 0.1), '#8d9093', finish.steel, on(frame, x + Math.cos(a) * radius, y + height / 2, z + Math.sin(a) * radius, 0, -a))
        }
    }
    knurled(-7.7, 0, 1.55, 0.75)
    parts.add(plate(2.5, 0.5, 0.18, 0.2, 0.04), CHROME, finish.steel, on(frame, -7.7, top + 0.75, 0, 0, 0.5))
    knurled(5.4, 0.1, 1.3, 0.95)
    parts.add(disc(1.12, 0.04, 28), BLACK, finish.enamel, on(frame, 5.4, top + 0.97, 0.1))
    knurled(8.3, -0.4, 1.05, 0.5)
    parts.add(plate(3.7, 0.72, 0.24, 0.34, 0.06), CHROME, finish.steel, on(frame, 8.9, top + 0.5, -1.2, 0, 0.5))
    parts.add(disc(0.42, 0.5, 20), CHROME, finish.steel, on(frame, 7.3, top + 0.25, 1.4))
    // Front: the self-timer, a flash socket, the strap's lugs
    parts.add(plate(0.8, 2.6, 0.35, 0.38, 0.08), CHROME, finish.steel, on(frame, 6.9, 5.2, D / 2, Math.PI / 2))
    parts.add(disc(0.7, 0.4, 24), CHROME, finish.steel, on(frame, 6.9, 6.3, D / 2 + 0.25, Math.PI / 2))
    for (const side of [-1, 1]) {
        const ring = new THREE.TorusGeometry(0.55, 0.12, 8, 18)
        parts.add(ring, CHROME, finish.steel, on(frame, side * (W / 2 + 0.4), 9, 0.3))
    }

    // The lens: mount, aperture ring, a ribbed focus ring, the filter thread, and glass
    const axis = (z: number, depth: number) => on(frame, 0, 5.6, D / 2 + z + depth / 2, Math.PI / 2)
    const ring = (z: number, depth: number, radius: number, color: string, f: Finish, front = radius) => parts.add(disc(radius, depth, 48, front), color, f, axis(z, depth))
    ring(0, 0.6, 4.7, CHROME, finish.steel)
    ring(0.6, 1, 4.3, BLACK, finish.enamel)
    ring(1.6, 0.5, 4.45, CHROME, satin)
    ring(2.1, 2.3, 4.5, BLACK, finish.rubber)
    for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2
        parts.add(new THREE.BoxGeometry(0.22, 0.3, 2.1), '#232427', finish.rubber, on(frame, Math.cos(a) * 4.55, 5.6 + Math.sin(a) * 4.55, D / 2 + 3.25, 0, 0, a + Math.PI / 2))
    }
    ring(4.4, 1.1, 4.25, BLACK, finish.enamel)
    const barrel = new THREE.LatheGeometry([v2(3.1, 0), v2(3.8, 0.8), v2(4.25, 0.8), v2(4.25, 0)], 48)
    parts.add(barrel, BLACK, finish.enamel, on(frame, 0, 5.6, D / 2 + 5.3, Math.PI / 2))
    // The coated front element: a shallow dome that picks up the window
    const dome = new THREE.SphereGeometry(5.2, 40, 10, 0, Math.PI * 2, 0, Math.asin(3.1 / 5.2))
    dome.translate(0, -5.2 * Math.cos(Math.asin(3.1 / 5.2)), 0)
    const glass = new THREE.MeshPhysicalMaterial({ color: '#1b1026', roughness: 0.04, metalness: 0, iridescence: 1, iridescenceIOR: 1.7, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 420 })
    bench.mesh('lens', dome.applyMatrix4(on(frame, 0, 5.6, D / 2 + 5.35, Math.PI / 2)), glass)
    const print = (text: string, place: THREE.Matrix4, w: number, h: number, ink: string) => {
        const geometry = new THREE.PlaneGeometry(w, h).applyMatrix4(place)
        bench.mesh(`camera:${text}`, geometry, new THREE.MeshStandardMaterial({ color: ink, map: words(text, 512, Math.round((512 * h) / w)), transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }))
    }
    print('RCNG', on(frame, 0, TOP + 3.05, 2.58), 3.4, 1, BLACK)

    bench.solid(frame, [W / 2, TOP / 2 + 1, D / 2], 0, TOP / 2 + 1, 0)
    bench.solid(frame, [3.6, 1.4, 2.2], 0, TOP + 3, 0)
    bench.solid(frame, [4.3, 4.3, 3.2], 0, 5.6, D / 2 + 3)
}

const v2 = (x: number, y: number) => new THREE.Vector2(x, y)
/** A canister: 25 mm across, 47 mm between its caps, and the spool's nub. */
const CAN = { r: 1.85, h: 7, nub: 0.75 }

/** A roll of film: standing, lying, or lying with its film pulled out flat along local +x. */
export function roll(bench: Bench, def: RollDef, strips: THREE.BufferGeometry[]): void {
    const { parts } = bench
    const base = bench.frame(def)
    const down = def.lying || def.film !== undefined
    // Lying: its axis across local z
    const can = down ? on(base, 0, CAN.r, -CAN.h / 2, Math.PI / 2) : base
    const at = (y: number) => on(can, 0, y, 0)
    parts.add(disc(CAN.r, CAN.h - 0.7, 40), def.color, finish.lacquer, at(CAN.h / 2))
    parts.add(disc(CAN.r + 0.015, 1.5, 40), BLACK, finish.lacquer, at(CAN.h * 0.66))
    parts.add(disc(CAN.r + 0.02, 0.28, 40), '#f3f0e9', finish.lacquer, at(CAN.h * 0.42))
    for (const y of [0.18, CAN.h - 0.18]) parts.add(disc(CAN.r + 0.09, 0.36, 40), BLACK, finish.enamel, at(y))
    parts.add(disc(0.72, CAN.nub, 24), BLACK, finish.plastic, at(CAN.h + CAN.nub / 2))
    parts.add(disc(0.4, 0.02, 16), '#3a3b3e', finish.plastic, at(CAN.h + CAN.nub + 0.01))
    // The felt lips the film comes out of
    parts.add(new THREE.BoxGeometry(1.3, 5.6, 0.42), def.color, finish.lacquer, on(can, 1.9, CAN.h / 2, CAN.r - 0.3))
    if (down) bench.solid(base, [CAN.r, CAN.r, CAN.h / 2], 0, CAN.r, 0)
    else bench.physics.addFixedCylinder(v(0, CAN.h / 2, 0).applyMatrix4(base), CAN.h / 2, CAN.r)

    if (!def.film) return
    // The film: 35 mm wide, flat on the desk, sloping up into the lips and curling at its tail
    const long = def.film
    const width = 3.5 * CM
    const segments = 70
    const geometry = new THREE.PlaneGeometry(1, width, segments, 1)
    geometry.rotateX(-Math.PI / 2)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    const CURL = 9 // how much of the tail is rolled up
    const R = 1.7
    for (let i = 0; i < position.count; i++) {
        const s = (position.getX(i) + 0.5) * long
        let x = 2.4 + s
        let y = 0.03 + 0.42 * Math.max(0, 1 - s / 3) ** 2
        const into = s - (long - CURL)
        if (into > 0) {
            const a = into / R
            const r = R - into * 0.035
            x = 2.4 + long - CURL + Math.sin(a) * r
            y = 0.03 + R - Math.cos(a) * r
        }
        position.setXY(i, x, y)
        uv.setX(i, s / (3.8 * CM * 4)) // four frames to the texture
    }
    geometry.computeVertexNormals()
    strips.push(geometry.applyMatrix4(base))
}

/** Every pulled-out film, one draw: slide film, its frames lit from under by the desk. */
export function strips(bench: Bench, list: THREE.BufferGeometry[]): void {
    if (!list.length) return
    const material = new THREE.MeshStandardMaterial({ map: filmStrip(), roughness: 0.22, side: THREE.DoubleSide, alphaTest: 0.5 })
    bench.mesh('film', mergeGeometries(list)!, material).castShadow = true
}

/** Prints with a white border: real frames from the other laps, four to the atlas. */
export function photos(bench: Bench, list: (Lie & { shot: number })[]): void {
    if (!list.length) return
    const sheets = list.map((photo, index) => {
        const geometry = new THREE.PlaneGeometry(15 * CM, 10 * CM, 12, 8)
        geometry.rotateX(-Math.PI / 2)
        const position = geometry.getAttribute('position')
        // Prints bow a little, face up
        for (let i = 0; i < position.count; i++) position.setY(i, 0.05 + index * 0.02 + 0.35 * (position.getX(i) / (7.5 * CM)) ** 4)
        const uv = geometry.getAttribute('uv')
        const [cx, cy] = [photo.shot % 2, photo.shot >> 1]
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i)) / 2, 1 - (cy + 1 - uv.getY(i)) / 2)
        geometry.computeVertexNormals()
        return geometry.applyMatrix4(bench.frame(photo))
    })
    const map = new THREE.TextureLoader().load('/models/worlds/desk-photos.webp')
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    bench.mesh('photos', mergeGeometries(sheets)!, new THREE.MeshStandardMaterial({ map, color: '#d6d6d6', roughness: 0.2, side: THREE.DoubleSide })).castShadow = true
}
