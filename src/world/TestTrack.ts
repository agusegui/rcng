// A 3×3 grid of surface tiles to feel how each tire behaves on each ground.
//
//            −z (north)
//      [ ice  ][ snow ][ dirt hill ]
//  −x  [ mud  ][ start ][ dirt bumps ]  +x
//      [ sand dunes ][ sand ][ ramps ]
//            +z (south)

import * as THREE from 'three/webgpu'
import { surfaces, type SurfaceId } from '../data/surfaces'
import type { Physics } from '../physics/Physics'

const TILE = 36
const HALF = TILE / 2

interface Tile {
    column: number
    row: number
    surface: SurfaceId
    features?: 'bumps' | 'dunes' | 'ramps' | 'hill'
}

const layout: Tile[] = [
    { column: -1, row: -1, surface: 'ice' },
    { column: 0, row: -1, surface: 'snow', features: 'bumps' },
    { column: 1, row: -1, surface: 'dirt', features: 'hill' },
    { column: -1, row: 0, surface: 'mud', features: 'bumps' },
    { column: 0, row: 0, surface: 'asphalt' },
    { column: 1, row: 0, surface: 'dirt', features: 'bumps' },
    { column: -1, row: 1, surface: 'sand', features: 'dunes' },
    { column: 0, row: 1, surface: 'sand' },
    { column: 1, row: 1, surface: 'asphalt', features: 'ramps' },
]

export class TestTrack {
    readonly group = new THREE.Group()
    private readonly materials = new Map<SurfaceId, THREE.Material>()

    constructor(private readonly physics: Physics, scene: THREE.Scene) {
        this.group.name = 'testTrack'
        scene.add(this.group)

        for (const tile of layout) this.addTile(tile)
        this.addWalls()
    }

    private material(surface: SurfaceId): THREE.Material {
        let material = this.materials.get(surface)
        if (!material) {
            const roughness = surface === 'ice' ? 0.15 : surface === 'snow' ? 0.7 : 0.95
            material = new THREE.MeshStandardMaterial({ color: surfaces[surface].color, roughness, flatShading: true })
            this.materials.set(surface, material)
        }
        return material
    }

    private addBox(size: [number, number, number], position: THREE.Vector3, surface: SurfaceId, rotation = new THREE.Euler()) {
        const quaternion = new THREE.Quaternion().setFromEuler(rotation)
        this.physics.addFixedBox({
            halfExtents: [size[0] / 2, size[1] / 2, size[2] / 2],
            position,
            rotation: { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w },
            surface,
        })
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), this.material(surface))
        mesh.position.copy(position)
        mesh.quaternion.copy(quaternion)
        mesh.receiveShadow = true
        mesh.castShadow = size[1] < 4
        this.group.add(mesh)
    }

    private addTile(tile: Tile) {
        const center = new THREE.Vector3(tile.column * TILE, 0, tile.row * TILE)
        this.addBox([TILE, 1, TILE], center.clone().setY(-0.5), tile.surface)

        const random = mulberry32(tile.column * 31 + tile.row * 7 + 3)
        const inner = HALF - 4

        if (tile.features === 'bumps') {
            for (let i = 0; i < 16; i++) {
                const size = 1.5 + random() * 2.5
                const position = center.clone().add(new THREE.Vector3((random() * 2 - 1) * inner, -size * 0.38, (random() * 2 - 1) * inner))
                this.addBox([size, size, size], position, tile.surface, new THREE.Euler(random() * 0.6, random() * Math.PI, random() * 0.6))
            }
        }

        if (tile.features === 'dunes') {
            for (let i = 0; i < 5; i++) {
                const position = center.clone().add(new THREE.Vector3(0, -2.2, -inner + i * 7 + random() * 2))
                this.addBox([TILE - 6, 3, 4], position, tile.surface, new THREE.Euler(0.55, (random() - 0.5) * 0.4, 0))
            }
        }

        if (tile.features === 'ramps') {
            for (let i = 0; i < 3; i++) {
                const position = center.clone().add(new THREE.Vector3(-8 + i * 9, 0, -6 + i * 6))
                this.addBox([6, 0.4, 5], position.clone().setY(0.8 + i * 0.4), tile.surface, new THREE.Euler(0, 0, 0.22 + i * 0.06))
            }
        }

        if (tile.features === 'hill') {
            const position = center.clone().add(new THREE.Vector3(2, -1.5, 0))
            this.addBox([22, 4, 22], position, tile.surface, new THREE.Euler(0, 0, 0.18))
        }
    }

    private addWalls() {
        const extent = TILE * 1.5
        const wall: SurfaceId = 'asphalt'
        for (const sign of [-1, 1]) {
            this.addBox([extent * 2 + 2, 2, 1], new THREE.Vector3(0, 1, sign * (extent + 0.5)), wall)
            this.addBox([1, 2, extent * 2 + 2], new THREE.Vector3(sign * (extent + 0.5), 1, 0), wall)
        }
    }
}

/** Small deterministic PRNG so the layout is the same every load. */
function mulberry32(seed: number) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
