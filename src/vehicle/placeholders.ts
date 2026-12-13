// Procedural stand-ins used until the Blender exports land in public/models/.
// They follow the same asset contract as the real models (see docs/ASSET_CONTRACT.md):
// chassis space, +x forward, +y up, +z right; tires have their axle on Z with the
// rim face looking +Z.

import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { TireSpec } from '../data/tires'

export const palette = {
    body: '#1d1e21',
    trim: '#e9e4d8',
    accent: '#e0241b',
    rubber: '#202022',
    rim: '#2b2c30',
    metal: '#8d9096',
}

const material = (color: string, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 })

/** Box helper: size and center in chassis space. */
function box(size: [number, number, number], position: [number, number, number], mat: THREE.Material, rotation?: [number, number, number]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat)
    mesh.position.set(...position)
    if (rotation) mesh.rotation.set(...rotation)
    return mesh
}

function tube(from: THREE.Vector3, to: THREE.Vector3, radius: number, mat: THREE.Material) {
    const length = from.distanceTo(to)
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8), mat)
    mesh.position.copy(from).add(to).multiplyScalar(0.5)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    return mesh
}

/** Low-poly open-top buggy blockout matching the Buggy 01 concept proportions. */
export function createPlaceholderBody(): THREE.Group {
    const group = new THREE.Group()
    group.name = 'body'
    const black = material(palette.body)
    const trim = material(palette.trim)
    const red = material(palette.accent)

    // Tub, hood and fenders
    group.add(box([2.3, 0.55, 1.36], [-0.05, -0.12, 0], black))
    group.add(box([0.95, 0.22, 1.3], [0.78, 0.24, 0], black, [0, 0, -0.06]))
    group.add(box([0.12, 0.5, 1.2], [1.2, 0.02, 0], black))
    for (const side of [-1, 1]) {
        group.add(box([0.95, 0.1, 0.24], [0.9, 0.24, side * 0.78], black))
        group.add(box([0.95, 0.1, 0.24], [-0.9, 0.2, side * 0.78], black))
        group.add(box([1.3, 0.07, 0.02], [-0.15, -0.02, side * 0.69], red))
        group.add(box([0.7, 0.18, 0.5], [-0.3, 0.15, side * 0.33], red)) // seats
    }

    // Bumper, skid plate, rocker rails
    group.add(box([0.22, 0.2, 1.5], [1.33, -0.28, 0], trim))
    group.add(box([0.5, 0.06, 0.9], [1.15, -0.48, 0], trim, [0, 0, 0.3]))
    for (const side of [-1, 1]) group.add(box([1.2, 0.08, 0.1], [-0.05, -0.42, side * 0.72], trim))

    // Headlights + windshield frame
    const lens = new THREE.MeshStandardMaterial({ color: '#f4f1e6', roughness: 0.3, emissive: '#fff2c4', emissiveIntensity: 0.4 })
    for (const side of [-1, 1]) {
        const light = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), lens)
        light.rotation.z = Math.PI / 2
        light.position.set(1.27, 0.12, side * 0.45)
        group.add(light)
    }
    const frame: [THREE.Vector3, THREE.Vector3][] = [
        [new THREE.Vector3(0.3, 0.3, -0.62), new THREE.Vector3(0.12, 0.85, -0.62)],
        [new THREE.Vector3(0.3, 0.3, 0.62), new THREE.Vector3(0.12, 0.85, 0.62)],
        [new THREE.Vector3(0.12, 0.85, -0.62), new THREE.Vector3(0.12, 0.85, 0.62)],
    ]
    for (const [a, b] of frame) group.add(tube(a, b, 0.035, black))

    // Roll cage
    const cage: [THREE.Vector3, THREE.Vector3][] = [
        [new THREE.Vector3(0.12, 0.85, -0.58), new THREE.Vector3(-0.75, 0.9, -0.58)],
        [new THREE.Vector3(0.12, 0.85, 0.58), new THREE.Vector3(-0.75, 0.9, 0.58)],
        [new THREE.Vector3(-0.75, 0.9, -0.58), new THREE.Vector3(-0.75, 0.9, 0.58)],
        [new THREE.Vector3(-0.75, 0.9, -0.58), new THREE.Vector3(-0.95, 0.15, -0.6)],
        [new THREE.Vector3(-0.75, 0.9, 0.58), new THREE.Vector3(-0.95, 0.15, 0.6)],
        [new THREE.Vector3(-0.75, 0.9, -0.58), new THREE.Vector3(-1.1, 0.15, 0)],
        [new THREE.Vector3(-0.75, 0.9, 0.58), new THREE.Vector3(-1.1, 0.15, 0)],
    ]
    for (const [a, b] of cage) group.add(tube(a, b, 0.04, trim))

    group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
            child.castShadow = true
            child.receiveShadow = true
        }
    })
    return group
}

interface LugLayout {
    count: number
    rows: { axial: number; width: number; length: number; phase: number }[]
    depth: number
    shoulder: number
}

const treadLayouts: Record<TireSpec['tread'], LugLayout | null> = {
    street: null,
    allTerrain: {
        count: 30,
        depth: 0.022,
        shoulder: 0.012,
        rows: [
            { axial: -0.3, width: 0.32, length: 0.7, phase: 0 },
            { axial: 0.0, width: 0.24, length: 0.6, phase: 0.5 },
            { axial: 0.3, width: 0.32, length: 0.7, phase: 0 },
        ],
    },
    mudTerrain: {
        count: 18,
        depth: 0.04,
        shoulder: 0.03,
        rows: [
            { axial: -0.25, width: 0.5, length: 0.55, phase: 0 },
            { axial: 0.25, width: 0.5, length: 0.55, phase: 0.5 },
        ],
    },
    paddle: {
        count: 12,
        depth: 0.05,
        shoulder: 0.005,
        rows: [{ axial: 0, width: 0.98, length: 0.16, phase: 0 }],
    },
}

/**
 * Lathe carcass + box lugs, merged into one geometry per material.
 * Axle on Z; the rim face looks +Z.
 */
export function createPlaceholderTire(spec: TireSpec): THREE.Group {
    const layout = treadLayouts[spec.tread]
    const depth = layout?.depth ?? 0.008
    const carcassRadius = spec.radius - depth
    const halfWidth = spec.width / 2
    const rimRadius = spec.radius * 0.52

    // Carcass cross-section (x = radius, y = axial), revolved around the axle
    const profile: THREE.Vector2[] = [
        new THREE.Vector2(rimRadius, -halfWidth * 0.85),
        new THREE.Vector2(carcassRadius - 0.05, -halfWidth),
        new THREE.Vector2(carcassRadius - 0.012, -halfWidth * 0.97),
        new THREE.Vector2(carcassRadius, -halfWidth * 0.85),
    ]
    if (spec.tread === 'street') {
        // Smooth crown with three circumferential grooves
        for (const groove of [-0.45, 0, 0.45]) {
            const g = groove * halfWidth
            profile.push(new THREE.Vector2(spec.radius, g - 0.03), new THREE.Vector2(spec.radius - 0.008, g - 0.012), new THREE.Vector2(spec.radius - 0.008, g + 0.012), new THREE.Vector2(spec.radius, g + 0.03))
        }
    }
    profile.push(
        new THREE.Vector2(carcassRadius, halfWidth * 0.85),
        new THREE.Vector2(carcassRadius - 0.012, halfWidth * 0.97),
        new THREE.Vector2(carcassRadius - 0.05, halfWidth),
        new THREE.Vector2(rimRadius, halfWidth * 0.85),
    )
    const carcass = new THREE.LatheGeometry(profile, 40)
    carcass.rotateX(Math.PI / 2)

    const parts: THREE.BufferGeometry[] = [carcass.toNonIndexed()]
    if (layout) {
        const circumference = Math.PI * 2 * carcassRadius
        const pitch = circumference / layout.count
        for (let i = 0; i < layout.count; i++) {
            for (const row of layout.rows) {
                const angle = ((i + row.phase) / layout.count) * Math.PI * 2
                const lug = new THREE.BoxGeometry(pitch * row.length, depth + layout.shoulder, spec.width * row.width)
                // Alternate long/short shoulder lugs for the aggressive treads
                const stagger = layout.rows.length > 1 && i % 2 === 0 ? 1.08 : 1
                lug.scale(1, 1, stagger)
                lug.translate(0, carcassRadius + (depth - layout.shoulder) / 2, row.axial * spec.width)
                lug.rotateZ(-angle)
                parts.push(lug.toNonIndexed())
            }
        }
    }
    const tireGeometry = mergeGeometries(parts.map(stripUv))
    tireGeometry.computeVertexNormals()

    // Rim: dish + five spokes + hub
    const rimParts: THREE.BufferGeometry[] = []
    const barrel = new THREE.CylinderGeometry(rimRadius, rimRadius, spec.width * 0.8, 20, 1, true)
    barrel.rotateX(Math.PI / 2)
    rimParts.push(barrel.toNonIndexed())
    const hub = new THREE.CylinderGeometry(rimRadius * 0.28, rimRadius * 0.32, 0.06, 10)
    hub.rotateX(Math.PI / 2)
    hub.translate(0, 0, halfWidth * 0.55)
    rimParts.push(hub.toNonIndexed())
    for (let i = 0; i < 5; i++) {
        const spoke = new THREE.BoxGeometry(rimRadius * 0.95, rimRadius * 0.26, 0.04)
        spoke.translate(rimRadius * 0.5, 0, halfWidth * 0.5)
        spoke.rotateZ((i / 5) * Math.PI * 2)
        rimParts.push(spoke.toNonIndexed())
    }
    const rimGeometry = mergeGeometries(rimParts.map(stripUv))
    rimGeometry.computeVertexNormals()

    const group = new THREE.Group()
    group.name = `tire_${spec.id}`
    const tireMesh = new THREE.Mesh(tireGeometry, new THREE.MeshStandardMaterial({ color: palette.rubber, roughness: 0.95, flatShading: true }))
    const rimMesh = new THREE.Mesh(rimGeometry, new THREE.MeshStandardMaterial({ color: palette.rim, roughness: 0.6, flatShading: true, side: THREE.DoubleSide }))
    tireMesh.name = 'tire'
    rimMesh.name = 'rim'
    for (const mesh of [tireMesh, rimMesh]) {
        mesh.castShadow = true
        mesh.receiveShadow = true
        group.add(mesh)
    }
    return group
}

function stripUv(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    geometry.deleteAttribute('uv')
    geometry.deleteAttribute('normal')
    return geometry
}
