// A lap's set pieces: its start arch and its paddock, modelled per lap in Blender
// (art/worlds/build_sets_<lap>.py) from the NB3 boards on the Paper page "World — Paddock · Arch".
// One glb per lap (MapDef.sets → /models/sets/<lap>.glb). Each top-level node is a piece named
// <prefix>_<piece> ('arch', 'paddock'). Under it:
//   - meshes by `role` (glTF extras): solid (lit), cloth (two-sided), glow (lamps that light at
//     night). Each role merges into one vertex-coloured geometry: a piece is three draws at most.
//   - empties by `role`, the marks the game builds on:
//       lamp   a start light (`index` 0–2): local +y faces the grid; scale x = lens radius, y = depth
//       sign   a canvas sign: local +y faces out; scale x = half width, z = half height
//       light  the paddock's warm fill
//       box    a collider: scale = half extents (it may yaw)
//       cyl    a collider, upright: scale x = radius, y = half height
// The kit loads alongside the renderer (main.ts), before the world is built, so the pieces stand
// from the first frame and their colliders exist before the first physics step. Without a kit
// (none for the lap, ?sets=0, or a failed load) the procedural gantry and tent stand in.

import * as THREE from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Collider, Physics } from '../physics/Physics'

const { vertexColor, materialEmissive } = THREE.TSL

/** ?sets=0: the procedural gantry and tent, to compare. */
const SETS = new URLSearchParams(location.search).get('sets') !== '0'

type MeshRole = 'solid' | 'cloth' | 'glow'

export interface SetMarker {
    name: string
    role: string
    index: number
    /** Relative to the piece's origin. */
    matrix: THREE.Matrix4
}

export interface SetPiece {
    meshes: Record<MeshRole, THREE.BufferGeometry | null>
    markers: SetMarker[]
    /** What `solid` is drawn with, if not plain vertex colours (the desk's finishes). */
    material?: THREE.Material
}

export type SetKit = Map<string, SetPiece>

const cache = new Map<string, Promise<SetKit | null>>()

/** A lap's set kit (cached per url), or null: the procedural gantry and tent stand in. */
export function loadSetKit(url: string | undefined): Promise<SetKit | null> {
    if (!url || !SETS) return Promise.resolve(null)
    let kit = cache.get(url)
    if (!kit) cache.set(url, (kit = load(url)))
    return kit
}

async function load(url: string): Promise<SetKit | null> {
    let root: THREE.Object3D
    try {
        // The signs are drawn in Archivo once: have it loaded first, or they fall back to the system face
        const [gltf] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url), document.fonts?.load('900 64px Archivo').catch(() => null)])
        root = gltf.scene
    } catch (error) {
        console.warn(`[sets] no set kit at ${url}`, error)
        return null
    }
    root.updateMatrixWorld(true)
    const kit: SetKit = new Map()
    for (const node of root.children) {
        const inverse = node.matrixWorld.clone().invert()
        const parts: Record<MeshRole, THREE.BufferGeometry[]> = { solid: [], cloth: [], glow: [] }
        const markers: SetMarker[] = []
        node.traverse((child) => {
            if (child === node) return
            const local = new THREE.Matrix4().multiplyMatrices(inverse, child.matrixWorld)
            const mesh = child as THREE.Mesh
            if (mesh.isMesh) {
                parts[meshRole(mesh, node)].push(flatten(mesh, local))
                return
            }
            const role = child.userData.role as string | undefined
            // A multi-material mesh arrives as a group holding the role over its primitives
            if (!role || role === 'solid' || role === 'cloth' || role === 'glow') return
            markers.push({ name: child.name, role, index: Number(child.userData.index ?? 0), matrix: local })
        })
        const meshes = { solid: merge(parts.solid), cloth: merge(parts.cloth), glow: merge(parts.glow) }
        kit.set(node.name.slice(node.name.indexOf('_') + 1), { meshes, markers })
    }
    return kit
}

function meshRole(mesh: THREE.Object3D, piece: THREE.Object3D): MeshRole {
    for (let object: THREE.Object3D | null = mesh; object && object !== piece; object = object.parent) {
        const role = object.userData.role
        if (role === 'cloth' || role === 'glow') return role
        if (role === 'solid') return 'solid'
    }
    return 'solid'
}

/** One primitive as flat, vertex-coloured, non-indexed triangles in the piece's frame. */
function flatten(mesh: THREE.Mesh, local: THREE.Matrix4): THREE.BufferGeometry {
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial
    const color = material.color ?? new THREE.Color('#ffffff')
    // Positions arrive quantized (KHR_mesh_quantization): read them out as floats first
    const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const quantized = source.getAttribute('position')
    const positions = new Float32Array(quantized.count * 3)
    for (let i = 0; i < quantized.count; i++) positions.set([quantized.getX(i), quantized.getY(i), quantized.getZ(i)], i * 3)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.applyMatrix4(local)
    geometry.computeVertexNormals()
    const colors = new Float32Array(quantized.count * 3)
    for (let i = 0; i < quantized.count; i++) colors.set([color.r, color.g, color.b], i * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
    if (!parts.length) return null
    const geometry = mergeGeometries(parts)!
    geometry.computeBoundingSphere()
    return geometry
}

// ------------------------------------------------------------------ building a piece

/**
 * A piece's meshes, ready to add: lit, two-sided cloth, and the glow whose colours light up at
 * night. `glow` is how bright they burn where the day doesn't turn (DayCycle drives them
 * through `nightGlow` where it does).
 */
export function pieceMeshes(piece: SetPiece, name: string, glow: number): THREE.Mesh[] {
    const out: THREE.Mesh[] = []
    const { solid, cloth, glow: lamps } = piece.meshes
    if (solid) out.push(mesh(`${name}:solid`, solid, piece.material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), true))
    if (cloth) out.push(mesh(`${name}:cloth`, cloth, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), true))
    if (lamps) {
        const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5 })
        material.emissive.set('#ffffff')
        material.emissiveNode = vertexColor().mul(materialEmissive)
        material.emissiveIntensity = glow
        material.userData.nightGlow = 2.2
        out.push(mesh(`${name}:glow`, lamps, material, false))
    }
    return out
}

function mesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean): THREE.Mesh {
    const object = new THREE.Mesh(geometry, material)
    object.name = name
    object.castShadow = castShadow
    object.receiveShadow = true
    return object
}

/**
 * A sign on a `sign` mark: red, white Archivo, the text set as large as fits. The mark's scale
 * gives the size (x = half width, z = half height); local +y faces the reader.
 */
export function signMesh(text: string, marker: SetMarker): THREE.Mesh {
    const scale = new THREE.Vector3().setFromMatrixScale(marker.matrix)
    const width = 1024
    const height = Math.max(64, Math.round((width * scale.z) / scale.x))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#e0241b'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#ffffff'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    // As large as fits: 60% of the height, smaller if the name is long ("RCNG · MARS CRATER RUN")
    let size = Math.round(height * 0.6)
    ctx.font = `900 ${size}px Archivo, system-ui, sans-serif`
    const room = width * 0.9
    const measured = ctx.measureText(text).width
    if (measured > room) {
        size = Math.floor((size * room) / measured)
        ctx.font = `900 ${size}px Archivo, system-ui, sans-serif`
    }
    ctx.fillText(text, width / 2, height * 0.54)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    // A 2×2 plane turned to face local +y with its top toward local −z (the mark's frame), then the mark's matrix
    const geometry = new THREE.PlaneGeometry(2, 2)
    geometry.rotateX(-Math.PI / 2)
    geometry.applyMatrix4(marker.matrix)
    const sign = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 }))
    sign.name = `sign:${marker.name}`
    sign.receiveShadow = true
    return sign
}

/** Fixed colliders for a piece's `box` and `cyl` marks, the piece standing at `frame` (world). Returns them (a piece that comes and goes takes them away). */
export function addPieceColliders(physics: Physics, piece: SetPiece, frame: THREE.Matrix4): Collider[] {
    const out: Collider[] = []
    const world = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (const marker of piece.markers) {
        if (marker.role !== 'box' && marker.role !== 'cyl') continue
        world.multiplyMatrices(frame, marker.matrix).decompose(position, rotation, scale)
        if (marker.role === 'box') {
            out.push(physics.addFixedBox({ halfExtents: [scale.x, scale.y, scale.z], position: { x: position.x, y: position.y, z: position.z }, rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w } }))
        } else out.push(physics.addFixedCylinder({ x: position.x, y: position.y, z: position.z }, scale.y, scale.x))
    }
    return out
}
