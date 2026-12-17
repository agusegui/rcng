// Folio-style follow camera: a fixed high angle that trails the car, plus drag-to-orbit
// and wheel-to-zoom so the garage can be inspected up close. Two ways to drive:
// - `iso` (the default on the road): a fixed compass direction, a high angle and a long lens,
//   like the isometric arcade racers. The track scrolls under the car and the camera never
//   turns; it leans toward where the car is going and pulls back a little at speed.
// - `chase`: lazily swings the azimuth behind the direction of travel.
// Dragging, or the pad's right stick, pauses either for a moment; then it eases back.

import * as THREE from 'three/webgpu'
import { clamp, damp } from '../core/maths'
import { pad as padTuning } from '../data/pad'

/** The isometric view: compass direction (rad, as `theta`), polar angle, distance (m), lens (°). */
export interface IsoView {
    azimuth: number
    phi: number
    radius: number
    fov: number
}

/** The lens everywhere but the isometric view. */
const BASE_FOV = 40
/** How much wider the lens opens at full turbo boost (fraction of its angle). */
const BOOST_FOV = 0.12

export class FollowCamera {
    /** Polar angle from +Y. Folio uses ≈0.27π. */
    phi = Math.PI * 0.3
    theta = Math.PI * 0.25
    radius = 11

    private readonly focus = new THREE.Vector3()
    private readonly offset = new THREE.Vector3()
    /** Chase mode looks a little ahead of the car so the road in front stays on screen. */
    private readonly lead = new THREE.Vector3()
    private readonly leadTarget = new THREE.Vector3()
    private readonly goal = new THREE.Vector3()
    private dragging = false
    private initialized = false
    /** Swing behind the car's direction of travel. */
    chase = false
    /** Fixed isometric view (see IsoView); null = free orbit / chase / showroom. */
    iso: IsoView | null = null
    /** Wheel zoom in the isometric view (multiplies its radius). */
    private isoZoom = 1
    /**
     * Showroom (garage): sway slowly around a heading instead of trailing, within
     * ±`swayRange` of it, so the tent's back wall never comes between camera and car.
     */
    showroom: { heading: number; swayRange: number } | null = null
    /** Height above the target the camera looks at. */
    lookHeight = 0
    /** The followed car's turbo boost (0..1): the lens opens a little with it. */
    boost = 0
    /**
     * The lens's reach, as a share of its height (1: as framed for the whole screen). A split-screen
     * view below the full height closes it to match, so the road keeps its size on screen.
     */
    lens = 1
    private manualUntil = 0
    private glide: { phi: number; radius: number; until: number } | null = null
    private clock = 0
    /** Shake (0..1): blasts, hits and recoil add to it, it settles by itself. */
    private trauma = 0
    private readonly jolt = new THREE.Vector3()

    /** Swing to a new height and distance over a couple of seconds; a drag or zoom cancels it. */
    glideTo(phi: number, radius: number): void {
        this.glide = { phi, radius, until: this.clock + 2.5 }
    }

    /** `element`: where a drag orbits and the wheel zooms (null: the pad's right stick only, a split-screen seat's camera). */
    constructor(
        readonly camera: THREE.PerspectiveCamera,
        element: HTMLElement | null,
    ) {
        if (!element) return
        element.addEventListener('pointerdown', (event) => {
            this.dragging = true
            element.setPointerCapture(event.pointerId)
        })
        element.addEventListener('pointerup', (event) => {
            this.dragging = false
            element.releasePointerCapture(event.pointerId)
        })
        // A drag can also end without a pointerup reaching us (cancel, capture lost on blur);
        // otherwise every later mouse move would keep orbiting the camera.
        element.addEventListener('pointercancel', () => (this.dragging = false))
        element.addEventListener('lostpointercapture', () => (this.dragging = false))
        element.addEventListener('pointermove', (event) => {
            if (this.dragging && event.buttons === 0) this.dragging = false
            if (!this.dragging) return
            this.manualUntil = this.clock + 2.5
            this.glide = null
            this.theta -= event.movementX * 0.006
            this.phi = clamp(this.phi - event.movementY * 0.004, 0.12, Math.PI * 0.46)
        })
        element.addEventListener(
            'wheel',
            (event) => {
                event.preventDefault()
                this.glide = null
                if (this.iso) this.isoZoom = clamp(this.isoZoom * Math.exp(event.deltaY * 0.001), 0.55, 1.6)
                else this.radius = clamp(this.radius * Math.exp(event.deltaY * 0.001), 4.5, 40)
            },
            { passive: false },
        )
    }

    /**
     * The pad's right stick (x, y -1..1, past its deadzone): orbit while it's held, as a drag
     * does. Once it's let go, the view eases back after `look.hold` seconds.
     */
    look(x: number, y: number, dt: number): void {
        if (!x && !y) return
        this.manualUntil = Math.max(this.manualUntil, this.clock + padTuning.look.hold)
        this.glide = null
        this.theta -= x * padTuning.look.yaw * dt
        this.phi = clamp(this.phi - y * padTuning.look.pitch * dt, 0.12, Math.PI * 0.46)
    }

    /** Rattle the view: `amount` 0..1 adds to the shake (squared, so small knocks stay small). */
    shake(amount: number): void {
        this.trauma = Math.min(1, this.trauma + amount)
    }

    /** What the camera looks at (the car, leaning toward where it's going): sound and shadows centre here. */
    get focusPoint(): THREE.Vector3 {
        return this.focus
    }

    /** Snap the azimuth behind a heading (unit x/z), e.g. after a respawn. */
    lookAlong(x: number, z: number): void {
        this.theta = Math.atan2(-x, -z)
    }

    /**
     * `travel`: the car's world velocity (m/s, real time). In chase mode the camera eases
     * behind it once the car is really moving.
     */
    update(target: THREE.Vector3, dt: number, travel?: THREE.Vector3): void {
        this.clock += dt
        if (!this.initialized) {
            this.focus.copy(target)
            this.initialized = true
        }
        if (this.chase && travel && !this.dragging && this.clock > this.manualUntil) {
            const speed = Math.hypot(travel.x, travel.z)
            if (speed > 4) {
                const goal = Math.atan2(-travel.x, -travel.z)
                let delta = goal - this.theta
                delta = Math.atan2(Math.sin(delta), Math.cos(delta))
                const rate = clamp((speed - 4) / 10, 0, 1) * 1.6
                this.theta += delta * damp(rate, dt)
            }
        }
        if (this.showroom && !this.dragging && this.clock > this.manualUntil) {
            // Ease back into range, then drift: a slow pendulum around the heading
            const { heading, swayRange } = this.showroom
            let offset = Math.atan2(Math.sin(this.theta - heading), Math.cos(this.theta - heading))
            const sway = Math.sin(this.clock * 0.16) * swayRange
            offset += (sway - offset) * damp(0.5, dt)
            this.theta = heading + offset
        }
        if (this.iso && !this.dragging && this.clock > this.manualUntil) {
            // Back to the fixed angle after a drag; pull out a little with speed
            const speed = travel ? Math.hypot(travel.x, travel.z) : 0
            let delta = this.iso.azimuth - this.theta
            delta = Math.atan2(Math.sin(delta), Math.cos(delta))
            this.theta += delta * damp(2, dt)
            this.phi += (this.iso.phi - this.phi) * damp(2, dt)
            const radius = this.iso.radius * this.isoZoom * (1 + clamp(speed / 45, 0, 1) * 0.18)
            this.radius += (radius - this.radius) * damp(1.2, dt)
        }
        const open = (this.iso ? this.iso.fov : BASE_FOV) * (1 + BOOST_FOV * this.boost)
        const fov = this.lens === 1 ? open : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(open) / 2) * this.lens))
        if (Math.abs(this.camera.fov - fov) > 0.01) {
            this.camera.fov += (fov - this.camera.fov) * damp(4, dt)
            if (Math.abs(this.camera.fov - fov) < 0.02) this.camera.fov = fov
            this.camera.updateProjectionMatrix()
        }
        if (this.glide) {
            this.phi += (this.glide.phi - this.phi) * damp(3, dt)
            this.radius += (this.glide.radius - this.radius) * damp(3, dt)
            if (this.clock > this.glide.until) this.glide = null
        }
        // Look ahead of the car: further in the isometric view, where the road ahead is the point
        if (this.iso && travel) this.leadTarget.set(travel.x, 0, travel.z).multiplyScalar(0.32).clampLength(0, 11)
        else if (this.chase && !this.showroom && travel) this.leadTarget.set(travel.x, 0, travel.z).multiplyScalar(0.2).clampLength(0, 6)
        else this.leadTarget.set(0, 0, 0)
        this.lead.lerp(this.leadTarget, damp(2.5, dt))
        this.goal.copy(target).add(this.lead)
        this.goal.y += this.lookHeight
        this.focus.lerp(this.goal, damp(7, dt))
        this.offset.setFromSphericalCoords(this.radius, this.phi, this.theta)
        this.camera.position.copy(this.focus).add(this.offset)
        if (this.trauma > 1e-3) {
            // Scaled with distance, so a blast rattles the far isometric view as much as a close one
            const k = this.trauma * this.trauma * 0.55 * Math.max(1, this.radius / 13)
            const t = this.clock * 38
            this.jolt.set(Math.sin(t * 1.13) + Math.sin(t * 2.71) * 0.5, Math.sin(t * 1.71 + 1) + Math.sin(t * 3.1) * 0.4, Math.sin(t * 1.37 + 2))
            this.camera.position.addScaledVector(this.jolt, k)
            this.trauma = Math.max(0, this.trauma - dt * 1.7)
        }
        this.camera.lookAt(this.focus)
    }
}
