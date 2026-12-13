import * as THREE from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { TireSpec } from '../data/tires'
import type { VehicleSpec } from '../data/vehicles'
import { createPlaceholderBody, createPlaceholderTire } from './placeholders'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<string, Promise<THREE.Object3D | null>>()

export type AssetSource = 'model' | 'placeholder'

/**
 * Loads a .glb if it exists, else returns null. The Vite dev server answers unknown
 * paths with index.html, so a missing model is detected by content type.
 */
async function loadOptional(url: string): Promise<THREE.Object3D | null> {
    try {
        const head = await fetch(url, { method: 'HEAD' })
        const type = head.headers.get('content-type') ?? ''
        if (!head.ok || type.includes('text/html')) return null
        const gltf = await loader.loadAsync(url)
        gltf.scene.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
                child.castShadow = true
                child.receiveShadow = true
            }
        })
        return gltf.scene
    } catch (error) {
        console.warn(`[assets] failed to load ${url}`, error)
        return null
    }
}

function loadCached(url: string) {
    let promise = cache.get(url)
    if (!promise) {
        promise = loadOptional(url)
        cache.set(url, promise)
    }
    return promise
}

export async function loadBody(spec: VehicleSpec): Promise<{ object: THREE.Object3D; source: AssetSource }> {
    const model = spec.model ? await loadCached(spec.model) : null
    if (model) return { object: model.clone(true), source: 'model' }
    return { object: createPlaceholderBody(), source: 'placeholder' }
}

export async function loadTire(spec: TireSpec): Promise<{ object: THREE.Object3D; source: AssetSource }> {
    const model = spec.model ? await loadCached(spec.model) : null
    if (model) return { object: model, source: 'model' }
    return { object: createPlaceholderTire(spec), source: 'placeholder' }
}

/** A car's engine family and turbos (one node per part; PartsVisual clones them). Null while missing. */
export function loadEngines(car: VehicleSpec['id']): Promise<THREE.Object3D | null> {
    return loadCached(`/models/engines/${car}.glb`)
}

/** The arsenal's shared units: guns, rocket pods, rounds, bombs (ArmsVisual clones them). */
export function loadWeapons(): Promise<THREE.Object3D | null> {
    return loadCached('/models/arsenal/weapons.glb')
}

/** A car's own arsenal brackets and armour pieces, chassis space. Null while missing. */
export function loadArsenal(car: VehicleSpec['id']): Promise<THREE.Object3D | null> {
    return loadCached(`/models/arsenal/${car}.glb`)
}

/** A node's `rcng` extras (Blender custom property, a JSON string), parsed. */
export function extras<T = Record<string, unknown>>(node: THREE.Object3D | null | undefined): T | null {
    const raw = node?.userData?.rcng
    if (typeof raw !== 'string') return (raw as T) ?? null
    try {
        return JSON.parse(raw) as T
    } catch {
        return null
    }
}
