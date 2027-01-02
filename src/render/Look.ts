// The look pipeline (on unless ?look=0 or ?classic): post effects over one scene pass, each one
// switchable at runtime so it can be judged and priced on its own (rcng.stage.look.set({ ao: true })).
// What's on comes from the quality tier (render/quality.ts, applied by Stage): contact shadows
// (GTAO) are the costliest, so only Ultra (or ?ao) has them; tilt-shift is for the isometric view
// and the paddock (Stage.setTilt), since in chase it blurs the road ahead. Split screen runs one
// per view (Stage.setViews): the scene pass is drawn at the view's size, the grade is shared.
//
//   scene pass (no MSAA) ─┬─ air: dust and beams, a half-size pass of their own laid over it (AirPass)
//                         ├─ GTAO (half res, normals rebuilt from depth) ── multiplied in
//                         ├─ bloom (only what's brighter than white: lamps, flames, pops)
//                         ├─ tilt-shift: a half-res blur mixed in by distance from the focus
//                         ├─ grade: warmth, saturation, vignette
//                         └─ tone map → FXAA (edges, since the pass has no MSAA)

import * as THREE from 'three/webgpu'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js'
import { air } from './air'
import { AirPass } from './AirPass'

const { pass, uniform, vec2, vec4, float, mix, smoothstep, screenUV, abs, length, renderOutput, saturation, rtt } = THREE.TSL

/** An in-between texture of the chain, as fitted to a split-screen view: `scale` of its size each way. */
type Between = { width: number | null; height: number | null; renderTarget: THREE.RenderTarget }
interface Sized {
    rtt: Between
    scale: number
}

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
    aoStrength = uniform(0.9)
    tiltStrength = uniform(1)
    /** The grade's saturation and colour balance (the day cycle cools and drains them at night). */
    saturation = uniform(1.12)
    tint = uniform(new THREE.Color(1.035, 1.0, 0.955))
    readonly options: LookOptions = { ao: false, bloom: true, tilt: true, grade: true, aa: true }
    /** A split-screen view's size in device pixels: every pass draws at it, not the canvas's. */
    viewSize: { width: number; height: number } | null = null
    /** The passes' in-between textures (the blur's input, FXAA's), sized here in a view. */
    private rtts: Sized[] = []
    /** The AO pass, for tuning from the console (radius, samples, resolutionScale). */
    occlusion: ReturnType<typeof ao> | null = null
    private readonly forward = new THREE.Vector3()
    private readonly toTarget = new THREE.Vector3()

    /** `options`: what's on (the quality tier's pick); `shared`: another view's look, whose strengths and grade this one follows (split screen). */
    constructor(
        private readonly renderer: THREE.WebGPURenderer,
        private readonly scene: THREE.Scene,
        private readonly camera: THREE.PerspectiveCamera,
        options: Partial<LookOptions> = {},
        shared?: Look,
    ) {
        Object.assign(this.options, options)
        if (shared) {
            this.aoStrength = shared.aoStrength
            this.tiltStrength = shared.tiltStrength
            this.saturation = shared.saturation
            this.tint = shared.tint
            Object.assign(this.options, shared.options)
        }
        this.pipeline = new THREE.RenderPipeline(renderer)
        this.build()
    }

    set(options: Partial<LookOptions>): LookOptions {
        Object.assign(this.options, options)
        this.build()
        return this.options
    }

    private passes: THREE.PassNode[] = []

    private build(): void {
        const o = this.options
        const scenePass = this.fit(pass(this.scene, this.camera, { samples: 0 }))
        this.rtts = []
        const color = scenePass.getTextureNode('output')
        const depth = scenePass.getTextureNode('depth')
        const airPass = this.fit(new AirPass(scenePass, air.scene, this.camera))
        this.passes = [scenePass, airPass]
        const haze = airPass.getTextureNode('output')
        let node = vec4(color.rgb.mul(float(1).sub(haze.a)).add(haze.rgb), 1)

        if (o.ao) {
            const occlusion = (this.occlusion = this.fit(ao(depth, null as never, this.camera))) // no normals: rebuilt from depth
            occlusion.resolutionScale = 0.5
            occlusion.radius.value = 1.6
            occlusion.thickness.value = 2
            occlusion.distanceExponent.value = 1.4
            occlusion.samples.value = 12
            node = vec4(node.rgb.mul(mix(float(1), occlusion.getTextureNode().sample(screenUV).r, this.aoStrength)), 1)
        }
        if (o.bloom) node = vec4(node.rgb.add(vec4(this.fit(this.light(bloom(node, 0.35, 0.35, 0.95)))).rgb), 1)
        if (o.tilt) {
            // Blurred at half size, so that's all it's handed: a full-size copy to shrink cost more than the blur
            const half = this.between(node, 0.5)
            const blurred = gaussianBlur(half, null, 3)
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
            // In the screen's own colours by now, so the screen's own 8 bits hold it
            const output = fxaa(this.between(renderOutput(node), 1, THREE.UnsignedByteType))
            this.pipeline.outputNode = output
        } else {
            this.pipeline.outputColorTransform = true
            this.pipeline.outputNode = node
        }
        this.pipeline.needsUpdate = true
    }

    /** What's been drawn so far, as a texture the next pass can read. */
    private between(node: THREE.Node<'vec4'>, scale: number, type: THREE.TextureDataType = THREE.HalfFloatType) {
        const texture = rtt(node, null as never, null as never, { type, resolutionScale: scale } as never)
        this.rtts.push({ rtt: texture as unknown as Between, scale })
        return texture
    }

    /**
     * The glow's own textures in 4 bytes a pixel instead of 8, where the GPU can draw to that: it
     * goes through a dozen of them, and needs the range over white but no alpha.
     */
    private light(glow: ReturnType<typeof bloom>): ReturnType<typeof bloom> {
        if (!this.renderer.hasFeature('rg11b10ufloat-renderable')) return glow
        const inside = glow as unknown as { _renderTargetBright: THREE.RenderTarget; _renderTargetsHorizontal: THREE.RenderTarget[]; _renderTargetsVertical: THREE.RenderTarget[] }
        for (const { texture } of [inside._renderTargetBright, ...inside._renderTargetsHorizontal, ...inside._renderTargetsVertical]) {
            texture.type = THREE.UnsignedInt101111Type
            texture.format = THREE.RGBFormat
        }
        return glow
    }

    /**
     * A pass that sizes itself to the canvas every frame: in a split-screen view, to the view. (Left
     * at the canvas, four views would each pay a whole screen's bloom, blur and FXAA.)
     */
    private fit<T extends { setSize(width: number, height: number): unknown }>(node: T): T {
        const setSize = node.setSize.bind(node)
        node.setSize = (width: number, height: number) => (this.viewSize ? setSize(this.viewSize.width, this.viewSize.height) : setSize(width, height))
        return node
    }

    /** Focus on what the camera looks at (its view depth), then draw. */
    /** Have the browser compile what both passes draw, on as many threads as it likes, before it's needed. */
    async compile(): Promise<void> {
        for (const each of this.passes) await each.compileAsync(this.renderer)
    }

    render(target: THREE.Vector3): void {
        this.camera.getWorldDirection(this.forward)
        this.focus.value = Math.max(4, this.toTarget.copy(target).sub(this.camera.position).dot(this.forward))
        const size = this.viewSize
        for (const { rtt, scale } of this.rtts) {
            // A size of its own stops it following the canvas (null: follow it again)
            rtt.width = size?.width ?? null
            rtt.height = size?.height ?? null
            if (!size) continue
            const width = Math.max(1, Math.floor(size.width * scale))
            const height = Math.max(1, Math.floor(size.height * scale))
            if (rtt.renderTarget.width !== width || rtt.renderTarget.height !== height) rtt.renderTarget.setSize(width, height)
        }
        this.pipeline.render()
    }
}
