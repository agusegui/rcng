// The bridge between the desks: three 30 cm steel rules side by side from one stack of books to another,
// held along their edges by binder clips, and hung from string lights that run between four bottles of
// ink. By day it's wire and twine; after dark it's the brightest thing on the lap.

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Bench } from './bench'
import { finish, lie, on, rod } from './parts'
import { INK, PAPER, RED } from './textures'
import * as draw from './textures'
import type { SpanDef } from './types'

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const THICK = 0.15
/** An ink bottle: 8 cm tall, 5 across. */
const BOTTLE = { radius: 3.8, height: 12, neck: 9.7 }

export function suspension(bench: Bench, span: SpanDef, clip: (frame: THREE.Matrix4, color: string) => void): void {
    const { from, to, z, rules, width, sag, pylons, out } = span
    const [a, b] = span.free
    const wide = rules * width
    /** The steel's underside at x: flat on each stack, sagging between them. */
    const under = (x: number) => {
        const t = THREE.MathUtils.clamp((a[0] - x) / (a[0] - b[0]), 0, 1)
        return a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t)
    }

    const length = from - to
    const middle = (from + to) / 2
    const faces: THREE.BufferGeometry[] = []
    const STEPS = 30
    for (let k = 0; k < rules; k++) {
        const at = z + (k - (rules - 1) / 2) * width
        // Each a hair higher or lower than the next, as they'd lie
        const own = k % 2 ? 0.012 : 0
        const bend = (geometry: THREE.BufferGeometry, lift: number) => {
            const position = geometry.getAttribute('position')
            for (let i = 0; i < position.count; i++) position.setY(i, position.getY(i) + under(position.getX(i)) + lift + own)
            geometry.computeVertexNormals()
            return geometry
        }
        bench.parts.add(bend(new THREE.BoxGeometry(length, THICK, width - 0.07, STEPS).translate(middle, THICK / 2, at), 0), '#b4b7ba', finish.steel)
        const face = new THREE.PlaneGeometry(length - 0.06, width - 0.12, STEPS)
        face.rotateX(-Math.PI / 2)
        faces.push(bend(face.translate(middle, 0, at), THICK + 0.006))
    }
    const steel = new THREE.MeshStandardMaterial({ map: draw.rule(length, width), color: '#c6c8ca', metalness: 0.62, roughness: 0.46 })
    bench.mesh('span', mergeGeometries(faces)!, steel).castShadow = true
    for (let k = 0; k < 10; k++) {
        const [x0, x1] = [from - (length * k) / 10, from - (length * (k + 1)) / 10]
        const [y0, y1] = [under(x0), under(x1)]
        const frame = new THREE.Matrix4().makeRotationZ(Math.atan2(y0 - y1, x0 - x1)).setPosition((x0 + x1) / 2, (y0 + y1) / 2 + THICK / 2, z)
        bench.solid(frame, [(x0 - x1) / 2 + 0.05, THICK / 2, wide / 2], 0, 0, 0, 'asphalt')
    }

    // The bottles, and what hangs from them
    const bulbs: THREE.BufferGeometry[] = []
    const colors = [INK, INK]
    for (const side of [-1, 1]) {
        const tops = pylons.map(([x, y], i) => {
            bottle(bench, lie(x, y, z + side * out, side > 0 ? 0 : 180), colors[i])
            return v(x, y + BOTTLE.neck, z + side * out)
        })
        /** The cable: from neck to neck, hanging low in the middle and drawn in over the deck's edge there. */
        const reach = tops[0].x - tops[1].x
        const cable = (t: number) => {
            const low = 4 * t * (1 - t)
            return tops[0].clone().lerp(tops[1], t).add(v(0, -low * 7.4, -side * low * (out - wide / 2 - 0.6)))
        }
        const line = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => cable(i / 24)))
        bench.parts.add(new THREE.TubeGeometry(line, 90, 0.13, 6), '#c98d52', finish.steel)
        const wraps = tops.map((top) => new THREE.TorusGeometry(1.62, 0.16, 6, 26).rotateX(Math.PI / 2).translate(top.x, top.y, top.z))
        for (const wrap of wraps) for (const lift of [0, 0.28, 0.55]) bench.parts.add(wrap.clone().translate(0, -lift, 0), '#c98d52', finish.steel)
        // A light every 2 m or so, hanging off the wire
        const count = Math.round(reach / 1.9)
        for (let i = 1; i < count; i++) {
            const at = cable(i / count)
            bulbs.push(new THREE.SphereGeometry(0.3, 10, 8).scale(1, 1.25, 1).translate(at.x, at.y - 0.34, at.z))
        }
        // Twine down to the clips that hold the rules together
        const clips = 7
        for (let i = 0; i < clips; i++) {
            const x = a[0] - 1.5 - ((a[0] - b[0] - 3) * i) / (clips - 1)
            const y = under(x) + THICK / 2
            const edge = z + side * (wide / 2)
            // Its mouth on the steel, its back out over the drop
            clip(new THREE.Matrix4().makeBasis(v(1, 0, 0), v(0, 0, side), v(0, -side, 0)).scale(v(0.72, 0.72, 0.72)).setPosition(x, y, edge - side * 0.75), i % 3 === 1 ? RED : INK)
            bench.solid(new THREE.Matrix4().setPosition(x, y, edge + side * 0.1), [1.7, 0.7, 0.75], 0, 0, 0)
            const t = THREE.MathUtils.clamp((tops[0].x - x) / reach, 0, 1)
            const top = cable(t)
            const foot = v(x, y + 0.5, edge + side * 0.9)
            const twine = rod(foot, top, 0.085, 6)
            bench.parts.add(twine, PAPER, finish.cloth)
            // Baker's twine: a turn of red every few millimetres
            const steps = Math.floor(foot.distanceTo(top) / 0.9)
            for (let k = 0; k < steps; k++) {
                const [p, q] = [foot.clone().lerp(top, (k + 0.3) / steps), foot.clone().lerp(top, (k + 0.62) / steps)]
                bench.parts.add(rod(p, q, 0.092, 6), RED, finish.cloth)
            }
        }
    }
    const warm = new THREE.MeshStandardMaterial({ color: '#fff1d2', emissive: '#ffb454', emissiveIntensity: 0, roughness: 0.25 })
    warm.userData.nightGlow = 5
    bench.mesh('bulbs', mergeGeometries(bulbs)!, warm)
}

/** A bottle of drawing ink: glass shoulders, a paper label, a screw cap. Its label faces local +z. */
function bottle(bench: Bench, frame: THREE.Matrix4, ink: string): void {
    const { radius: R, height: H } = BOTTLE
    const glass = [[0, 0], [R - 0.3, 0], [R, 0.35], [R, 6.4], [R - 0.25, 7.3], [1.9, 8.5], [1.5, 8.9], [1.5, 9.9], [0, 9.9]].map(([x, y]) => new THREE.Vector2(x, y))
    bench.parts.add(new THREE.LatheGeometry(glass, 44), ink, finish.glass, frame)
    const cap = [[1.95, 9.9], [2, 10], [2, H - 0.2], [1.8, H], [0, H]].map(([x, y]) => new THREE.Vector2(x, y))
    bench.parts.add(new THREE.LatheGeometry(cap, 36), RED, finish.plastic, frame)
    for (let i = 0; i < 28; i++) bench.parts.add(new THREE.BoxGeometry(0.1, 1.5, 0.14), '#b31d14', finish.plastic, on(frame, 0, 10.9, 0, 0, (i / 28) * Math.PI * 2).multiply(new THREE.Matrix4().setPosition(2.02, 0, 0)))
    bench.parts.add(new THREE.CylinderGeometry(R + 0.03, R + 0.03, 4.6, 44, 1, true), PAPER, finish.paper, on(frame, 0, 3.5, 0))
    bench.parts.add(new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.9, 44, 1, true), RED, finish.paper, on(frame, 0, 5, 0))
    bench.parts.add(new THREE.CylinderGeometry(R + 0.05, R + 0.05, 1.1, 30, 1, true, -0.75, 1.5), INK, finish.paper, on(frame, 0, 3.3, 0))
    const at = new THREE.Vector3().setFromMatrixPosition(frame)
    bench.physics.addFixedCylinder({ x: at.x, y: at.y + H / 2, z: at.z }, H / 2, R)
}
