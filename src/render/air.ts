// What the air holds, shared by the effects that light it or read it: the
// cars' headlights (CarLamps registers them) and the dust in it (Dust answers `dustAt`). Kept here so
// the dust can be lit by the lamps and the lamps' beams can show in the dust without the two
// modules importing each other.

import * as THREE from 'three/webgpu'

/** A headlight pair, as the dust sees it: where it shines from, which way, and how bright (0..1). */
export interface Lamp {
    readonly position: THREE.Vector3
    readonly direction: THREE.Vector3
    strength: number
}

export const air = {
    /** Every car's headlights (?time). */
    lamps: new Set<Lamp>(),
    /** How much dust hangs in the air at (x, z), as visibility lost per metre (?dust; 0 without it). */
    dustAt: (_x: number, _z: number): number => 0,
}
