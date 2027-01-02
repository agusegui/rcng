import * as THREE from 'three/webgpu'
import { lookPart, optIn } from '../core/flags'
import type { EnvironmentDef } from '../world/map/types'
import { air } from './air'
import { DayCycle, TIME, type CycleHost } from './DayCycle'
import { Look } from './Look'
import { pixelRatio, quality, type QualityTier } from './quality'

const { uniform } = THREE.TSL

/**
 * The sun shadow's soft edge: PCF's five samples spread this many texels of a 2K map wide (a
 * hazy desert day, not a hard noon). Scaled with the map, so a tier changes the shadow's detail,
 * not its softness. ?classic or ?softshadow=0: the old hard edge, one texel at any size.
 */
const SOFT_SHADOW = lookPart('softshadow') ? 3 : 0
const shadowRadius = (size: number) => (SOFT_SHADOW ? (SOFT_SHADOW * size) / 2048 : 1)

/** Which way a view looks along the ground, and how far behind its focus the ground on screen starts (m). */
export interface ViewReach {
    heading: THREE.Vector3
    /** Infinity: the ground on screen is all round the focus (the isometric view, the paddock). */
    behind: number
}

/**
 * A split-screen view: a camera drawn into a rectangle of the canvas (CSS pixels from the top
 * left), with the shadows and the look's focus on its own car.
 */
export interface StageView {
    camera: THREE.PerspectiveCamera
    rect: { x: number; y: number; w: number; h: number }
    /** Where the view's shadows and depth of field centre: what its camera follows. */
    focus: THREE.Vector3
    /** Its reach along the ground: the shadows lean ahead to cover it. */
    reach?: ViewReach
    /** Tilt-shift, under the look (the isometric view). */
    tilt: boolean
}

/** Renderer, scene, lights. WebGPU first; three falls back to WebGL2 automatically. */
export class Stage implements CycleHost {
    readonly scene = new THREE.Scene()
    readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400)
    readonly sun = new THREE.DirectionalLight('#fff4e2', 2.6)
    readonly hemisphere = new THREE.HemisphereLight('#eef3ff', '#8a7a68', 1.4)
    readonly backend: 'WebGPU' | 'WebGL2'
    private fogBase = { near: 45, far: 140 }
    /** The fog as uniforms, for a fog node of our own (Dust lays its haze in front of it). */
    readonly fogColor = uniform(new THREE.Color('#d6dbe0'))
    readonly fogNear = uniform(45)
    readonly fogFar = uniform(140)
    private viewExtra = 0
    /** Direction from the car to the sun (shadow frustum follows the car). */
    private readonly sunOffset = new THREE.Vector3(12, 24, 8)
    /** How far off the sun's shadow camera stands (EnvironmentDef.sun.distance). */
    private sunDistance = 40
    /** What the view follows: the look's focus (the sun's shadow box may lean ahead of it). */
    private readonly focus = new THREE.Vector3()
    private sky: THREE.Mesh | null = null
    /** Each dome vertex's height (0 horizon → 1 zenith), to repaint its gradient. */
    private skyHeights: Float32Array | null = null
    /** Day and night (DayCycle): drives the lights, fog and sky; null keeps the map's own. */
    cycle: DayCycle | null = null
    /** The look pipeline (Look): post effects; null (?look=0, ?classic) draws the scene straight. */
    look: Look | null = null
    /** What each frame may cost (render/quality.ts): pixels, post, shadow map. */
    private tier: QualityTier = quality.tier
    /** Whether the view wants focus blur (the isometric view and the paddock do; chase doesn't). */
    private tiltView = true
    /** Screen-space shift of the view centre, as a fraction of the viewport (+x = right, +y = up). */
    private readonly framing = { x: 0, y: 0, targetX: 0, targetY: 0 }
    /** Split screen's views (null: the one full-screen view of `camera`). */
    private views: StageView[] | null = null
    /** The look for each split-screen camera but `camera`'s own (which is `look`). */
    private readonly viewLooks = new Map<THREE.PerspectiveCamera, Look>()
    /** Before each split-screen view draws: what faces the camera turns to this one (Dust). */
    onView: ((camera: THREE.PerspectiveCamera) => void) | null = null

    private constructor(readonly renderer: THREE.WebGPURenderer, container: HTMLElement) {
        this.backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2'
        container.appendChild(renderer.domElement)

        const sky = new THREE.Color('#d6dbe0')
        this.scene.background = sky
        this.scene.fog = new THREE.Fog(sky, 45, 140)
        this.fogBase = { near: 45, far: 140 }

        this.scene.add(this.hemisphere)

        this.sun.position.set(12, 24, 8)
        this.sun.castShadow = true
        this.sun.shadow.mapSize.set(this.tier.shadowMap, this.tier.shadowMap)
        this.sun.shadow.radius = shadowRadius(this.tier.shadowMap)
        this.sun.shadow.bias = -0.0004
        this.sun.shadow.normalBias = 0.02
        const shadowCamera = this.sun.shadow.camera
        shadowCamera.left = shadowCamera.bottom = -18
        shadowCamera.right = shadowCamera.top = 18
        shadowCamera.near = 1
        shadowCamera.far = 70
        this.scene.add(this.sun, this.sun.target)

        this.resize()
        window.addEventListener('resize', () => this.resize())
    }

    static async create(container: HTMLElement): Promise<Stage> {
        // ?gpu: GPU timestamps (renderer.resolveTimestampsAsync), for the look bench; ?webgl: the
        // WebGL 2 backend a browser without WebGPU gets, to check it. Under the look the scene pass
        // has no MSAA (FXAA does the edges), so the canvas needs none either
        const look = lookPart('look')
        const renderer = new THREE.WebGPURenderer({ antialias: !look, powerPreference: 'high-performance', trackTimestamp: optIn('gpu'), forceWebGL: optIn('webgl') })
        renderer.setPixelRatio(pixelRatio(quality.tier, window.innerWidth, window.innerHeight))
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFShadowMap // five rotated samples, `shadow.radius` texels wide (three's WebGPU has no PCFSoft)
        renderer.toneMapping = THREE.NeutralToneMapping
        await renderer.init()
        const stage = new Stage(renderer, container)
        // ?ao: contact shadows whatever the tier (the look bench)
        if (look) stage.look = new Look(renderer, stage.scene, stage.camera, { bloom: stage.tier.bloom, tilt: stage.tier.tilt, ao: stage.tier.ao || optIn('ao') })
        else stage.scene.add(air.scene)
        return stage
    }

    /** Sky dome, fog and lights for an open map. */
    setEnvironment(environment: EnvironmentDef): void {
        const fog = new THREE.Color(environment.fog.color)
        this.scene.background = fog
        this.scene.fog = new THREE.Fog(fog, environment.fog.near, environment.fog.far)
        this.fogBase = { near: environment.fog.near, far: environment.fog.far }
        this.setViewDistance(this.viewExtra)
        document.body.style.background = environment.fog.color

        this.camera.far = 1400
        // Indoors, paper lies on paper: a farther near plane keeps the depth buffer fine enough for it
        if (environment.indoor) this.camera.near = 0.35
        this.camera.updateProjectionMatrix()

        this.sun.color.set(environment.sun.color)
        this.sun.intensity = environment.sun.intensity
        this.sunDistance = environment.sun.distance ?? 40
        this.sunOffset.fromArray(environment.sun.direction).normalize().multiplyScalar(this.sunDistance)
        this.sun.shadow.camera.far = this.sunDistance + 50
        this.sun.shadow.camera.updateProjectionMatrix()
        this.hemisphere.color.set(environment.hemisphere.sky)
        this.hemisphere.groundColor.set(environment.hemisphere.ground)
        this.hemisphere.intensity = environment.hemisphere.intensity

        // Gradient dome (vertex colours, unlit, no fog) — horizon colour equals the fog's
        this.sky?.removeFromParent()
        const geometry = new THREE.SphereGeometry(1200, 32, 16)
        const position = geometry.getAttribute('position')
        this.skyHeights = new Float32Array(position.count)
        for (let i = 0; i < position.count; i++) this.skyHeights[i] = Math.max(0, position.getY(i) / 1200)
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(position.count * 3), 3))
        const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
        this.sky = new THREE.Mesh(geometry, material)
        this.sky.name = 'sky'
        this.sky.renderOrder = -1
        this.sky.frustumCulled = false
        // A far sun, moons: flat discs just inside the dome, drawn over it
        for (const body of environment.bodies ?? []) {
            const disc = new THREE.Mesh(
                new THREE.CircleGeometry(body.size, 24),
                new THREE.MeshBasicMaterial({ color: body.color, fog: false, depthWrite: false }),
            )
            disc.position.fromArray(body.direction).normalize().multiplyScalar(1150)
            disc.lookAt(0, 0, 0)
            disc.renderOrder = -1
            disc.frustumCulled = false
            this.sky.add(disc)
        }
        this.scene.add(this.sky)
        this.paintSky(new THREE.Color(environment.skyHorizon), new THREE.Color(environment.skyTop))

        this.cycle?.dispose()
        this.cycle = TIME && environment.cycle !== false ? new DayCycle(this, environment, TIME) : null
    }

    get skyDome(): THREE.Mesh | null {
        return this.sky
    }

    /** The dome's gradient: the fog's colour at the horizon line, `horizon` just above, `top` overhead. */
    paintSky(horizon: THREE.Color, top: THREE.Color): void {
        const heights = this.skyHeights
        const fog = this.scene.fog
        if (!this.sky || !heights || !(fog instanceof THREE.Fog)) return
        const attribute = this.sky.geometry.getAttribute('color') as THREE.BufferAttribute
        const colors = attribute.array as Float32Array
        const color = new THREE.Color()
        for (let i = 0; i < heights.length; i++) {
            const t = heights[i]
            color.copy(fog.color).lerp(horizon, Math.min(1, t * 6)).lerp(top, Math.pow(Math.max(0, (t - 0.08) / 0.92), 0.6))
            colors[i * 3] = color.r
            colors[i * 3 + 1] = color.g
            colors[i * 3 + 2] = color.b
        }
        attribute.needsUpdate = true
    }

    /** Fog colour (the background's too) and distances, before the view's extra distance. */
    setFog(color: THREE.Color, near: number, far: number): void {
        const fog = this.scene.fog
        if (!(fog instanceof THREE.Fog)) return
        fog.color.copy(color)
        if (this.scene.background instanceof THREE.Color) this.scene.background.copy(color)
        this.fogBase = { near, far }
        this.setViewDistance(this.viewExtra)
    }

    /** Where the sun (or the moon) shines from. */
    setSunDirection(direction: THREE.Vector3): void {
        this.sunOffset.copy(direction).normalize().multiplyScalar(this.sunDistance)
    }

    /**
     * The camera's extra distance from what it looks at (the isometric view sits ~40 m further
     * out than the chase view): fog starts that much further away, and the shadow area grows
     * to cover the wider patch of ground on screen.
     */
    setViewDistance(extra: number): void {
        this.viewExtra = extra
        const fog = this.scene.fog
        if (fog instanceof THREE.Fog) {
            fog.near = this.fogBase.near + extra
            fog.far = this.fogBase.far + extra
            this.fogColor.value.copy(fog.color)
            this.fogNear.value = fog.near
            this.fogFar.value = fog.far
        }
        const half = extra > 10 ? 30 : 18
        const shadow = this.sun.shadow.camera
        if (shadow.right !== half) {
            shadow.left = shadow.bottom = -half
            shadow.right = shadow.top = half
            shadow.updateProjectionMatrix()
        }
    }

    /**
     * Tilt-shift on or off (the look pipeline): on in the isometric view and the paddock, off in
     * chase, where it blurs the road ahead. Rebuilds the post chain only when it changes.
     */
    setTilt(on: boolean): void {
        this.tiltView = on
        this.applyPost()
    }

    /** Draw at another quality tier: the pixels, the post chain and the shadow map change at once. */
    setQuality(tier: QualityTier): void {
        this.tier = tier
        this.sun.shadow.mapSize.set(tier.shadowMap, tier.shadowMap) // the shadow node resizes its map
        this.sun.shadow.radius = shadowRadius(tier.shadowMap)
        this.resize()
        this.applyPost()
    }

    /** The post chain for the tier and the view (split screen's views fit theirs as they draw). */
    private applyPost(): void {
        if (this.look) this.fitLook(this.look, this.tiltView)
    }

    /** A look to the tier: glow, contact shadows, and focus blur if its view wants it. Rebuilt only on a change. */
    private fitLook(look: Look, tilt: boolean): void {
        const want = { bloom: this.tier.bloom, tilt: this.tier.tilt && tilt, ao: this.tier.ao || optIn('ao') }
        const o = look.options
        if (o.bloom !== want.bloom || o.tilt !== want.tilt || o.ao !== want.ao) look.set(want)
    }

    /**
     * Keep the shadow frustum on the car instead of the whole map. A view that looks out ahead of
     * it (`reach`: chase) gets the frustum leaned forward, from just behind the ground on screen
     * out along the road, so what's coming has its shadow before it's close.
     */
    followShadow(target: THREE.Vector3, camera: THREE.Camera = this.camera, reach?: ViewReach): void {
        this.focus.copy(target)
        const centre = this.sun.target.position.copy(target)
        if (reach && Number.isFinite(reach.behind)) {
            const half = this.sun.shadow.camera.right
            centre.addScaledVector(reach.heading, Math.min(half - 4, Math.max(0, half - 2 - reach.behind)))
        }
        this.sun.position.copy(centre).add(this.sunOffset)
        this.sky?.position.copy(camera.position)
    }

    /**
     * Split screen: each view draws into its own rectangle, its shadows on its own car. One view
     * or none is the ordinary full-screen view of `camera`.
     */
    setViews(views: StageView[] | null): void {
        this.views = views && views.length > 1 ? views : null
        // The seam between views: the canvas's own graphite, not the page behind it
        this.renderer.domElement.style.background = this.views ? '#121212' : ''
        if (this.views) return
        if (this.look) this.look.viewSize = null
        this.resize()
        this.applyPost() // the first view's blur was its own
    }

    resize(): void {
        const width = window.innerWidth
        const height = window.innerHeight
        this.renderer.setPixelRatio(pixelRatio(this.tier, width, height))
        this.renderer.setSize(width, height)
        if (this.views) return // each view's camera takes its rectangle's shape as it draws
        this.camera.aspect = width / height
        this.applyFraming()
    }

    /**
     * Move what the camera looks at off the screen centre (the garage puts the car beside
     * its panels). Eased by `updateFraming`.
     */
    setFraming(x: number, y: number): void {
        this.framing.targetX = x
        this.framing.targetY = y
    }

    updateFraming(dt: number): void {
        const f = this.framing
        if (f.x === f.targetX && f.y === f.targetY) return
        const k = 1 - Math.exp(-6 * dt)
        f.x += (f.targetX - f.x) * k
        f.y += (f.targetY - f.y) * k
        if (Math.abs(f.targetX - f.x) < 1e-4 && Math.abs(f.targetY - f.y) < 1e-4) {
            f.x = f.targetX
            f.y = f.targetY
        }
        this.applyFraming()
    }

    private applyFraming(): void {
        const width = window.innerWidth
        const height = window.innerHeight
        if (this.framing.x === 0 && this.framing.y === 0) this.camera.clearViewOffset()
        else this.camera.setViewOffset(width, height, -this.framing.x * width, this.framing.y * height, width, height)
        this.camera.updateProjectionMatrix()
    }

    /** Show everything there is, in view or not, hidden or not (flames, a flash); what it returns puts it all back. */
    private reveal(): () => void {
        const undo: (() => void)[] = []
        const lights = new Set<THREE.Object3D>()
        this.scene.traverse((object) => {
            if (object instanceof THREE.Light) for (let at: THREE.Object3D | null = object; at; at = at.parent) lights.add(at)
        })
        const show = (object: THREE.Object3D) => {
            if (object.frustumCulled) {
                object.frustumCulled = false
                undo.push(() => (object.frustumCulled = true))
            }
            // Not what a light hangs from: another set of lights is another set of shaders
            if (!object.visible && !lights.has(object)) {
                object.visible = true
                undo.push(() => (object.visible = false))
            }
        }
        for (const lamp of air.lamps) lamp.follow()
        this.scene.traverse(show)
        if (this.look) air.scene.traverse(show)
        return () => undo.forEach((step) => step())
    }

    /**
     * Before the first picture: every shader, compiled side by side while the page stays awake. A
     * material's is otherwise compiled when it's first drawn, 0.1–0.3 s each on a browser's first visit,
     * one after the other. Nothing may be drawn until it's done.
     */
    async prepare(): Promise<void> {
        this.cycle?.update()
        const restore = this.reveal()
        try {
            await (this.look ? this.look.compile() : this.renderer.compileAsync(this.scene, this.camera))
        } finally {
            restore()
        }
    }

    /** Draw everything once, out of sight, so no shader is left to stop the game in the middle of a lap. */
    private warm(): void {
        const restore = this.reveal()
        this.draw()
        restore()
        // On to a new frame as three counts them: the look's passes draw once in each, and would keep this picture
        ;(this.renderer as unknown as { _nodes: { nodeFrame: THREE.NodeFrame } })._nodes.nodeFrame.update()
    }

    /** How many cars there were when everything was last drawn. */
    private cars = -1

    /**
     * `calm`: nobody is driving, so a pause costs nothing. Another car brings its own shaders, and its
     * headlight makes new ones of everybody else's: all of it is compiled then, and what's out of view
     * doesn't wait for a corner. The real picture goes over that one before either is shown.
     */
    render(calm = false): void {
        for (const lamp of air.lamps) lamp.follow()
        if (calm && air.lamps.size !== this.cars) {
            this.cars = air.lamps.size
            this.warm()
        }
        this.draw()
    }

    private draw(): void {
        this.cycle?.update()
        if (this.views) return this.renderViews(this.views)
        if (this.look) return this.look.render(this.focus)
        this.renderer.render(this.scene, this.camera)
    }

    /**
     * Every split-screen view in turn: its rectangle, its shadows, its look. A clear on WebGPU is the
     * whole canvas whatever the scissor, so only the first view clears; the rest draw over it (each
     * view's own passes still clear their targets).
     */
    private renderViews(views: StageView[]): void {
        const renderer = this.renderer
        const ratio = renderer.getPixelRatio()
        const clears = { all: renderer.autoClear, color: renderer.autoClearColor, depth: renderer.autoClearDepth, stencil: renderer.autoClearStencil }
        renderer.setScissorTest(true)
        for (const [index, view] of views.entries()) {
            const clear = index === 0
            renderer.autoClear = clear && clears.all
            renderer.autoClearColor = clear && clears.color
            renderer.autoClearDepth = clear && clears.depth
            renderer.autoClearStencil = clear && clears.stencil
            const { x, y, w, h } = view.rect
            const camera = view.camera
            if (Math.abs(camera.aspect - w / h) > 1e-6 || camera.view?.enabled) {
                camera.aspect = w / h
                camera.clearViewOffset()
                camera.updateProjectionMatrix()
            }
            renderer.setViewport(x, y, w, h)
            renderer.setScissor(x, y, w, h)
            this.followShadow(view.focus, camera, view.reach)
            camera.updateMatrixWorld()
            this.onView?.(camera)
            const look = this.lookFor(camera)
            if (!look) {
                renderer.render(this.scene, camera)
                continue
            }
            this.fitLook(look, view.tilt)
            look.viewSize = { width: Math.max(1, Math.floor(w * ratio)), height: Math.max(1, Math.floor(h * ratio)) }
            look.render(view.focus)
        }
        Object.assign(renderer, { autoClear: clears.all, autoClearColor: clears.color, autoClearDepth: clears.depth, autoClearStencil: clears.stencil })
        renderer.setScissorTest(false)
        renderer.setViewport(0, 0, window.innerWidth, window.innerHeight)
        renderer.setScissor(0, 0, window.innerWidth, window.innerHeight)
    }

    /** A view's look: `camera`'s is `look`, another camera gets its own, sharing the grade. */
    private lookFor(camera: THREE.PerspectiveCamera): Look | null {
        if (!this.look || camera === this.camera) return this.look
        let look = this.viewLooks.get(camera)
        if (!look) this.viewLooks.set(camera, (look = new Look(this.renderer, this.scene, camera, {}, this.look)))
        return look
    }
}
