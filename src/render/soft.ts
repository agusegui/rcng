// Soft edges for see-through effects (dust, lamp beams): fade a surface out where it meets what's
// behind it, so a puff or a beam that dips into the ground leaves no hard line across it.
//
// Under the look those effects have a pass of their own (render/AirPass.ts), drawn after the scene:
// `sceneDepth` is the depth the scene left, which is also what hides them behind things. Without the
// look they're drawn in the scene itself, and read a copy of its depth made in the middle of it.

import * as THREE from 'three/webgpu'
import { lookPart } from '../core/flags'

const { texture, screenUV, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar, positionView, clamp } = THREE.TSL

/** Dust and beams are drawn in their own pass (they are whenever there's a look to lay them into). */
export const AIR_PASS = lookPart('look')

/** The depth of the scene pass the air is being drawn over (AirPass points it at each view's own). */
export const sceneDepth = texture(new THREE.DepthTexture(1, 1))

/** 0 where this surface touches what's behind it (or is hidden by it), 1 once it is `soft` metres in front of it. */
export function softEdge(soft: number | THREE.Node<'float'>) {
    const depth = AIR_PASS ? sceneDepth.sample(screenUV) : viewportDepthTexture()
    const behind = perspectiveDepthToViewZ(depth.x, cameraNear, cameraFar)
    return clamp(positionView.z.sub(behind).div(soft), 0, 1)
}
