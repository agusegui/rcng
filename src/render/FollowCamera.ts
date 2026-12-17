// Folio-style follow camera: it trails the car, with drag-to-orbit and wheel-to-zoom so the garage
// can be inspected up close. On the road it holds one of two views (cameraViews.ts), each set by
// how steeply it looks down at the car, from how far, through how wide a lens, how low the car
// sits on the screen and how far round from behind:
// - `iso` (the default on the road): a fixed compass direction, a high angle and a long lens,
//   like the isometric arcade racers. The track scrolls under the car and the camera never
//   turns; it leans toward where the car is going and pulls back a little at speed.
// - `chase`: lazily swings round behind the direction of travel.
// Dragging, or the pad's right stick, looks round for a moment; then it eases back. While the
// camera panel is open (`editing`) the same hands set the view instead, and it stays.

import * as THREE from 'three/webgpu'
import { clamp, damp } from '../core/maths'
import { pad as padTuning } from '../data/pad'
import { fitSetting, type DriveView, type RoadView } from './cameraViews'
import type { ViewReach } from './Stage'

/** A road view in use. */
export interface RoadCamera {
    kind: DriveView
    /** Its settings: shared with the panel and every seat in this view, so a change shows at once. */
    view: RoadView
    /** The iso view's compass direction (rad, as `theta`), before its `side`. */
    azimuth: number
    /** Chase: swing round behind the car's travel (the proving grid holds its start bearing instead). */
    follow: boolean
}

/** The lens off the road. */
const BASE_FOV = 40
/** How much wider the lens opens at full turbo boost (fraction of its angle). */
const BOOST_FOV = 0.12
/**
 * How far the view leans toward where a moving car is going: a share of its speed (s), up to a cap
 * (m). Chase's about makes up for the focus trailing the car, so it holds its place on the screen.
 */
const LEAD: Record<DriveView, readonly [number, number]> = { iso: [0.32, 11], chase: [0.2, 6] }
/** A drag: radians a pixel, round and up or down. */
const DRAG_YAW = 0.006
const DRAG_PITCH = 0.004
/** The polar angle a hand can take the camera to. */
const PHI_MIN = 0.12
const PHI_MAX = Math.PI * 0.46
const DEG = Math.PI / 180
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

export class FollowCamera {
    /** Polar angle from +Y. Folio uses ≈0.27π. */
    phi = Math.PI * 0.3
    theta = Math.PI * 0.25
    radius = 11

    private readonly focus = new THREE.Vector3()
    private readonly offset = new THREE.Vector3()
    /** The view leans ahead of a moving car so the road in front stays on screen. */
    private readonly lead = new THREE.Vector3()
    private readonly leadTarget = new THREE.Vector3()
    private readonly goal = new THREE.Vector3()
    private dragging = false
    /** This drag moves the car up or down the screen (the panel's right-drag or ⌥-drag). */
    private aiming = false
    private initialized = false
    /** On the road: its view (null: the paddock's showroom, or a free orbit). Set with `setRoad`. */
    road: RoadCamera | null = null
    /** The camera panel is open: a drag sets the road view's angle and side, a right-drag where the car sits. */
    editing = false
    /** The road view's settings changed here (a drag while editing, the wheel): remember them, show them. */
    onChange: ((kind: DriveView, view: RoadView) => void) | null = null
    /** The bearing behind the car (chase), before the view's `side`. */
    private behind = 0
    /** A look round by hand on the road, or the way in from another view: it eases away. */
    private lookYaw = 0
    private lookPitch = 0
    /** The view's settings as the camera has got to them (each eases to its value; angles in rad). */
    private pitch = 0
    private side = 0
    private distance = 11
    private pull = 1
    /** How low the car sits now: 0 mid-screen, 1 on the bottom edge. */
    private framing = 0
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
            this.aiming = this.editing && (event.button === 2 || event.altKey)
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
        // The panel's right-drag places the car, so no menu over it
        element.addEventListener('contextmenu', (event) => this.editing && event.preventDefault())
        element.addEventListener('pointermove', (event) => {
            if (this.dragging && event.buttons === 0) this.dragging = false
            if (!this.dragging) return
            // The car follows the pointer: drag it down the screen and the road ahead gets the room
            if (this.aiming) return this.aim(event.movementY / Math.max(1, element.clientHeight / 2))
            this.turn(-event.movementX * DRAG_YAW, -event.movementY * DRAG_PITCH, 2.5)
        })
        element.addEventListener(
            'wheel',
            (event) => {
                event.preventDefault()
                this.zoom(Math.exp(event.deltaY * 0.001))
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
        this.turn(-x * padTuning.look.yaw * dt, -y * padTuning.look.pitch * dt, padTuning.look.hold)
    }

    /** A hand on the view: `yaw` round, `dPhi` on the polar angle (rad); it holds for `hold` seconds. */
    private turn(yaw: number, dPhi: number, hold: number): void {
        this.manualUntil = Math.max(this.manualUntil, this.clock + hold)
        this.glide = null
        const road = this.road
        if (road && this.editing) {
            const view = road.view
            view.side = fitSetting(road.kind, 'side', view.side + yaw / DEG)
            view.pitch = fitSetting(road.kind, 'pitch', view.pitch - dPhi / DEG)
            this.onChange?.(road.kind, view)
        } else if (road) {
            this.lookYaw += yaw
            const phi = Math.PI / 2 - this.pitch
            this.lookPitch = clamp(phi + this.lookPitch + dPhi, PHI_MIN, PHI_MAX) - phi
        } else {
            this.theta += yaw
            this.phi = clamp(this.phi + dPhi, PHI_MIN, PHI_MAX)
        }
    }

    /** Move the car down the screen by `share` of its half-height (up, if negative). */
    private aim(share: number): void {
        const road = this.road
        if (!road) return
        road.view.ahead = fitSetting(road.kind, 'ahead', road.view.ahead + share)
        this.onChange?.(road.kind, road.view)
    }

    /** The wheel: on the road the view's distance (kept), in the paddock a closer look. */
    private zoom(factor: number): void {
        this.glide = null
        const road = this.road
        if (!road) {
            this.radius = clamp(this.radius * factor, 4.5, 40)
            return
        }
        road.view.distance = fitSetting(road.kind, 'distance', road.view.distance * factor)
        this.onChange?.(road.kind, road.view)
    }

    /**
     * Onto the road in a view, or off it (null). `cut`: straight there; otherwise the camera swings
     * round from wherever it is, as it would after a look round.
     */
    setRoad(road: RoadCamera | null, cut = false): void {
        this.road = road
        this.lookYaw = this.lookPitch = 0
        if (!road) return
        const view = road.view
        this.side = view.side * DEG
        this.pull = 1
        if (cut) {
            this.pitch = view.pitch * DEG
            this.distance = view.distance
            this.framing = view.ahead
            return
        }
        this.lookYaw = wrap(this.theta - this.bearing(road) - this.side)
        this.pitch = Math.PI / 2 - clamp(this.phi, PHI_MIN, PHI_MAX)
        this.distance = this.radius
    }

    /** The view's bearing before its `side`: behind the car (chase), or the iso view's compass direction. */
    private bearing(road: RoadCamera): number {
        return road.kind === 'iso' ? road.azimuth : this.behind
    }

    /** Rattle the view: `amount` 0..1 adds to the shake (squared, so small knocks stay small). */
    shake(amount: number): void {
        this.trauma = Math.min(1, this.trauma + amount)
    }

    /** What the camera looks at (the car, leaning toward where it's going): sound centres here, and the shadows (`reach`). */
    get focusPoint(): THREE.Vector3 {
        return this.focus
    }

    /** The ground the view shows (chase: from just behind the car out to the haze), for the shadows to cover. */
    readonly reach: ViewReach = { heading: new THREE.Vector3(0, 0, -1), behind: Infinity }

    /** Snap the chase bearing behind a heading (unit x/z), e.g. after a respawn. */
    lookAlong(x: number, z: number): void {
        this.behind = Math.atan2(-x, -z)
        this.lookYaw = 0
        if (!this.road) this.theta = this.behind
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
        const hands = this.dragging || this.clock < this.manualUntil
        const speed = travel ? Math.hypot(travel.x, travel.z) : 0
        const road = this.road
        if (road) {
            const view = road.view
            if (road.kind === 'chase' && road.follow && travel && speed > 4) {
                const rate = clamp((speed - 4) / 10, 0, 1) * 1.6
                this.behind += wrap(Math.atan2(-travel.x, -travel.z) - this.behind) * damp(rate, dt)
            }
            // A look round eases away once the hand's off (at once while the panel sets the view)
            if (!hands || this.editing) {
                const back = damp(this.editing ? 8 : 2, dt)
                this.lookYaw = wrap(this.lookYaw) * (1 - back)
                this.lookPitch *= 1 - back
            }
            // The settings: quick while the panel's open, so the view keeps up with the hand
            const settle = damp(this.editing ? 14 : 3, dt)
            this.pitch += (view.pitch * DEG - this.pitch) * settle
            this.side += wrap(view.side * DEG - this.side) * settle
            this.distance += (view.distance - this.distance) * settle
            this.framing += (view.ahead - this.framing) * settle
            // The isometric view pulls back a little with speed
            this.pull += ((road.kind === 'iso' ? 1 + clamp(speed / 45, 0, 1) * 0.18 : 1) - this.pull) * damp(1.2, dt)
            this.theta = this.bearing(road) + this.side + this.lookYaw
            this.phi = clamp(Math.PI / 2 - this.pitch + this.lookPitch, 0.02, Math.PI * 0.49)
            this.radius = this.distance * this.pull
        } else this.framing += (0 - this.framing) * damp(6, dt)
        if (this.showroom && !hands) {
            // Ease back into range, then drift: a slow pendulum around the heading
            const { heading, swayRange } = this.showroom
            let offset = Math.atan2(Math.sin(this.theta - heading), Math.cos(this.theta - heading))
            const sway = Math.sin(this.clock * 0.16) * swayRange
            offset += (sway - offset) * damp(0.5, dt)
            this.theta = heading + offset
        }
        const open = (road ? road.view.fov : BASE_FOV) * (1 + BOOST_FOV * this.boost)
        const fov = this.lens === 1 ? open : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(open) / 2) * this.lens))
        if (Math.abs(this.camera.fov - fov) > 0.01) {
            this.camera.fov += (fov - this.camera.fov) * damp(this.editing ? 10 : 4, dt)
            if (Math.abs(this.camera.fov - fov) < 0.02) this.camera.fov = fov
            this.camera.updateProjectionMatrix()
        }
        if (this.glide) {
            this.phi += (this.glide.phi - this.phi) * damp(3, dt)
            this.radius += (this.glide.radius - this.radius) * damp(3, dt)
            if (this.clock > this.glide.until) this.glide = null
        }
        // Look ahead of the car: further in the isometric view, where the road ahead is the point
        if (road && !this.showroom && travel) this.leadTarget.set(travel.x, 0, travel.z).multiplyScalar(LEAD[road.kind][0]).clampLength(0, LEAD[road.kind][1])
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
        // The car sits lower on the screen by tilting the view up over it: the road ahead gets the room
        const half = THREE.MathUtils.degToRad(this.camera.fov) / 2
        const tilt = this.framing > 1e-4 ? Math.atan(this.framing * Math.tan(half)) : 0
        if (tilt) this.camera.rotateX(tilt)
        // Chase looks along the ground: where its bottom edge meets it, behind the focus
        const bottom = Math.PI / 2 - this.phi - tilt + half
        if (road?.kind === 'chase' && bottom < Math.PI * 0.47) {
            this.reach.behind = this.radius * Math.sin(this.phi) - (this.radius * Math.cos(this.phi)) / Math.tan(bottom)
            this.reach.heading.set(-Math.sin(this.theta), 0, -Math.cos(this.theta))
        } else this.reach.behind = Infinity
    }
}
