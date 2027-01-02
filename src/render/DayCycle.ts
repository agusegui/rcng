// Day and night (on by default; ?time=0 or ?classic keep the map's own light, and so does a map
// whose environment says `cycle: false`). The idea is folio-2025's DayCycles (Bruno Simon,
// MIT; code ideas only, see THIRD_PARTY_NOTICES): a few keyframed palettes for the light, the
// sky's fill light, the fog and the sky dome, blended with smoothstep as the day turns. The light
// never goes out: at night the sun becomes a high, blue moon, the fog closes in, stars come out,
// and what glows (marker caps, headlights) does the rest under the look's bloom.
//
//   (no ?time)                        the last H pick, else the system: light mode is day, dark
//                                     mode is night, and a switch turns the day through dusk or dawn
//   ?time=clock                       the local hour: dawn about 06:15, day from 07:15, dusk about
//                                     19:15, night from 20:15
//   ?time=day | dusk | night | dawn   held at that moment
//   ?time=0.42                        held at that point of the day (0 → 1)
//   ?time=cycle                       a 240 s day, starting late in the afternoon
//   ?time=cycle:60                    a 60 s day
//   ?time=system                      the system, whatever H picked last
//   H                                 steps system → clock → day → dusk → night → dawn (remembered)
//   rcng.stage.cycle.at(0.6) / .run(90) / .stop() from the console

import * as THREE from 'three/webgpu'
import { CLASSIC } from '../core/flags'
import type { EnvironmentDef } from '../world/map/types'
import type { Look } from './Look'

const { uniform } = THREE.TSL

const MODE_KEY = 'rcng.time'
const PARAM = new URLSearchParams(location.search).get('time')
function storedMode(): string | null {
    try {
        return localStorage.getItem(MODE_KEY)
    } catch {
        return null
    }
}
/**
 * The time mode: ?time=…, else the last H pick, else 'system' (light mode is day, dark mode is
 * night). null under ?time=0 or ?classic: no cycle, the map's own fixed light.
 */
export const TIME: string | null = PARAM === '0' || (PARAM === null && CLASSIC) ? null : PARAM || storedMode() || 'system'

/** What H steps through. */
const MODES = ['system', 'clock', 'day', 'dusk', 'night', 'dawn'] as const
/** Named moments, as points of the day. */
const NAMED: Record<string, number> = { day: 0.12, noon: 0.12, dusk: 0.4, sunset: 0.4, night: 0.62, dawn: 0.88, sunrise: 0.88 }
/** The local hour → the point of the day, unwrapped so it only grows (05:00 → 29:00). */
const CLOCK: [hour: number, phase: number][] = [
    [5, 0.78],
    [6.25, 0.88],
    [7.25, 0.95],
    [8, 1],
    [17.5, 1.3],
    [19.25, 1.4],
    [20.25, 1.48],
    [29, 1.78],
]

/** Where the local time falls in the day's palettes. */
export function clockPhase(date = new Date()): number {
    let h = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600
    if (h < CLOCK[0][0]) h += 24
    let i = 0
    while (i < CLOCK.length - 2 && CLOCK[i + 1][0] <= h) i++
    const [h0, p0] = CLOCK[i]
    const [h1, p1] = CLOCK[i + 1]
    return (p0 + ((h - h0) / (h1 - h0)) * (p1 - p0)) % 1
}

const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null

/** How dark it is (0 day → 1 night) and how bright the night lamps are, for anything that reacts. */
/** `outside`: what comes in at a window (1 by day), for a lap in a room. */
export const daylight = { night: 0, lamps: 0, outside: new THREE.Color(1, 1, 1) }
/** The sky's colour where water reflects it (waterLook), kept in step with the cycle. */
export const skyTint = uniform(new THREE.Color('#dfe8ec'))

/**
 * One moment's light. As in folio, the fog and the sky's horizon are one colour: whatever the
 * fog swallows (the backdrop mesas) melts into the sky instead of standing out as a pale block.
 */
interface Palette {
    sun: THREE.Color
    sunIntensity: number
    /** Direction to the light: elevation and azimuth (radians, azimuth from +X toward +Z). */
    elevation: number
    azimuth: number
    hemiSky: THREE.Color
    hemiGround: THREE.Color
    hemiIntensity: number
    fog: THREE.Color
    /** Fog distances as fractions of the map's own. */
    fogNear: number
    fogFar: number
    skyTop: THREE.Color
    skyHorizon: THREE.Color
    exposure: number
    stars: number
    lamps: number
    moon: number
    /** The low sun's disc on the horizon (dusk, dawn). */
    glow: number
    /** The look's grade (?look): saturation and colour balance. Moonlight drains colour and cools it. */
    saturation: number
    tint: THREE.Color
    /** What the room reflects (EnvironmentDef.indoor), as a share of its day's. */
    reflection: number
    /** The light at the room's window. */
    outside: THREE.Color
}

/** What the stage lets the cycle drive. */
export interface CycleHost {
    readonly renderer: THREE.WebGPURenderer
    readonly scene: THREE.Scene
    readonly sun: THREE.DirectionalLight
    readonly hemisphere: THREE.HemisphereLight
    setSunDirection(direction: THREE.Vector3): void
    setFog(color: THREE.Color, near: number, far: number): void
    paintSky(horizon: THREE.Color, top: THREE.Color): void
    readonly skyDome: THREE.Mesh | null
    readonly look: Look | null
}

const c = (hex: string) => new THREE.Color(hex)

/** What the night lights: a glowing material, or a light of its own. */
type Lamp = { material: THREE.MeshStandardMaterial; glow: number } | { light: THREE.Light; glow: number }

export class DayCycle {
    /** Point of the day, 0 → 1 (0.1 noon-ish, 0.4 dusk, 0.6 night, 0.88 dawn). */
    phase = 0.1
    /** Seconds per day; 0 holds the phase. */
    secondsPerDay = 0
    private readonly keys: { at: number; palette: Palette }[]
    private readonly fogBase: { near: number; far: number }
    private readonly mix: Palette
    private last = performance.now()
    private lamps: Lamp[] | null = null
    private readonly indoor: EnvironmentDef['indoor']
    private frames = 0
    private readonly stars: THREE.Mesh
    private readonly moon: THREE.Mesh
    private readonly sunDisc: THREE.Mesh
    private readonly direction = new THREE.Vector3()
    /** What sets the time: system, clock, a named moment, a number or a cycle. */
    mode = 'system'
    /** A turn of the day under way: forward to `to` at `speed` (day per second). */
    private travel: { to: number; speed: number } | null = null
    private readonly onScheme = () => {
        if (this.mode === 'system') this.goTo(this.systemPhase(), 7)
    }

    constructor(
        private readonly host: CycleHost,
        environment: EnvironmentDef,
        param: string,
    ) {
        this.indoor = environment.indoor
        this.fogBase = { near: environment.fog.near, far: environment.fog.far }
        const d = new THREE.Vector3().fromArray(environment.sun.direction).normalize()
        const dayAzimuth = Math.atan2(d.z, d.x)
        const day: Palette = {
            sun: c(environment.sun.color),
            sunIntensity: environment.sun.intensity,
            elevation: Math.asin(d.y),
            azimuth: dayAzimuth,
            hemiSky: c(environment.hemisphere.sky),
            hemiGround: c(environment.hemisphere.ground),
            hemiIntensity: environment.hemisphere.intensity,
            fog: c(environment.fog.color),
            fogNear: 1,
            fogFar: 1,
            skyTop: c(environment.skyTop),
            skyHorizon: c(environment.skyHorizon),
            exposure: 1,
            stars: 0,
            lamps: 0,
            moon: 0,
            glow: 0,
            saturation: 1.12,
            tint: new THREE.Color(1.035, 1.0, 0.955),
            reflection: 1,
            outside: new THREE.Color(1, 1, 1),
        }
        // The low sun sets on the side it shone from, and rises on the other
        const dusk: Palette = {
            ...day,
            sun: c('#ff9850'),
            sunIntensity: 2.1,
            elevation: THREE.MathUtils.degToRad(15),
            azimuth: dayAzimuth + 0.35,
            hemiSky: c('#9a86b8'),
            hemiGround: c('#8f5636'),
            hemiIntensity: 0.95,
            fog: c('#f29a64'),
            fogNear: 0.8,
            fogFar: 0.85,
            skyTop: c('#3d4d8a'),
            skyHorizon: c('#f29a64'),
            lamps: 0.35,
            glow: 1,
            saturation: 1.18,
            tint: new THREE.Color(1.07, 0.99, 0.9),
            reflection: 0.6,
            outside: new THREE.Color(0.95, 0.44, 0.2),
        }
        // Night stays readable: a strong blue moonlight and a blue fill, the fog pulled in close
        const night: Palette = {
            ...day,
            sun: c('#a3b8ff'),
            sunIntensity: 1.9,
            elevation: THREE.MathUtils.degToRad(52),
            azimuth: dayAzimuth + 2.1,
            hemiSky: c('#5068ad'),
            hemiGround: c('#30261f'),
            hemiIntensity: 1,
            fog: c('#253462'),
            fogNear: 0.35,
            fogFar: 0.6,
            skyTop: c('#070d24'),
            skyHorizon: c('#253462'),
            exposure: 1.3,
            stars: 1,
            lamps: 1,
            moon: 1,
            saturation: 0.55,
            tint: new THREE.Color(0.88, 0.97, 1.16),
            reflection: 0.2,
            outside: new THREE.Color(0.012, 0.019, 0.042),
        }
        const dawn: Palette = {
            ...day,
            sun: c('#ffb49a'),
            sunIntensity: 1.7,
            elevation: THREE.MathUtils.degToRad(14),
            azimuth: dayAzimuth + Math.PI - 0.3,
            hemiSky: c('#a7a4d8'),
            hemiGround: c('#7d5c4c'),
            hemiIntensity: 0.95,
            fog: c('#eeb4a2'),
            fogNear: 0.75,
            fogFar: 0.8,
            skyTop: c('#5a6dad'),
            skyHorizon: c('#eeb4a2'),
            stars: 0.15,
            lamps: 0.3,
            glow: 0.8,
            saturation: 1.05,
            tint: new THREE.Color(1.04, 0.98, 1.0),
            reflection: 0.6,
            outside: new THREE.Color(0.72, 0.46, 0.4),
        }
        // In a room the window gives less at night, and the lamps do the lighting (warm: less drained, less blue)
        if (environment.indoor) {
            Object.assign(night, { sunIntensity: 0.75, hemiSky: c('#d3a473'), hemiGround: c('#4a3323'), hemiIntensity: 0.5, reflection: 0.85, fog: c('#1b2036'), skyHorizon: c('#1b2036'), skyTop: c('#0c0f1d'), fogNear: 0.8, fogFar: 0.9, exposure: 1.25, saturation: 0.95, tint: new THREE.Color(1, 0.99, 1.03) })
            Object.assign(dusk, { sun: c('#ffb583'), hemiSky: c('#b6a3b8'), saturation: 1.03, tint: new THREE.Color(1.03, 0.99, 0.95), outside: new THREE.Color(0.92, 0.56, 0.37), reflection: 0.85, fog: c('#d79a72'), skyHorizon: c('#d79a72'), skyTop: c('#8a6a72'), lamps: 0.5 })
            Object.assign(dawn, { hemiSky: c('#c9a9ae'), reflection: 0.85, fog: c('#dcb8a8'), skyHorizon: c('#dcb8a8'), skyTop: c('#a892a0') })
        }
        this.keys = [
            { at: 0, palette: day },
            { at: 0.3, palette: day },
            { at: 0.4, palette: dusk },
            { at: 0.48, palette: night },
            { at: 0.78, palette: night },
            { at: 0.88, palette: dawn },
            { at: 0.95, palette: day },
            { at: 1, palette: day },
        ]
        this.mix = { ...day, sun: day.sun.clone(), hemiSky: day.hemiSky.clone(), hemiGround: day.hemiGround.clone(), fog: day.fog.clone(), skyTop: day.skyTop.clone(), skyHorizon: day.skyHorizon.clone(), tint: day.tint.clone(), outside: day.outside.clone() }

        this.stars = starField()
        this.moon = disc(26, '#e9eefb')
        this.sunDisc = disc(46, '#ffb36b')
        host.skyDome?.add(this.stars, this.moon, this.sunDisc)

        dark?.addEventListener('change', this.onScheme)
        this.setMode(param, 0)
    }

    /**
     * Take a mode (see the header). `seconds`: how long the day takes to turn there, always
     * forward, so night comes through dusk and day through dawn; 0 jumps.
     */
    setMode(mode: string, seconds = 4): this {
        this.mode = mode
        this.secondsPerDay = 0
        this.travel = null
        if (mode.startsWith('cycle')) {
            this.phase = 0.26
            this.secondsPerDay = Number(mode.split(':')[1]) || 240
            this.apply()
            return this
        }
        const target = mode === 'system' ? this.systemPhase() : mode === 'clock' ? clockPhase() : mode in NAMED ? NAMED[mode] : Number.isFinite(Number(mode)) ? ((Number(mode) % 1) + 1) % 1 : this.systemPhase()
        if (!(mode in NAMED) && mode !== 'clock' && mode !== 'system' && !Number.isFinite(Number(mode))) this.mode = 'system'
        return this.goTo(target, seconds)
    }

    /** H: the next mode, remembered for a bare ?time. Returns what the HUD says. */
    nextMode(): string {
        const at = MODES.indexOf(this.mode as (typeof MODES)[number])
        const mode = MODES[(at + 1) % MODES.length]
        this.setMode(mode)
        try {
            localStorage.setItem(MODE_KEY, mode)
        } catch {
            // private mode: just not remembered
        }
        return this.label()
    }

    /** What the HUD says about the time. */
    label(): string {
        if (this.mode === 'system') return `TIME: SYSTEM · ${dark?.matches ? 'NIGHT' : 'DAY'}`
        if (this.mode === 'clock') {
            const now = new Date()
            return `TIME: CLOCK · ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        }
        return `TIME: ${this.mode.toUpperCase()}`
    }

    /** Turn the day forward to `phase` over `seconds` (0: jump). */
    goTo(phase: number, seconds: number): this {
        const to = ((phase % 1) + 1) % 1
        const ahead = (to - this.phase + 1) % 1
        if (seconds <= 0 || ahead < 1e-4) {
            this.phase = to
            this.travel = null
            this.apply()
        } else this.travel = { to, speed: ahead / seconds }
        return this
    }

    private systemPhase(): number {
        return dark?.matches ? NAMED.night : NAMED.day
    }

    at(phase: number): this {
        this.travel = null
        this.phase = ((phase % 1) + 1) % 1
        this.apply()
        return this
    }

    run(secondsPerDay = 240): this {
        this.secondsPerDay = secondsPerDay
        return this
    }

    stop(): this {
        this.secondsPerDay = 0
        return this
    }

    /** Once a frame, before drawing. */
    update(): void {
        const now = performance.now()
        const dt = Math.min(0.1, (now - this.last) / 1000)
        this.last = now
        if (this.secondsPerDay > 0) this.phase = (this.phase + dt / this.secondsPerDay) % 1
        else if (this.travel) {
            const ahead = (this.travel.to - this.phase + 1) % 1
            const step = this.travel.speed * dt
            if (step >= ahead || ahead > 0.999) {
                this.phase = this.travel.to
                this.travel = null
            } else this.phase = (this.phase + step) % 1
        } else if (this.mode === 'clock') this.phase = clockPhase()
        // The world is built by the first frames drawn: then find what glows
        if (!this.lamps && ++this.frames > 3) this.lamps = this.collectLamps()
        this.apply()
    }

    private apply(): void {
        const p = this.phase
        let i = 0
        while (i < this.keys.length - 2 && this.keys[i + 1].at <= p) i++
        const a = this.keys[i]
        const b = this.keys[i + 1]
        const k = THREE.MathUtils.smoothstep(p, a.at, b.at)
        const m = this.mix
        const A = a.palette
        const B = b.palette
        const lerp = (x: number, y: number) => x + (y - x) * k
        m.sun.copy(A.sun).lerp(B.sun, k)
        m.hemiSky.copy(A.hemiSky).lerp(B.hemiSky, k)
        m.hemiGround.copy(A.hemiGround).lerp(B.hemiGround, k)
        m.fog.copy(A.fog).lerp(B.fog, k)
        m.skyTop.copy(A.skyTop).lerp(B.skyTop, k)
        m.skyHorizon.copy(A.skyHorizon).lerp(B.skyHorizon, k)
        m.tint.copy(A.tint).lerp(B.tint, k)
        m.outside.copy(A.outside).lerp(B.outside, k)
        for (const key of ['sunIntensity', 'elevation', 'hemiIntensity', 'fogNear', 'fogFar', 'exposure', 'stars', 'lamps', 'moon', 'glow', 'saturation', 'reflection'] as const) m[key] = lerp(A[key], B[key])
        // Shortest way round for the light's azimuth
        let turn = B.azimuth - A.azimuth
        turn = Math.atan2(Math.sin(turn), Math.cos(turn))
        m.azimuth = A.azimuth + turn * k

        const host = this.host
        host.sun.color.copy(m.sun)
        host.sun.intensity = m.sunIntensity
        this.direction.set(Math.cos(m.elevation) * Math.cos(m.azimuth), Math.sin(m.elevation), Math.cos(m.elevation) * Math.sin(m.azimuth))
        host.setSunDirection(this.direction)
        host.hemisphere.color.copy(m.hemiSky)
        host.hemisphere.groundColor.copy(m.hemiGround)
        host.hemisphere.intensity = m.hemiIntensity
        host.setFog(m.fog, this.fogBase.near * m.fogNear, this.fogBase.far * m.fogFar)
        host.paintSky(m.skyHorizon, m.skyTop)
        host.renderer.toneMappingExposure = m.exposure
        if (host.look) {
            host.look.saturation.value = m.saturation
            host.look.tint.value.copy(m.tint)
        }
        skyTint.value.copy(m.skyHorizon).lerp(m.skyTop, 0.35)

        daylight.night = m.moon
        daylight.lamps = m.lamps
        daylight.outside.copy(m.outside)
        const sky = this.indoor ? 0 : 1
        setOpacity(this.stars, m.stars * sky)
        setOpacity(this.moon, m.moon * sky)
        setOpacity(this.sunDisc, m.glow * sky)
        if (this.indoor) host.scene.environmentIntensity = this.indoor.reflection * m.reflection
        // The moon rides where the night light comes from; the low sun's disc on its horizon
        this.moon.position.copy(this.direction).multiplyScalar(1100)
        this.moon.lookAt(0, 0, 0)
        this.sunDisc.position.set(Math.cos(m.azimuth), Math.max(0.03, Math.sin(m.elevation) * 0.6), Math.sin(m.azimuth)).normalize().multiplyScalar(1120)
        this.sunDisc.lookAt(0, 0, 0)

        for (const lamp of this.lamps ?? []) {
            if ('material' in lamp) lamp.material.emissiveIntensity = lamp.glow * m.lamps
            else lamp.light.intensity = lamp.glow * m.lamps
        }
    }

    /** What glows at night: any material or light whose userData.nightGlow is set (Scenery's marker caps, a desk lamp). */
    private collectLamps() {
        const found: Lamp[] = []
        this.host.scene.traverse((object) => {
            if (object instanceof THREE.Light && object.userData.nightGlow) found.push({ light: object, glow: object.userData.nightGlow })
            const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
            if (material && !Array.isArray(material) && material.userData?.nightGlow) found.push({ material, glow: material.userData.nightGlow })
        })
        return found
    }

    /** The world was rebuilt (map change): find its lamps again. */
    refresh(): void {
        this.lamps = null
        this.frames = 0
    }

    dispose(): void {
        daylight.night = daylight.lamps = 0
        daylight.outside.setRGB(1, 1, 1)
        dark?.removeEventListener('change', this.onScheme)
        for (const mesh of [this.stars, this.moon, this.sunDisc]) {
            mesh.removeFromParent()
            mesh.geometry.dispose()
            ;(mesh.material as THREE.Material).dispose()
        }
    }
}

function setOpacity(mesh: THREE.Mesh, opacity: number): void {
    mesh.visible = opacity > 0.005
    ;(mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, opacity)
}

function disc(size: number, color: string): THREE.Mesh {
    const mesh = new THREE.Mesh(
        new THREE.CircleGeometry(size, 32),
        new THREE.MeshBasicMaterial({ color, fog: false, depthWrite: false, transparent: true, opacity: 0 }),
    )
    mesh.renderOrder = -1
    mesh.frustumCulled = false
    return mesh
}

/** A few hundred small quads on the upper dome, brighter and denser toward the zenith. */
function starField(): THREE.Mesh {
    const count = 1400
    const positions = new Float32Array(count * 6 * 3)
    const colors = new Float32Array(count * 6 * 3)
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    const p = new THREE.Vector3()
    const u = new THREE.Vector3()
    const v = new THREE.Vector3()
    const corner = new THREE.Vector3()
    const tint = new THREE.Color()
    for (let i = 0; i < count; i++) {
        const y = Math.pow(random(), 0.7) * 0.97 + 0.03
        const angle = random() * Math.PI * 2
        const r = Math.sqrt(1 - y * y)
        p.set(Math.cos(angle) * r, y, Math.sin(angle) * r).multiplyScalar(1080)
        u.set(0, 1, 0).cross(p).normalize()
        if (u.lengthSq() < 0.5) u.set(1, 0, 0)
        v.copy(p).cross(u).normalize()
        const size = 1.1 + Math.pow(random(), 6) * 3.2
        const bright = 0.45 + random() * 0.55
        tint.setHSL(0.58 + (random() - 0.5) * 0.12, 0.35, 0.8).multiplyScalar(bright)
        const quad = [
            [-1, -1], [1, -1], [1, 1],
            [-1, -1], [1, 1], [-1, 1],
        ]
        quad.forEach(([a, b], j) => {
            corner.copy(p).addScaledVector(u, a * size).addScaledVector(v, b * size)
            positions.set([corner.x, corner.y, corner.z], (i * 6 + j) * 3)
            colors.set([tint.r, tint.g, tint.b], (i * 6 + j) * 3)
        })
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false, transparent: true, opacity: 0, side: THREE.DoubleSide }))
    mesh.renderOrder = -1
    mesh.frustumCulled = false
    return mesh
}
