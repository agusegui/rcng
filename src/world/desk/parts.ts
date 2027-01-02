// Building blocks for the desk's things. A Parts bin collects shapes, each with its colour and its
// finish (how rough, how metallic), and merges them into one mesh: one draw, yet steel still shines
// beside paper, because the finish rides in the vertices next to the colour.

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const { attribute } = THREE.TSL

/** [roughness, metalness] */
export type Finish = readonly [number, number]
export const finish = {
    paper: [0.95, 0],
    cloth: [0.82, 0],
    card: [0.78, 0],
    rubber: [0.88, 0],
    wood: [0.68, 0],
    plastic: [0.38, 0],
    gloss: [0.16, 0],
    wet: [0.06, 0],
    lacquer: [0.24, 0],
    keys: [0.56, 0],
    glass: [0.07, 0],
    steel: [0.3, 1],
    aluminium: [0.64, 0.45],
    enamel: [0.34, 0],
} satisfies Record<string, Finish>

/** One material for every finish: vertex colour, and roughness and metalness from the `finish` attribute. */
export function finishMaterial(): THREE.MeshStandardNodeMaterial {
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true })
    const own = attribute<'vec2'>('finish', 'vec2')
    material.roughnessNode = own.x
    material.metalnessNode = own.y
    return material
}

export class Parts {
    private readonly list: THREE.BufferGeometry[] = []

    /** A shape in `frame`. `flat`: shaded by facet (cut edges), not smoothed. */
    add(geometry: THREE.BufferGeometry, color: string, [roughness, metalness]: Finish, frame?: THREE.Matrix4, flat = false): this {
        const shape = geometry.index ? geometry.toNonIndexed() : geometry
        for (const name of Object.keys(shape.attributes)) if (name !== 'position' && name !== 'normal') shape.deleteAttribute(name)
        shape.clearGroups()
        if (flat) shape.computeVertexNormals()
        if (frame) shape.applyMatrix4(frame)
        const count = shape.getAttribute('position').count
        const c = new THREE.Color(color)
        const colors = new Float32Array(count * 3)
        const finishes = new Float32Array(count * 2)
        for (let i = 0; i < count; i++) {
            colors.set([c.r, c.g, c.b], i * 3)
            finishes.set([roughness, metalness], i * 2)
        }
        shape.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        shape.setAttribute('finish', new THREE.BufferAttribute(finishes, 2))
        this.list.push(shape)
        return this
    }

    merge(): THREE.BufferGeometry | null {
        return this.list.length ? mergeGeometries(this.list) : null
    }
}

/** A frame: lying at (x, y, z), turned `yaw` degrees from above. */
export function lie(x: number, y: number, z: number, yaw = 0): THREE.Matrix4 {
    return new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(yaw)).setPosition(x, y, z)
}

/** `frame` with a local step and turns (radians, XYZ) after it. */
export function on(frame: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    return frame.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z))
}

/** A flat thing with rounded corners and broken edges, `width` (x) × `depth` (z), its underside on y = 0. */
export function plate(width: number, depth: number, height: number, radius = 0.1, bevel = 0.05, corner = 4): THREE.BufferGeometry {
    const w = width / 2 - bevel
    const d = depth / 2 - bevel
    const r = Math.max(0.001, Math.min(radius, w, d) - bevel)
    const shape = new THREE.Shape()
    shape.moveTo(-w + r, -d)
    shape.lineTo(w - r, -d).absarc(w - r, -d + r, r, -Math.PI / 2, 0, false)
    shape.lineTo(w, d - r).absarc(w - r, d - r, r, 0, Math.PI / 2, false)
    shape.lineTo(-w + r, d).absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false)
    shape.lineTo(-w, -d + r).absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false)
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, height - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: corner })
    geometry.translate(0, 0, bevel)
    geometry.rotateX(-Math.PI / 2)
    return geometry
}

/** A round bar along x, its middle at the origin. */
export function bar(length: number, radius: number, sides = 12, tip = radius): THREE.BufferGeometry {
    const geometry = new THREE.CylinderGeometry(tip, radius, length, sides)
    geometry.rotateZ(-Math.PI / 2)
    return geometry
}

/** A rod between two points. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 8): THREE.BufferGeometry {
    const geometry = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), sides)
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
    return geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
}

/** A wandering blob's outline, `rx` × `rz` (m). */
export function blob(rx: number, rz: number, random: () => number, points = 40): THREE.Vector2[] {
    const waves = [2, 3, 5, 7].map((k) => ({ k, size: (random() * 0.22) / Math.sqrt(k), phase: random() * 7 }))
    return Array.from({ length: points }, (_, i) => {
        const a = (i / points) * Math.PI * 2
        const r = 1 + waves.reduce((sum, wave) => sum + wave.size * Math.sin(a * wave.k + wave.phase), 0)
        return new THREE.Vector2(Math.cos(a) * rx * r, Math.sin(a) * rz * r)
    })
}
