// The look pipeline (on unless ?look=0 or ?classic): post effects over one scene pass, each one
// switchable at runtime so it can be judged and priced on its own (rcng.stage.look.set({ ao: true })).
// Contact shadows (GTAO) are the costliest, so they wait for ?ao; tilt-shift is for the isometric
// view and the paddock (Stage.setTilt), since in chase it blurs the road ahead.
//
//   scene pass (no MSAA) ─┬─ GTAO (half res, normals rebuilt from depth) ── multiplied in
//                         ├─ bloom (only what's brighter than white: lamps, flames, pops)
//                         ├─ tilt-shift: a half-res blur mixed in by distance from the focus
//                         ├─ grade: warmth, saturation, vignette
//                         └─ tone map → FXAA (edges, since the pass has no MSAA)

import * as THREE from 'three/webgpu'
import { optIn } from '../core/flags'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js'

const { pass, uniform, vec2, vec4, float, mix, smoothstep, screenUV, abs, length, renderOutput, saturation } = THREE.TSL

export interface LookOptions {
    ao: boolean
    bloom: boolean
    tilt: boolean
    grade: boolean
    aa: boolean
}

export class Look {
    readonly pipeline: THREE.RenderPipeline
    /** View depth (m) the tilt-shift keeps sharp: the car's, set every frame. */
    readonly focus = uniform(50)
    readonly aoStrength = uniform(0.9)
    readonly tiltStrength = uniform(1)
    /** The grade's saturation and colour balance (the day cycle cools and drains them at night). */
    readonly saturation = uniform(1.12)
    readonly tint = uniform(new THREE.Color(1.035, 1.0, 0.955))
    readonly options: LookOptions = { ao: optIn('ao'), bloom: true, tilt: true, grade: true, aa: true }
    /** The AO pass, for tuning from the console (radius, samples, resolutionScale). */
    occlusion: ReturnType<typeof ao> | null = null
    private readonly forward = new THREE.Vector3()
    private readonly toTarget = new THREE.Vector3()

    constructor(
        renderer: THREE.WebGPURenderer,
        private readonly scene: THREE.Scene,
        private readonly camera: THREE.PerspectiveCamera,
    ) {
        this.pipeline = new THREE.RenderPipeline(renderer)
        this.build()
    }

    set(options: Partial<LookOptions>): LookOptions {
        Object.assign(this.options, options)
        this.build()
        return this.options
    }

    private build(): void {
        const o = this.options
        const scenePass = pass(this.scene, this.camera, { samples: 0 })
        const color = scenePass.getTextureNode('output')
        const depth = scenePass.getTextureNode('depth')
        let node = vec4(color.rgb, 1)

        if (o.ao) {
            const occlusion = (this.occlusion = ao(depth, null as never, this.camera)) // no normals: rebuilt from depth
            occlusion.resolutionScale = 0.5
            occlusion.radius.value = 1.6
            occlusion.thickness.value = 2
            occlusion.distanceExponent.value = 1.4
            occlusion.samples.value = 12
            node = vec4(node.rgb.mul(mix(float(1), occlusion.getTextureNode().sample(screenUV).r, this.aoStrength)), 1)
        }
        if (o.bloom) node = vec4(node.rgb.add(vec4(bloom(node, 0.35, 0.35, 0.95)).rgb), 1)
        if (o.tilt) {
            const blurred = gaussianBlur(node, null, 3, { resolutionScale: 0.5 })
            const away = abs(scenePass.getViewZNode().negate().sub(this.focus))
            const amount = smoothstep(this.focus.mul(0.1), this.focus.mul(0.42), away).mul(this.tiltStrength)
            node = vec4(mix(node.rgb, blurred.rgb, amount), 1)
        }
        if (o.grade) {
            const warm = saturation(node.rgb, this.saturation).mul(this.tint)
            const vignette = float(1).sub(smoothstep(0.42, 0.95, length(screenUV.sub(0.5).mul(vec2(1.25, 1)))).mul(0.32))
            node = vec4(warm.mul(vignette), 1)
        }

        if (o.aa) {
            this.pipeline.outputColorTransform = false
            this.pipeline.outputNode = fxaa(renderOutput(node))
        } else {
            this.pipeline.outputColorTransform = true
            this.pipeline.outputNode = node
        }
        this.pipeline.needsUpdate = true
    }

    /** Focus on what the camera looks at (its view depth), then draw. */
    render(target: THREE.Vector3): void {
        this.camera.getWorldDirection(this.forward)
        this.focus.value = Math.max(4, this.toTarget.copy(target).sub(this.camera.position).dot(this.forward))
        this.pipeline.render()
    }
}
