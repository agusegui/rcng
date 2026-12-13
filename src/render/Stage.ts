import * as THREE from 'three/webgpu'
import type { EnvironmentDef } from '../world/map/types'

/** Renderer, scene, lights. WebGPU first; three falls back to WebGL2 automatically. */
export class Stage {
    readonly scene = new THREE.Scene()
    readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400)
    readonly sun = new THREE.DirectionalLight('#fff4e2', 2.6)
    readonly hemisphere = new THREE.HemisphereLight('#eef3ff', '#8a7a68', 1.4)
    readonly backend: 'WebGPU' | 'WebGL2'
    private fogBase = { near: 45, far: 140 }
    private viewExtra = 0
    /** Direction from the car to the sun (shadow frustum follows the car). */
    private readonly sunOffset = new THREE.Vector3(12, 24, 8)
    private sky: THREE.Mesh | null = null
    /** Screen-space shift of the view centre, as a fraction of the viewport (+x = right, +y = up). */
    private readonly framing = { x: 0, y: 0, targetX: 0, targetY: 0 }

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
        this.sun.shadow.mapSize.set(2048, 2048)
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
        const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFSoftShadowMap
        renderer.toneMapping = THREE.NeutralToneMapping
        await renderer.init()
        return new Stage(renderer, container)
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
        this.camera.updateProjectionMatrix()

        this.sun.color.set(environment.sun.color)
        this.sun.intensity = environment.sun.intensity
        this.sunOffset.fromArray(environment.sun.direction).normalize().multiplyScalar(40)
        this.sun.shadow.camera.far = 90
        this.sun.shadow.camera.updateProjectionMatrix()
        this.hemisphere.color.set(environment.hemisphere.sky)
        this.hemisphere.groundColor.set(environment.hemisphere.ground)
        this.hemisphere.intensity = environment.hemisphere.intensity

        // Gradient dome (vertex colours, unlit, no fog) — horizon colour equals the fog's
        this.sky?.removeFromParent()
        const geometry = new THREE.SphereGeometry(1200, 32, 16)
        const top = new THREE.Color(environment.skyTop)
        const horizon = new THREE.Color(environment.skyHorizon)
        const position = geometry.getAttribute('position')
        const colors = new Float32Array(position.count * 3)
        const color = new THREE.Color()
        for (let i = 0; i < position.count; i++) {
            const t = Math.max(0, position.getY(i) / 1200)
            color.copy(fog).lerp(horizon, Math.min(1, t * 6)).lerp(top, Math.pow(Math.max(0, (t - 0.08) / 0.92), 0.6))
            colors.set([color.r, color.g, color.b], i * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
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
        }
        const half = extra > 10 ? 30 : 18
        const shadow = this.sun.shadow.camera
        if (shadow.right !== half) {
            shadow.left = shadow.bottom = -half
            shadow.right = shadow.top = half
            shadow.updateProjectionMatrix()
        }
    }

    /** Keep the shadow frustum centered on the car instead of the whole map. */
    followShadow(target: THREE.Vector3): void {
        this.sun.target.position.copy(target)
        this.sun.position.copy(target).add(this.sunOffset)
        this.sky?.position.copy(this.camera.position)
    }

    resize(): void {
        const width = window.innerWidth
        const height = window.innerHeight
        this.renderer.setSize(width, height)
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

    render(): void {
        this.renderer.render(this.scene, this.camera)
    }
}
