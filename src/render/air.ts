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
    /** Before each frame is drawn: put the beam and lenses, which live in `air.scene`, where the car is. */
    follow(): void
}

export const air = {
    /**
     * What hangs in the air and is drawn in a pass of its own (render/AirPass.ts): dust and beams.
     * Without the look it's a part of the main scene (Stage.create).
     */
    scene: new THREE.Scene(),
    /** Every car's headlights (?time). */
    lamps: new Set<Lamp>(),
    /** How much dust hangs in the air at (x, z), as visibility lost per metre (?dust; 0 without it). */
    dustAt: (_x: number, _z: number): number => 0,
}
