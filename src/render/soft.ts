// Soft edges for see-through effects (dust, lamp beams): fade a surface out where it meets what's
// behind it, so a puff or a beam that dips into the ground leaves no hard line across it. Reads
// the depth of what's already drawn (three copies the depth buffer once a frame for this).

import * as THREE from 'three/webgpu'

const { viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar, positionView, clamp } = THREE.TSL

/** 0 where this surface touches what's behind it, 1 once it is `soft` metres in front of it. */
export function softEdge(soft: number | THREE.Node<'float'>) {
    const behind = perspectiveDepthToViewZ(viewportDepthTexture().x, cameraNear, cameraFar)
    return clamp(positionView.z.sub(behind).div(soft), 0, 1)
}
