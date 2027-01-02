// Tyre marks (with the trails): every car's wheels write into one texture laid out in
// the track's own coordinates (s metres along the lap, l metres right of the centre line), so a mark
// stays where it was made for the whole race and the road's shader reads it back through the same
// (s, l) the road mesh already carries. Folio-2025 keeps its trails in a texture too, around the car;
// a lap is long and thin, so here the texture follows the road instead.
//
//   r  packed   a rolling wheel presses loose ground (dirt, sand, snow, mud) darker and flatter
//   g  scrub    a sliding or spinning wheel: rubber on tarmac, a furrow in loose ground
//   b  mud      a wheel that came out of the mud prints it for the next few dozen metres
//
// Layout: the lap is cut into blocks of BLOCK texels along s, stacked down the texture, each LANES
// texels across (l from −REACH to +REACH): a texel is 0.12 m along and 0.08 m across, so a tyre is
// about four texels wide. Red Mesa (696 m) takes 2048 × 768 texels, 6 MB.
//
// Writing: each frame, one quad per wheel on the ground, from where it was to where it is, drawn
// additively into the render target with an orthographic camera. Nothing fades: the racing line
// darkens lap after lap. `clear()` wipes it (a new race).

import * as THREE from 'three/webgpu'
import type { SurfaceId } from '../../data/surfaces'
import type { Track } from './Track'

const { texture, vec2, float, floor, attribute, uniform, smoothstep, abs, vec4, mix } = THREE.TSL

const BLOCK = 2048
const LANES = 256
const ALONG = 0.12
const ACROSS = 0.08
/** Half the width the texture covers across the road (m): the widest road plus its apron. */
export const REACH = (LANES * ACROSS) / 2
const SPAN = BLOCK * ALONG
const MAX_STAMPS = 160

/** What a wheel leaves per pass on each surface: packed (r) and how a slide shows (g). */
const INK: Record<SurfaceId, { packed: number; scrub: number }> = {
    asphalt: { packed: 0, scrub: 0.5 },
    dirt: { packed: 0.16, scrub: 0.35 },
    sand: { packed: 0.24, scrub: 0.45 },
    mud: { packed: 0.2, scrub: 0.3 },
    snow: { packed: 0.3, scrub: 0.4 },
    ice: { packed: 0, scrub: 0.15 },
}

/** The wheel fields the marks read (VehiclePhysics' WheelState has them all). */
export interface MarkWheel {
    inContact: boolean
    contactPoint: THREE.Vector3
    surface: SurfaceId
    slip: number
    load: number
}

interface Trace {
    hint: number
    s: number
    l: number
    live: boolean
    /** How much mud the tyre still carries (1 just out of the mud). */
    mud: number
}

export class TrackMarks {
    /** The read-side row switch (flipV), here so a bench can reach the instance the materials use. */
    readonly flip = flipV
    readonly target: THREE.RenderTarget
    private readonly scene = new THREE.Scene()
    private readonly camera: THREE.OrthographicCamera
    private readonly positions: Float32Array
    private readonly colors: Float32Array
    private readonly across: Float32Array
    private readonly geometry = new THREE.BufferGeometry()
    private count = 0
    private cleared = false
    private readonly traces = new WeakMap<MarkWheel, Trace>()
    private readonly height: number

    constructor(private readonly track: Track) {
        const blocks = Math.ceil((track.length + 1) / SPAN)
        this.height = blocks * LANES
        this.target = new THREE.RenderTarget(BLOCK, this.height, {
            type: THREE.UnsignedByteType,
            format: THREE.RGBAFormat,
            depthBuffer: false,
            generateMipmaps: false,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
        })
        this.target.texture.name = 'trackMarks'
        this.camera = new THREE.OrthographicCamera(0, BLOCK, this.height, 0, -1, 1)

        this.positions = new Float32Array(MAX_STAMPS * 6 * 3)
        this.colors = new Float32Array(MAX_STAMPS * 6 * 3)
        this.across = new Float32Array(MAX_STAMPS * 6)
        const position = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage)
        const color = new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage)
        const across = new THREE.BufferAttribute(this.across, 1).setUsage(THREE.DynamicDrawUsage)
        this.geometry.setAttribute('position', position)
        this.geometry.setAttribute('color', color)
        this.geometry.setAttribute('across', across)
        this.geometry.setDrawRange(0, 0)
        // A soft tyre edge: full in the middle of the stroke, none at its sides
        // (vertexColors stays off: the colour node reads the attribute itself, and with it on it would multiply in twice)
        const material = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, transparent: true })
        const edge = smoothstep(1, 0.45, abs(attribute<'float'>('across', 'float')))
        material.colorNode = vec4(attribute<'vec3'>('color', 'vec3').mul(edge), 1)
        material.blending = THREE.CustomBlending
        material.blendEquation = THREE.AddEquation
        material.blendSrc = THREE.OneFactor
        material.blendDst = THREE.OneFactor
        material.blendSrcAlpha = THREE.ZeroFactor
        material.blendDstAlpha = THREE.OneFactor
        const mesh = new THREE.Mesh(this.geometry, material)
        mesh.frustumCulled = false
        this.scene.add(mesh)
    }

    /** Texel (x along the block, y down the stack) of (s, l). */
    private texel(s: number, l: number): [number, number] {
        const block = Math.floor(s / SPAN)
        return [(s - block * SPAN) / ALONG, block * LANES + (l + REACH) / ACROSS]
    }

    /**
     * A car's wheels this frame. `slide` is how far its rear has let go (VehiclePhysics.slide), so a
     * drift scrubs the rear tyres; a spinning wheel scrubs on its own.
     */
    record(wheels: readonly MarkWheel[], slide: number, width = 0.34): void {
        wheels.forEach((wheel, index) => {
            let trace = this.traces.get(wheel)
            if (!trace) this.traces.set(wheel, (trace = { hint: -1, s: 0, l: 0, live: false, mud: 0 }))
            if (!wheel.inContact) {
                trace.live = false
                return
            }
            const p = wheel.contactPoint
            const hit = trace.hint >= 0 ? this.track.nearestLocal(p.x, p.z, trace.hint, 6) : this.track.nearest(p.x, p.z, 16)
            if (!hit || hit.distanceSq > 400) {
                trace.live = false
                return
            }
            trace.hint = hit.index
            let s = this.track.samples[hit.index].distance + hit.along
            if (s < 0) s += this.track.length
            if (s >= this.track.length) s -= this.track.length
            const l = hit.lateral
            const step = s - trace.s
            const fresh = trace.live && Math.abs(step) < 3 && Math.abs(l - trace.l) < 3 && Math.abs(l) < REACH - 0.3
            if (fresh) {
                const ink = INK[wheel.surface] ?? INK.dirt
                const load = Math.min(1.4, Math.max(0.4, wheel.load))
                const scrub = Math.min(1, Math.max(wheel.slip, index >= 2 ? slide : 0))
                const packed = ink.packed * load
                const rubber = ink.scrub * smoothstep01((scrub - 0.25) / 0.5)
                const mud = wheel.surface === 'mud' ? 0 : trace.mud * 0.55
                if (packed + rubber + mud > 0.004) this.stroke(trace.s, trace.l, s, l, width, packed, rubber, mud)
                // Out of the mud, a tyre sheds it over ~30 m
                trace.mud = wheel.surface === 'mud' ? 1 : trace.mud * Math.exp(-Math.abs(step) / 30)
            }
            trace.s = s
            trace.l = l
            trace.live = true
        })
    }

    /** One stroke from (s0, l0) to (s1, l1), split where it crosses a block's end. */
    private stroke(s0: number, l0: number, s1: number, l1: number, width: number, r: number, g: number, b: number): void {
        const b0 = Math.floor(s0 / SPAN)
        const b1 = Math.floor(s1 / SPAN)
        if (b0 !== b1) {
            // Cut it at the block edge; each half stays in its own block
            const edge = Math.max(b0, b1) * SPAN
            const t = (edge - s0) / (s1 - s0)
            const l = l0 + (l1 - l0) * t
            this.quad(s0, l0, edge - Math.sign(s1 - s0) * 1e-3, l, width, r, g, b)
            this.quad(edge + Math.sign(s1 - s0) * 1e-3, l, s1, l1, width, r, g, b)
            return
        }
        this.quad(s0, l0, s1, l1, width, r, g, b)
    }

    private quad(s0: number, l0: number, s1: number, l1: number, width: number, r: number, g: number, b: number): void {
        if (this.count >= MAX_STAMPS) return
        const [x0, y0] = this.texel(s0, l0)
        const [x1, y1] = this.texel(s1, l1)
        // Across the stroke, in texels (the two axes have different texel sizes)
        let dx = x1 - x0
        let dy = y1 - y0
        const len = Math.hypot(dx * ALONG, dy * ACROSS) || 1
        dx = (dx * ALONG) / len
        dy = (dy * ACROSS) / len
        // Unit normal in metres → texels
        const nx = (-dy * (width / 2)) / ALONG
        const ny = (dx * (width / 2)) / ACROSS
        // A little past each end so consecutive strokes overlap rather than leave a seam
        const ex = (dx * 0.03) / ALONG
        const ey = (dy * 0.03) / ACROSS
        const corners: [number, number, number][] = [
            [x0 - ex + nx, y0 - ey + ny, 1],
            [x0 - ex - nx, y0 - ey - ny, -1],
            [x1 + ex - nx, y1 + ey - ny, -1],
            [x0 - ex + nx, y0 - ey + ny, 1],
            [x1 + ex - nx, y1 + ey - ny, -1],
            [x1 + ex + nx, y1 + ey + ny, 1],
        ]
        const o = this.count * 6
        corners.forEach(([x, y, a], k) => {
            this.positions.set([x, y, 0], (o + k) * 3)
            this.colors.set([r, g, b], (o + k) * 3)
            this.across[o + k] = a
        })
        this.count++
    }

    /** Draw this frame's strokes into the marks (call once a frame, before the scene renders). */
    flush(renderer: THREE.WebGPURenderer): void {
        if (!this.cleared) {
            // The camera puts texel row y at the framebuffer's height − y; WebGPU's textures read rows
            // from the top (checked with a test stamp), WebGL's from the bottom
            flipV.value = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 0 : 1
            this.clear(renderer)
        }
        if (!this.count) return
        this.geometry.setDrawRange(0, this.count * 6)
        for (const name of ['position', 'color', 'across']) (this.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true
        const previous = renderer.getRenderTarget()
        const autoClear = renderer.autoClear
        renderer.autoClear = false
        renderer.setRenderTarget(this.target)
        renderer.render(this.scene, this.camera)
        renderer.setRenderTarget(previous)
        renderer.autoClear = autoClear
        this.count = 0
    }

    /** Wipe every mark (a new race). */
    clear(renderer: THREE.WebGPURenderer): void {
        const previous = renderer.getRenderTarget()
        const color = renderer.getClearColor(new THREE.Color())
        const alpha = renderer.getClearAlpha()
        renderer.setRenderTarget(this.target)
        renderer.setClearColor(0x000000, 0)
        renderer.clear(true, false, false)
        renderer.setRenderTarget(previous)
        renderer.setClearColor(color, alpha)
        this.cleared = true
        // One stamp of no size waiting, so their shader is there before a wheel needs it
        this.positions.fill(0, 0, 18)
        this.count = 1
    }

    /** The marks at a road point, as a TSL node (r packed, g scrub, b mud), from the mesh's (s, l). */
    sample(track: ReturnType<typeof attribute<'vec2'>>) {
        const s = track.x
        const l = track.y
        const block = floor(s.div(SPAN))
        const u = s.sub(block.mul(SPAN)).div(SPAN)
        const v = block.mul(LANES).add(l.add(REACH).div(ACROSS)).div(float(this.height))
        return texture(this.target.texture, vec2(u, mix(float(1).sub(v), v, flipV)))
    }
}

/**
 * How the reading side finds a texel's row: 1 reads row y at v = y / height (WebGL), 0 at 1 − v
 * (WebGPU, whose textures start at the top). Set from the backend at the first flush; a uniform, so
 * a bench can flip it live over a known stamp.
 */
export const flipV = uniform(0)

function smoothstep01(x: number): number {
    const t = Math.min(1, Math.max(0, x))
    return t * t * (3 - 2 * t)
}
