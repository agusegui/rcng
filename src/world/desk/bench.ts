// What a part of the desk needs to build itself (Desk hands it over): the merged bin of small things,
// a way to add a mesh or a solid, and the lap it stands beside.

import type * as THREE from 'three/webgpu'
import type { SurfaceId } from '../../data/surfaces'
import type { Physics } from '../../physics/Physics'
import type { Track } from '../map/Track'
import type { Parts } from './parts'
import type { Along, Lie } from './types'

export interface Bench {
    parts: Parts
    track: Track
    physics: Physics
    random: () => number
    /** Metres along the lap. */
    along(at: Along): number
    /** A thing's frame, resting on whatever lies under it. */
    frame(at: Lie): THREE.Matrix4
    mesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh
    /** A solid box: half extents, its middle in `frame`. */
    solid(frame: THREE.Matrix4, half: [number, number, number], x?: number, y?: number, z?: number, surface?: SurfaceId): void
}
