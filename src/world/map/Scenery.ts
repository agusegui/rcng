// Props and set dressing. Everything repeated is an InstancedMesh (one draw call per
// kind), placed deterministically from the map seed so layouts never shift between
// sessions. Props that a car can hit get a fixed Rapier collider.

import * as THREE from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Physics } from '../../physics/Physics'
import { mulberry32 } from '../noise'
import { addPieceColliders, pieceMeshes, signMesh, type SetPiece } from '../sets'
import type { Terrain } from './Terrain'
import type { Track, TrackSample } from './Track'
import { TRAIL } from './trail'
import type { FlatPad, KitDef, MapDef } from './types'

const tmpMatrix = new THREE.Matrix4()
const tmpQuaternion = new THREE.Quaternion()

interface Instance {
    position: THREE.Vector3
    rotationY: number
    scale: THREE.Vector3
    color: THREE.Color
    tilt?: number
}

function instanced(name: string, geometry: THREE.BufferGeometry, instances: Instance[], options: { vertexColors?: boolean; castShadow?: boolean } = {}) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: options.vertexColors ?? false })
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(instances.length, 1))
    mesh.name = name
    mesh.count = instances.length
    instances.forEach((instance, i) => {
        tmpQuaternion.setFromEuler(new THREE.Euler(instance.tilt ?? 0, instance.rotationY, (instance.tilt ?? 0) * 0.6))
        tmpMatrix.compose(instance.position, tmpQuaternion, instance.scale)
        mesh.setMatrixAt(i, tmpMatrix)
        mesh.setColorAt(i, instance.color)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    mesh.castShadow = options.castShadow ?? true
    mesh.receiveShadow = true
    return mesh
}

/** Faceted geometry: non-indexed with flat normals. */
function faceted(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    flat.deleteAttribute('uv')
    flat.computeVertexNormals()
    return flat
}

function paint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
    const c = new THREE.Color(color)
    const count = geometry.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

function rockGeometry(seed: number): THREE.BufferGeometry {
    const geometry = new THREE.IcosahedronGeometry(1, 0)
    const position = geometry.getAttribute('position')
    const random = mulberry32(seed)
    const offsets = new Map<string, number>()
    for (let i = 0; i < position.count; i++) {
        const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`
        if (!offsets.has(key)) offsets.set(key, 0.75 + random() * 0.5)
        const k = offsets.get(key)!
        position.setXYZ(i, position.getX(i) * k, position.getY(i) * k * 0.8, position.getZ(i) * k)
    }
    return faceted(geometry)
}

function cactusGeometry(): THREE.BufferGeometry {
    const part = (radiusTop: number, radiusBottom: number, height: number, x: number, y: number, rotationZ = 0) => {
        const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 7)
        g.rotateZ(rotationZ)
        g.translate(x, y, 0)
        return g
    }
    const merged = mergeGeometries([
        part(0.26, 0.34, 3.6, 0, 1.8),
        part(0.17, 0.17, 0.62, 0.42, 1.55, Math.PI / 2),
        part(0.18, 0.2, 1.25, 0.72, 2.12),
        part(0.15, 0.15, 0.5, -0.36, 2.2, Math.PI / 2),
        part(0.15, 0.17, 0.95, -0.6, 2.62),
    ])!
    return faceted(merged)
}

function palmGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    let x = 0
    let y = 0
    for (let i = 0; i < 6; i++) {
        const g = new THREE.CylinderGeometry(0.17 - i * 0.012, 0.21 - i * 0.012, 1.05, 6)
        g.rotateZ(-0.06 - i * 0.03)
        g.translate(x, y + 0.52, 0)
        parts.push(paint(faceted(g), '#8b6a4a'))
        x += 0.06 + i * 0.03
        y += 1.0
    }
    for (let i = 0; i < 7; i++) {
        const frond = new THREE.BoxGeometry(2.4, 0.05, 0.55)
        frond.translate(1.15, 0, 0)
        frond.rotateZ(-0.45)
        frond.rotateY((i / 7) * Math.PI * 2)
        frond.translate(x, y + 0.1, 0)
        parts.push(paint(faceted(frond), i % 2 ? '#5f8f3c' : '#4f7d33'))
    }
    return mergeGeometries(parts)!
}

/** A grass tuft (?trail): seven blades leaning out from a point, ~1 m tall before scaling. */
function tuftGeometry(): THREE.BufferGeometry {
    const positions: number[] = []
    const colors: number[] = []
    const root = new THREE.Color('#6f6a34')
    const tip = new THREE.Color('#d2bd73')
    const blades = 7
    for (let k = 0; k < blades; k++) {
        const a = (k / blades) * Math.PI * 2 + (k % 2) * 0.45
        const lean = 0.3 + (k % 3) * 0.14
        const height = 0.72 + ((k * 37) % 10) / 26
        const cx = Math.cos(a)
        const cz = Math.sin(a)
        const w = 0.07
        positions.push(-cz * w, 0, cx * w, cz * w, 0, -cx * w, cx * lean, height, cz * lean)
        colors.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    // Lit as the ground they grow from, not as thin cards edge-on to the sun
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    return geometry
}

/** A barrel cactus (?trail): a squat ribbed ball. */
function barrelGeometry(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.42, 10, 7)
    g.scale(1, 1.2, 1)
    g.translate(0, 0.34, 0)
    return faceted(g)
}

export class Scenery {
    readonly group = new THREE.Group()
    private readonly lights: THREE.Mesh[] = []
    private readonly lightMaterials = {
        // Off: dark red glass, so the three read as start lights before they light
        off: new THREE.MeshStandardMaterial({ color: '#3a1411', roughness: 0.35 }),
        red: new THREE.MeshStandardMaterial({ color: '#ff2a1a', emissive: '#ff2a1a', emissiveIntensity: 2.4 }),
        green: new THREE.MeshStandardMaterial({ color: '#33ff66', emissive: '#33ff66', emissiveIntensity: 2.4 }),
    }

    constructor(
        private readonly def: MapDef,
        private readonly track: Track,
        private readonly terrain: Terrain,
        private readonly physics: Physics,
        /** Pads to keep clear of props (the paddock tent). */
        private readonly keepOut: FlatPad[] = [],
        /** The lap's start arch from its set kit (src/world/sets.ts); without one, the procedural gantry. */
        arch: SetPiece | null = null,
    ) {
        this.group.name = 'scenery'
        // On a desk, everything standing there is the desk's own (src/world/desk)
        if (def.desk) {
            this.kitReady = Promise.resolve()
            if (arch) this.addStartArch(arch)
            return
        }
        const random = mulberry32(def.seed + 999)
        this.addRocks(random)
        const kit = TRAIL ? (def.scenery.trailKit ?? def.scenery.kit) : def.scenery.kit
        // ?trail: the kit's cacti take the place of the cylinder ones
        if (!(TRAIL && def.scenery.trailKit)) this.addCacti(random)
        this.addShrubs(random)
        this.addPalms(random)
        this.addTireWalls()
        if (TRAIL) {
            this.addTrailside(mulberry32(def.seed + 777))
            this.addIslands(mulberry32(def.seed + 778))
        } else this.addStakes()
        this.addFlags()
        if (arch) this.addStartArch(arch)
        else this.addGantry()
        if (def.scenery.grandstand ?? true) this.addGrandstand()
        this.addBackdrop(random)
        this.kitReady = kit ? this.addKit(kit, mulberry32(def.seed + 4242)) : Promise.resolve()
    }

    /** Resolves once the map's prop kit is placed (at once when it has none). */
    readonly kitReady: Promise<void>

    /** Start lights: `red` lamps lit (0–3), or all green. */
    setStartLights(red: number, green = false): void {
        this.lights.forEach((light, i) => {
            light.material = green ? this.lightMaterials.green : i < red ? this.lightMaterials.red : this.lightMaterials.off
        })
    }

    // ------------------------------------------------------------------ placement

    private free(x: number, z: number, clearance: number): boolean {
        const { rim } = this.def.terrain
        if (Math.max(Math.abs(x), Math.abs(z)) > rim.start + 18) return false
        const hit = this.track.nearest(x, z, 40)
        if (hit && Math.abs(hit.lateral) < this.track.samples[hit.index].width / 2 + clearance) return false
        const creek = this.def.terrain.creek
        if (creek && this.terrain.heightAt(x, z) < creek.level + 0.25) return false
        for (const pad of this.keepOut) if (Math.hypot(x - pad.x, z - pad.z) < pad.radius + pad.blend * 0.5 + clearance) return false
        return true
    }

    private scatter(random: () => number, count: number, clearance: number, accept: (x: number, z: number) => boolean = () => true) {
        const spots: THREE.Vector3[] = []
        const extent = this.def.terrain.rim.start + 15
        for (let tries = 0; spots.length < count && tries < count * 30; tries++) {
            const x = (random() * 2 - 1) * extent
            const z = (random() * 2 - 1) * extent
            if (!this.free(x, z, clearance) || !accept(x, z)) continue
            spots.push(new THREE.Vector3(x, this.terrain.heightAt(x, z), z))
        }
        return spots
    }

    // ------------------------------------------------------------------ nature

    private addRocks(random: () => number): void {
        const colors = (this.def.scenery.rockColors ?? ['#a2593b', '#b66a45', '#8f4e35', '#c07b52', '#9c6a4c']).map((c) => new THREE.Color(c))
        const mesas = this.def.terrain.mesas
        const instances: Instance[] = []
        const nearMesa = (x: number, z: number) => mesas.some((m) => Math.abs(Math.hypot(x - m.x, z - m.z) - m.radius * 1.15) < m.radius * 0.45)
        const spots = [
            ...this.scatter(random, Math.round(this.def.scenery.rocks * 0.55), 4, nearMesa),
            ...this.scatter(random, Math.round(this.def.scenery.rocks * 0.45), 4),
        ]
        for (const spot of spots) {
            const roll = random()
            const size = roll < 0.7 ? 0.3 + random() * 0.5 : roll < 0.95 ? 0.8 + random() * 0.9 : 1.7 + random() * 1.6
            const scale = new THREE.Vector3(size * (0.8 + random() * 0.5), size * (0.6 + random() * 0.5), size * (0.8 + random() * 0.5))
            const position = spot.clone()
            position.y -= scale.y * 0.25
            instances.push({ position, rotationY: random() * Math.PI * 2, scale, color: colors[Math.floor(random() * colors.length)], tilt: (random() - 0.5) * 0.4 })
            if (size > 0.75) this.physics.addFixedBall({ x: position.x, y: position.y + scale.y * 0.2, z: position.z }, Math.min(scale.x, scale.z) * 0.85)
        }
        this.group.add(instanced('rocks', rockGeometry(this.def.seed), instances))
    }

    private addCacti(random: () => number): void {
        const sandy = (x: number, z: number) => this.terrain.surfaceAt(x, z) === 'sand' && this.terrain.slopeAt(x, z) < 0.35
        const instances = this.scatter(random, this.def.scenery.cacti, 6, sandy).map((position) => {
            const size = 0.7 + random() * 0.6
            this.physics.addFixedCylinder({ x: position.x, y: position.y + 1.6 * size, z: position.z }, 1.6 * size, 0.33 * size)
            return {
                position,
                rotationY: random() * Math.PI * 2,
                scale: new THREE.Vector3(size, size, size),
                color: new THREE.Color(random() > 0.5 ? '#6b8a45' : '#5d7d3f'),
                tilt: (random() - 0.5) * 0.08,
            }
        })
        this.group.add(instanced('cacti', cactusGeometry(), instances))
    }

    private addShrubs(random: () => number): void {
        const colors = ['#8e8a4c', '#a1975a', '#7b7a43', '#b0a46a'].map((c) => new THREE.Color(c))
        const instances = this.scatter(random, this.def.scenery.shrubs, 2.5).map((position) => {
            const size = 0.35 + random() * 0.75
            position.y -= size * 0.15
            return {
                position,
                rotationY: random() * Math.PI * 2,
                scale: new THREE.Vector3(size, size * 0.55, size),
                color: colors[Math.floor(random() * colors.length)],
            }
        })
        this.group.add(instanced('shrubs', faceted(new THREE.IcosahedronGeometry(1, 0)), instances, { castShadow: false }))
    }

    private addPalms(random: () => number): void {
        const pond = this.def.terrain.creek?.pond
        if (!pond || !this.def.scenery.palms) return
        const instances: Instance[] = []
        for (let i = 0; i < this.def.scenery.palms; i++) {
            const angle = (i / this.def.scenery.palms) * Math.PI * 2 + random() * 0.4
            const radius = pond.radius + 4 + random() * 9
            const x = pond.x + Math.cos(angle) * radius
            const z = pond.z + Math.sin(angle) * radius
            if (!this.free(x, z, 3)) continue
            const size = 0.85 + random() * 0.45
            const position = new THREE.Vector3(x, this.terrain.heightAt(x, z) - 0.1, z)
            instances.push({ position, rotationY: angle + Math.PI + (random() - 0.5) * 0.8, scale: new THREE.Vector3(size, size, size), color: new THREE.Color('#ffffff') })
            this.physics.addFixedCylinder({ x, y: position.y + 2, z }, 2, 0.25)
        }
        this.group.add(instanced('palms', palmGeometry(), instances, { vertexColors: true }))
    }

    // ------------------------------------------------------------------ racing furniture

    private around(fn: (sample: TrackSample, index: number) => void): void {
        this.track.samples.forEach(fn)
    }

    private addTireWalls(): void {
        const tires: Instance[] = []
        const palette = (this.def.scenery.tireColors ?? ['#1b1b1d', '#1b1b1d', '#ece6da', '#d92a1c']).map((c) => new THREE.Color(c))
        let stack = 0
        this.around((sample) => {
            if (Math.abs(sample.curvature) < 1 / 30 || sample.surface === 'sand' || sample.surface === 'mud') return
            const side = sample.curvature > 0 ? 1 : -1 // outside of the turn
            const lateral = side * (sample.width / 2 + 2.1)
            const x = sample.position.x + sample.right.x * lateral
            const z = sample.position.z + sample.right.z * lateral
            const ground = this.terrain.heightAt(x, z)
            for (let level = 0; level < 3; level++) {
                tires.push({
                    position: new THREE.Vector3(x, ground + 0.16 + level * 0.31, z),
                    rotationY: 0,
                    scale: new THREE.Vector3(1, 1, 1),
                    color: palette[(stack + (level === 1 ? 2 : 0)) % palette.length],
                })
            }
            this.physics.addFixedCylinder({ x, y: ground + 0.5, z }, 0.5, 0.55)
            stack++
        })
        const tire = new THREE.TorusGeometry(0.4, 0.16, 5, 9)
        tire.rotateX(Math.PI / 2)
        this.group.add(instanced('tireWalls', faceted(tire), tires))
    }

    /**
     * ?trail: what lines a trail. Stones pushed out along its wandering edge (where trailMaterial
     * draws it), grass and small shrubs just past it, a few rocks bedded in a mound's flanks, and
     * wooden marker posts with orange tops, leaning, every 20-30 m on alternate sides, in place of
     * the white stakes.
     */
    private addTrailside(random: () => number): void {
        const track = this.track
        const stoneColors = ['#bba58a', '#a38a74', '#c8b498', '#927d69', '#b59a7c'].map((c) => new THREE.Color(c))
        const grassColors = ['#ffffff', '#e8e0c8', '#f4ead0', '#d9d2b4'].map((c) => new THREE.Color(c))
        const stones: Instance[] = []
        const tufts: Instance[] = []
        const posts: Instance[] = []
        const caps: Instance[] = []
        const at = (s: number, lateral: number) => {
            const pose = track.poseAt(s, lateral, 0)
            const p = pose.position
            p.y = this.terrain.heightAt(p.x, p.z)
            return p
        }
        let nextPost = 12
        let postSide = 1
        for (let s = 0; s < track.length; s += 0.75) {
            if (!track.onTrail(s) || track.onKicker(s)) continue
            for (const side of [-1, 1]) {
                const edge = track.trailEdge(s, side)
                // Stones: in loose clusters along the edge, a few spilling inward
                if (random() < 0.62) {
                    const count = 1 + Math.floor(random() * 3)
                    for (let k = 0; k < count; k++) {
                        const lateral = side * (edge + (random() - 0.6) * 1.4)
                        const size = 0.05 + random() * random() * 0.2
                        const position = at(s + (random() - 0.5) * 0.7, lateral)
                        position.y -= size * 0.3
                        stones.push({ position, rotationY: random() * 6.28, scale: new THREE.Vector3(size, size * (0.5 + random() * 0.4), size * (0.8 + random() * 0.4)), color: stoneColors[Math.floor(random() * stoneColors.length)], tilt: (random() - 0.5) * 0.5 })
                    }
                }
                // Grass: tufts in small groups just past the edge, thinning outward
                if (random() < 0.3) {
                    const centre = edge + 0.3 + random() * random() * 3.2
                    const count = 1 + Math.floor(random() * 4)
                    for (let k = 0; k < count; k++) {
                        const size = 0.22 + random() * 0.3
                        tufts.push({ position: at(s + (random() - 0.5) * 1.2, side * (centre + (random() - 0.5) * 0.9)), rotationY: random() * 6.28, scale: new THREE.Vector3(size, size * (0.8 + random() * 0.5), size), color: grassColors[Math.floor(random() * grassColors.length)] })
                    }
                }
            }
            if (s >= nextPost) {
                const lateral = postSide * (track.trailEdge(s, postSide) + 1.3 + random() * 0.8)
                const position = at(s, lateral)
                const height = 1 + random() * 0.3
                const tilt = (random() - 0.5) * 0.18
                const yaw = random() * 6.28
                posts.push({ position, rotationY: yaw, scale: new THREE.Vector3(1, height, 1), color: new THREE.Color(random() > 0.5 ? '#7d5d3d' : '#6c5036'), tilt })
                caps.push({ position: position.clone(), rotationY: yaw, scale: new THREE.Vector3(1, height, 1), color: new THREE.Color('#f07a24'), tilt })
                nextPost = s + 20 + random() * 10
                postSide = -postSide
            }
        }
        // Rocks the mounds bed in their flanks (Track.bedRocks)
        const rockColors = (this.def.scenery.rockColors ?? ['#a2593b', '#b66a45', '#8f4e35', '#c07b52']).map((c) => new THREE.Color(c))
        const bedded = track.dressing.map((rock, k) => ({
            position: rock.position,
            rotationY: rock.yaw,
            scale: new THREE.Vector3(rock.size, rock.size * 0.7, rock.size * 0.9),
            color: rockColors[k % rockColors.length],
            tilt: 0.2,
        }))
        this.group.add(instanced('trailStones', rockGeometry(this.def.seed + 31), [...stones, ...bedded], { castShadow: false }))
        const tuftMesh = instanced('grass', tuftGeometry(), tufts, { vertexColors: true, castShadow: false })
        ;(tuftMesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
        this.group.add(tuftMesh)
        const post = new THREE.BoxGeometry(0.11, 1, 0.11)
        post.translate(0, 0.5, 0)
        const cap = new THREE.BoxGeometry(0.13, 0.16, 0.13)
        cap.translate(0, 0.94, 0)
        const capMesh = instanced('postCaps', faceted(cap), caps, { castShadow: false })
        // ?time: the caps glow at night (DayCycle scales emissiveIntensity by nightGlow; bloom under ?look)
        const capMaterial = capMesh.material as THREE.MeshStandardMaterial
        capMaterial.emissive.set('#ff7a2a')
        capMaterial.emissiveIntensity = 0
        capMaterial.userData.nightGlow = 2.4
        this.group.add(instanced('posts', faceted(post), posts, { castShadow: true }), capMesh)
    }

    /** ?trail: nature standing in the trail (TrackDef.islands), solid: an outcrop's rocks, a cactus. */
    private addIslands(random: () => number): void {
        const rockColors = (this.def.scenery.rockColors ?? ['#a2593b', '#b66a45', '#8f4e35', '#c07b52']).map((c) => new THREE.Color(c))
        const rocks: Instance[] = []
        const saguaros: Instance[] = []
        const barrels: Instance[] = []
        for (const island of this.track.islands) {
            const centre = this.track.poseAt(island.distance, island.lateral, 0).position
            const ground = (x: number, z: number) => this.terrain.heightAt(x, z)
            if (island.kind === 'outcrop') {
                // One big rock and a few smaller leaning on it
                for (let k = 0; k < 6; k++) {
                    const big = k === 0
                    const angle = random() * Math.PI * 2
                    const reach = big ? 0 : island.radius * (0.45 + random() * 0.45)
                    const x = centre.x + Math.cos(angle) * reach
                    const z = centre.z + Math.sin(angle) * reach
                    const size = big ? island.radius * 0.75 : 0.35 + random() * 0.55
                    const scale = new THREE.Vector3(size * (0.9 + random() * 0.4), size * (0.65 + random() * 0.4), size * (0.9 + random() * 0.4))
                    const position = new THREE.Vector3(x, ground(x, z) - scale.y * 0.22, z)
                    rocks.push({ position, rotationY: random() * 6.28, scale, color: rockColors[Math.floor(random() * rockColors.length)], tilt: (random() - 0.5) * 0.5 })
                    if (size > 0.45) this.physics.addFixedBall({ x, y: position.y + scale.y * 0.2, z }, Math.min(scale.x, scale.z) * 0.85)
                }
            } else if (island.kind === 'saguaro') {
                const size = 1.15 + random() * 0.2
                const position = new THREE.Vector3(centre.x, ground(centre.x, centre.z), centre.z)
                this.physics.addFixedCylinder({ x: position.x, y: position.y + 1.6 * size, z: position.z }, 1.6 * size, 0.33 * size)
                if (!this.def.scenery.trailKit) saguaros.push({ position, rotationY: random() * 6.28, scale: new THREE.Vector3(size, size, size), color: new THREE.Color('#5d7d3f'), tilt: (random() - 0.5) * 0.06 })
            } else {
                const size = island.radius / 0.42
                const position = new THREE.Vector3(centre.x, ground(centre.x, centre.z) - 0.05, centre.z)
                this.physics.addFixedCylinder({ x: position.x, y: position.y + 0.4 * size, z: position.z }, 0.4 * size, 0.4 * size)
                if (!this.def.scenery.trailKit) barrels.push({ position, rotationY: random() * 6.28, scale: new THREE.Vector3(size, size, size), color: new THREE.Color('#62823f') })
            }
        }
        if (rocks.length) this.group.add(instanced('outcrops', rockGeometry(this.def.seed + 57), rocks))
        if (saguaros.length) this.group.add(instanced('saguaros', cactusGeometry(), saguaros))
        if (barrels.length) this.group.add(instanced('barrels', barrelGeometry(), barrels))
    }

    private addStakes(): void {
        const stakes: Instance[] = []
        const orange = new THREE.Color('#ff7a1a')
        const white = new THREE.Color('#f2eee6')
        this.around((sample, i) => {
            if (sample.surface === 'asphalt' || i % 8 || this.track.onKicker(sample.distance)) return
            for (const side of [-1, 1]) {
                const lateral = side * (sample.width / 2 + 1)
                const x = sample.position.x + sample.right.x * lateral
                const z = sample.position.z + sample.right.z * lateral
                stakes.push({ position: new THREE.Vector3(x, this.terrain.heightAt(x, z), z), rotationY: 0, scale: new THREE.Vector3(1, 1, 1), color: (i / 8) % 2 ? orange : white })
            }
        })
        const stake = new THREE.BoxGeometry(0.1, 1.3, 0.1)
        stake.translate(0, 0.65, 0)
        this.group.add(instanced('stakes', faceted(stake), stakes, { castShadow: false }))
    }

    private addFlags(): void {
        const poles: Instance[] = []
        const flags: Instance[] = []
        const red = new THREE.Color('#e0241b')
        const white = new THREE.Color('#f4f1ea')
        const grey = new THREE.Color('#bdb7a9')
        const m = this.track.samples.length
        for (let k = -24; k <= 40; k += 8) {
            const sample = this.track.samples[(k + m) % m]
            if (sample.surface !== 'asphalt') continue
            for (const side of [-1, 1]) {
                const lateral = side * (sample.width / 2 + 4.5)
                const x = sample.position.x + sample.right.x * lateral
                const z = sample.position.z + sample.right.z * lateral
                const position = new THREE.Vector3(x, this.terrain.heightAt(x, z), z)
                const yaw = Math.atan2(-sample.tangent.z, sample.tangent.x)
                poles.push({ position, rotationY: 0, scale: new THREE.Vector3(1, 1, 1), color: grey })
                flags.push({ position, rotationY: yaw + Math.PI, scale: new THREE.Vector3(1, 1, 1), color: (k / 8 + side) % 2 ? red : white })
            }
        }
        const pole = new THREE.CylinderGeometry(0.04, 0.05, 5.2, 5)
        pole.translate(0, 2.6, 0)
        const flag = new THREE.BufferGeometry()
        flag.setAttribute('position', new THREE.Float32BufferAttribute([0, 5.1, 0, 0, 3.9, 0, 1.5, 4.5, 0.0, 0, 5.1, 0, 1.5, 4.5, 0, 0, 3.9, 0], 3))
        flag.computeVertexNormals()
        this.group.add(instanced('flagPoles', faceted(pole), poles, { castShadow: false }))
        this.group.add(instanced('flags', flag, flags, { castShadow: false }))
    }

    private addGantry(): void {
        const sample = this.track.samples[0]
        const yaw = Math.atan2(-sample.tangent.z, sample.tangent.x)
        const gantry = new THREE.Group()
        gantry.position.copy(sample.position)
        gantry.rotation.y = yaw
        const frame = new THREE.MeshStandardMaterial({ color: '#e6e0d2', roughness: 0.7 })
        const dark = new THREE.MeshStandardMaterial({ color: '#1c1c1f', roughness: 0.8 })
        const half = sample.width / 2 + 1.4
        for (const side of [-1, 1]) {
            const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.4, 0.7), frame)
            pillar.position.set(0, 3.7 - 0.5, side * half)
            pillar.castShadow = true
            gantry.add(pillar)
            const world = new THREE.Vector3(0, 0, side * half).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(sample.position)
            this.physics.addFixedCylinder({ x: world.x, y: world.y + 3, z: world.z }, 3.5, 0.45)
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1.9, half * 2 + 0.7), dark)
        beam.position.set(0, 6.6, 0)
        beam.castShadow = true
        gantry.add(beam)
        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 5), dark)
        housing.position.set(-0.1, 5.25, 0)
        gantry.add(housing)

        // Sign: canvas texture with the map name
        const canvas = document.createElement('canvas')
        canvas.width = 1024
        canvas.height = 128
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#e0241b'
        ctx.fillRect(0, 0, 1024, 128)
        ctx.fillStyle = '#ffffff'
        ctx.font = '900 76px Archivo, system-ui, sans-serif'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.fillText(`RCNG · ${this.def.name.toUpperCase()}`, 512, 68)
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 - 1, (half * 2 - 1) / 8), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 }))
        sign.position.set(-0.52, 6.6, 0)
        sign.rotation.y = -Math.PI / 2
        gantry.add(sign)

        // Three start lights facing the grid (mirrored by the HUD)
        for (let i = 0; i < 3; i++) {
            const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8), this.lightMaterials.off)
            lamp.position.set(-0.4, 5.25, (i - 1) * 1.3)
            gantry.add(lamp)
            this.lights.push(lamp)
        }
        this.group.add(gantry)
    }

    /** The lap's own start arch (its set kit): the start lights and the signs go on its marks. */
    private addStartArch(piece: SetPiece): void {
        const sample = this.track.samples[0]
        const arch = new THREE.Group()
        arch.name = 'startArch'
        arch.position.copy(sample.position)
        arch.rotation.y = Math.atan2(-sample.tangent.z, sample.tangent.x)
        arch.add(...pieceMeshes(piece, 'startArch', this.def.sets?.glow ?? 0))
        const lens = new THREE.CylinderGeometry(1, 1, 1, 16)
        const text = `RCNG · ${this.def.name.toUpperCase()}`
        for (const marker of piece.markers) {
            if (marker.role === 'sign') arch.add(signMesh(text, marker))
            else if (marker.role === 'lamp') {
                // A lens on its mark, facing the grid (mirrored by the HUD)
                const lamp = new THREE.Mesh(lens, this.lightMaterials.off)
                lamp.applyMatrix4(marker.matrix)
                arch.add(lamp)
                this.lights[marker.index] = lamp
            }
        }
        arch.updateMatrix()
        addPieceColliders(this.physics, piece, arch.matrix)
        this.group.add(arch)
    }

    private addGrandstand(): void {
        const index = this.track.indexAt(28)
        const sample = this.track.samples[index]
        if (sample.surface !== 'asphalt') return
        const yaw = Math.atan2(-sample.tangent.z, sample.tangent.x)
        const lateral = sample.width / 2 + 10
        const base = sample.position.clone().addScaledVector(sample.right, lateral)
        base.y = this.terrain.heightAt(base.x, base.z)
        const parts: THREE.BufferGeometry[] = []
        const length = 34
        for (let row = 0; row < 5; row++) {
            const step = new THREE.BoxGeometry(length, 0.9 * (row + 1), 1.6)
            step.translate(0, 0.45 * (row + 1), row * 1.6)
            parts.push(paint(faceted(step), row % 2 ? '#d9d2c4' : '#c9c1b2'))
            const seats = new THREE.BoxGeometry(length - 0.6, 0.25, 0.5)
            seats.translate(0, 0.9 * (row + 1) + 0.12, row * 1.6 - 0.4)
            parts.push(paint(faceted(seats), row % 2 ? '#e0241b' : '#f2eee6'))
        }
        for (const x of [-length / 2 + 0.5, length / 2 - 0.5]) {
            const post = new THREE.BoxGeometry(0.3, 7.5, 0.3)
            post.translate(x, 3.75, 7.6)
            parts.push(paint(faceted(post), '#1c1c1f'))
        }
        const roof = new THREE.BoxGeometry(length + 1, 0.25, 9)
        roof.rotateX(-0.12)
        roof.translate(0, 7.6, 3.4)
        parts.push(paint(faceted(roof), '#26272b'))
        const mesh = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }))
        mesh.position.copy(base)
        mesh.rotation.y = yaw
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.name = 'grandstand'
        this.group.add(mesh)
        const center = new THREE.Vector3(0, 2.2, 3.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(base)
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
        this.physics.addFixedBox({ halfExtents: [length / 2, 2.4, 4], position: center, rotation: { x: q.x, y: q.y, z: q.z, w: q.w } })
    }

    // ------------------------------------------------------------------ prop kit

    /**
     * A world's Blender prop kit: each top-level node of the glb is one prop. Its meshes are
     * merged into one vertex-coloured geometry (material colours baked in), so a prop costs
     * one instanced draw call however many times it's placed.
     */
    private async addKit(kit: KitDef, random: () => number): Promise<void> {
        const url = kit.url
        let root: THREE.Object3D
        try {
            root = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)).scene
        } catch (error) {
            console.warn(`[scenery] no prop kit at ${url}`, error)
            return
        }
        root.updateMatrixWorld(true)
        const props = new Map<string, { geometry: THREE.BufferGeometry; box: THREE.Box3 }>()
        for (const node of root.children) {
            const parts: THREE.BufferGeometry[] = []
            const inverse = node.matrixWorld.clone().invert()
            node.traverse((child) => {
                const mesh = child as THREE.Mesh
                if (!mesh.isMesh) return
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
                const color = (materials[0] as THREE.MeshStandardMaterial).color ?? new THREE.Color('#ffffff')
                // Positions arrive quantized (normalized int16, KHR_mesh_quantization): read them out
                // as floats first, or transforming them in place clamps every vertex to ±1
                const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
                const quantized = source.getAttribute('position')
                const positions = new Float32Array(quantized.count * 3)
                for (let i = 0; i < quantized.count; i++) positions.set([quantized.getX(i), quantized.getY(i), quantized.getZ(i)], i * 3)
                const geometry = new THREE.BufferGeometry()
                geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
                geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld))
                geometry.computeVertexNormals()
                parts.push(paint(geometry, `#${color.getHexString()}`))
            })
            if (!parts.length) continue
            const geometry = mergeGeometries(parts)!
            geometry.computeBoundingBox()
            props.set(node.name, { geometry, box: geometry.boundingBox! })
        }

        const placed = new Map<string, Instance[]>()
        const white = new THREE.Color('#ffffff')
        const place = (name: string, x: number, z: number, yaw: number, size: number, collide: boolean) => {
            const prop = props.get(name)
            if (!prop) return
            const position = new THREE.Vector3(x, this.terrain.heightAt(x, z), z)
            let list = placed.get(name)
            if (!list) placed.set(name, (list = []))
            list.push({ position, rotationY: yaw, scale: new THREE.Vector3(size, size, size), color: white })
            if (collide) {
                const { min, max } = prop.box
                const radius = Math.max(max.x - min.x, max.z - min.z) * 0.42 * size
                const half = ((max.y - min.y) / 2) * size
                this.physics.addFixedCylinder({ x, y: position.y + min.y * size + half, z }, half, radius)
            }
        }
        for (const spot of kit.at ?? []) place(spot.prop, spot.x, spot.z, THREE.MathUtils.degToRad(spot.yaw), spot.scale ?? 1, spot.collide ?? true)
        // ?trail: the islands' cacti and the outcrop's slab, from the kit (addIslands gave them their colliders)
        if (TRAIL) {
            for (const island of this.track.islands) {
                const { position, yaw } = this.track.poseAt(island.distance, island.lateral, 0)
                if (island.kind === 'outcrop') place('slab', position.x, position.z, yaw + 0.4, island.radius / 1.35, false)
                else if (props.has(island.kind)) place(island.kind, position.x, position.z, random() * Math.PI * 2, island.kind === 'barrel' ? island.radius / 0.42 : 1.05, false)
            }
        }
        for (const rule of kit.scatter ?? []) {
            const near = rule.near
            const accept = near ? (x: number, z: number) => Math.hypot(x - near.x, z - near.z) < near.radius : undefined
            const spots = near
                ? this.scatterNear(random, rule.count, rule.clearance, near)
                : rule.along
                  ? this.scatterAlong(random, rule.count, rule.clearance, rule.along)
                  : this.scatter(random, rule.count, rule.clearance, accept)
            for (const spot of spots) {
                const size = rule.scale[0] + random() * (rule.scale[1] - rule.scale[0])
                place(rule.prop, spot.x, spot.z, random() * Math.PI * 2, size, rule.collide ?? false)
            }
        }
        const group = new THREE.Group()
        group.name = 'kit'
        for (const [name, instances] of placed) group.add(instanced(`kit:${name}`, props.get(name)!.geometry, instances, { vertexColors: true }))
        group.updateMatrixWorld(true)
        group.traverse((object) => {
            object.matrixAutoUpdate = false
        })
        this.group.add(group)
    }

    /** Like scatter, but drawn from a circle (props that cluster: ice by the lake, kit by the base). */
    /** Spots in a band beside the route: from `clearance` past the edge out to `clearance + along`. */
    private scatterAlong(random: () => number, count: number, clearance: number, along: number) {
        const spots: THREE.Vector3[] = []
        const samples = this.track.samples
        const length = this.track.length
        // Not beside a kicker, its run-up or its landing: a car that leaves the line there needs room
        const kicker = (d: number) => this.track.kickerSpans.some((k) => (d - (k.from - 18) + length) % length < ((k.to - k.from + length) % length) + 42)
        for (let tries = 0; spots.length < count && tries < count * 30; tries++) {
            const sample = samples[Math.floor(random() * samples.length)]
            if (kicker(sample.distance)) continue
            const lateral = (random() < 0.5 ? -1 : 1) * (sample.width / 2 + clearance + 0.3 + random() * along)
            const x = sample.position.x + sample.right.x * lateral
            const z = sample.position.z + sample.right.z * lateral
            if (!this.free(x, z, clearance)) continue
            spots.push(new THREE.Vector3(x, this.terrain.heightAt(x, z), z))
        }
        return spots
    }

    private scatterNear(random: () => number, count: number, clearance: number, near: { x: number; z: number; radius: number }) {
        const spots: THREE.Vector3[] = []
        for (let tries = 0; spots.length < count && tries < count * 30; tries++) {
            const angle = random() * Math.PI * 2
            const r = Math.sqrt(random()) * near.radius
            const x = near.x + Math.cos(angle) * r
            const z = near.z + Math.sin(angle) * r
            if (!this.free(x, z, clearance)) continue
            spots.push(new THREE.Vector3(x, this.terrain.heightAt(x, z), z))
        }
        return spots
    }

    // ------------------------------------------------------------------ horizon

    private addBackdrop(random: () => number): void {
        const parts: THREE.BufferGeometry[] = []
        const half = this.def.terrain.size / 2
        const count = this.def.scenery.backdropMesas
        if (!count) return // a map can have none (the Moon: its crater rim is the horizon)
        const bands = this.def.scenery.backdropColors ?? ['#a7593b', '#b86b45', '#9c5236']
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 + random() * 0.3
            const distance = half * 1.55 + random() * half * 1.6
            const radius = 30 + random() * 60
            const height = 45 + random() * 85
            const sides = 7 + Math.floor(random() * 5)
            const shape = new THREE.Shape()
            for (let k = 0; k < sides; k++) {
                const a = (k / sides) * Math.PI * 2
                const r = radius * (0.75 + random() * 0.5)
                if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
                else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
            }
            const levels = 3
            for (let level = 0; level < levels; level++) {
                const slab = new THREE.ExtrudeGeometry(shape, { depth: height / levels, bevelEnabled: false })
                slab.rotateX(-Math.PI / 2)
                const shrink = 1 - level * 0.05
                slab.scale(shrink, 1, shrink)
                slab.translate(Math.cos(angle) * distance, this.terrain.edgeHeight - 3 + (level * height) / levels, Math.sin(angle) * distance)
                parts.push(paint(faceted(slab), bands[level % bands.length]))
            }
        }
        const merged = mergeGeometries(parts)!
        const backdrop = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
        backdrop.name = 'backdrop'
        this.group.add(backdrop)
    }
}
