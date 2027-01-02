// The air's own pass: dust, spray and lamp beams (air.scene), drawn after the scene at half its width
// and height, then laid over it (Look). They're soft, so half the detail shows no difference, and it
// saves twice:
//
//   overlap   a wheel's puffs lie many deep: a quarter of the pixels for every layer
//   depth     their soft edges read the scene's depth. Drawn inside the scene, that meant stopping it
//             halfway, copying the depth and loading everything back; here it's already finished
//
// What comes out is premultiplied: colour to add, and in alpha how much of the scene it covers.

import * as THREE from 'three/webgpu'
import { sceneDepth } from './soft'

/** The air's size against the scene's, each way. */
const SCALE = 0.5

export class AirPass extends THREE.PassNode {
    constructor(
        private readonly over: THREE.PassNode,
        scene: THREE.Scene,
        camera: THREE.PerspectiveCamera,
    ) {
        super(THREE.PassNode.COLOR, scene, camera, { samples: 0, depthBuffer: false })
        this.setResolutionScale(SCALE)
    }

    updateBefore(frame: THREE.NodeFrame): boolean | undefined {
        // The scene first, whatever order the graph was built in: this reads its depth
        frame.updateBeforeNode(this.over)
        sceneDepth.value = this.over.renderTarget.depthTexture!
        return super.updateBefore(frame)
    }
}
