// Keyboard and gamepad action mapping. The bindings follow folio-2025's (Bruno Simon, MIT).
//
// Pads: any one the browser maps to the standard layout (data/pad.ts). The most recently used
// one drives. The pod's key strip draws its buttons: PlayStation shapes on a DualSense or a
// DualShock, Xbox letters on anything else.

import { pad as tuning } from '../data/pad'
import { Emitter } from './Emitter'

export type ActionName =
    | 'forward'
    | 'backward'
    | 'left'
    | 'right'
    | 'boost'
    | 'brake'
    | 'driveMode'
    | 'jump'
    | 'respawn'
    | 'hydraulicsFrontLeft'
    | 'hydraulicsFrontRight'
    | 'hydraulicsBackLeft'
    | 'hydraulicsBackRight'
    | 'nextTire'
    | 'previousTire'
    | 'restart'
    | 'garage'
    | 'camera'
    | 'nextVehicle'
    | 'fireGun'
    | 'fireRockets'
    | 'dropBomb'
    | 'mute'
    | 'voices'
    | 'time'
    | 'accept'

/** What the driver last touched. The HUD draws its key caps, or the pad's own buttons. */
export type Device = 'keys' | 'xbox' | 'playstation'

/** A step through a menu, from the left stick. */
export type NavDirection = 'left' | 'right' | 'up' | 'down'

interface Binding {
    keys: string[]
    /**
     * Standard-mapping button indices: 0 ✕/A, 1 ○/B, 2 □/X, 3 △/Y, 4 L1/LB, 5 R1/RB, 6 L2/LT,
     * 7 R2/RT, 8 Create/View, 9 Options/Menu, 10 L3, 11 R3, 12–15 the d-pad (↑ ↓ ← →),
     * 16 PS/Xbox, 17 the touchpad.
     */
    buttons?: number[]
}

const bindings: Record<ActionName, Binding> = {
    forward: { keys: ['ArrowUp', 'KeyW'], buttons: [12, 7] },
    backward: { keys: ['ArrowDown', 'KeyS'], buttons: [13, 6] },
    left: { keys: ['ArrowLeft', 'KeyA'], buttons: [14] },
    right: { keys: ['ArrowRight', 'KeyD'], buttons: [15] },
    boost: { keys: ['ShiftLeft', 'ShiftRight'], buttons: [1] },
    brake: { keys: ['KeyB', 'ControlLeft'], buttons: [2] },
    // The transfer case, 2H ↔ 4L (data/drivetrain.ts): X, or a click of the right stick
    driveMode: { keys: ['KeyX'], buttons: [11] },
    jump: { keys: ['Space'], buttons: [3] },
    respawn: { keys: ['KeyR'], buttons: [8] },
    hydraulicsFrontLeft: { keys: ['Digit2'] },
    hydraulicsFrontRight: { keys: ['Digit3'] },
    hydraulicsBackLeft: { keys: ['Digit1'] },
    hydraulicsBackRight: { keys: ['Digit4'] },
    // Tyre swaps are keyboard-only: the shoulder buttons fire the arsenal
    nextTire: { keys: ['KeyT', 'BracketRight'] },
    previousTire: { keys: ['BracketLeft'] },
    restart: { keys: ['Enter', 'NumpadEnter'], buttons: [9] },
    // The touchpad's click: a deliberate press, so a race isn't left by accident. Xbox pads have none.
    garage: { keys: ['KeyG'], buttons: [17] },
    camera: { keys: ['KeyC'], buttons: [10] },
    nextVehicle: { keys: ['KeyV'] },
    // The arsenal (src/combat): hold to fire the gun and rockets, tap to drop a bomb
    fireGun: { keys: ['KeyF', 'KeyJ'], buttons: [0] },
    fireRockets: { keys: ['KeyE', 'KeyK'], buttons: [5] },
    dropBomb: { keys: ['KeyQ', 'KeyL'], buttons: [4] },
    mute: { keys: ['KeyM'] },
    voices: { keys: ['KeyN'] },
    // The time of day (DayCycle): system → clock → day → dusk → night → dawn
    time: { keys: ['KeyH'] },
    // ✕ / A: the paddock's go (it's the gun on the road). Enter already does this on keys.
    accept: { keys: [], buttons: [0] },
}

export interface ActionState {
    active: boolean
    /** 0..1: analog triggers report partial values, keys report 1. */
    value: number
}

export class Inputs {
    readonly actions = new Map<ActionName, ActionState>()
    readonly events = new Emitter<{ action: [ActionName, ActionState]; nav: [NavDirection] }>()
    /** Left stick X, -1..1: past the deadzone, then on the steering curve (data/pad.ts). */
    steerAxis = 0
    /** Right stick, -1..1 each way, past its deadzone: the camera's orbit. */
    readonly look = { x: 0, y: 0 }
    device: Device = 'keys'
    /** The pad that drives, as of the last update (null: none in reach). */
    pad: Gamepad | null = null

    private keysDown = new Set<string>()
    /** Keys pressed since the last poll: a tap shorter than one frame still fires its action. */
    private keysTapped = new Set<string>()
    /** The left stick's menu step: the direction held, and when it steps next (performance.now ms). */
    private nav: { direction: NavDirection | null; next: number } = { direction: null, next: 0 }

    constructor() {
        for (const name of Object.keys(bindings) as ActionName[]) this.actions.set(name, { active: false, value: 0 })

        window.addEventListener('keydown', (event) => {
            if (isTyping(event)) return
            if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault()
            this.keysDown.add(event.code)
            this.keysTapped.add(event.code)
            this.device = 'keys'
        })
        window.addEventListener('keyup', (event) => this.keysDown.delete(event.code))
        window.addEventListener('blur', () => {
            this.keysDown.clear()
            this.keysTapped.clear()
        })
    }

    get(name: ActionName): ActionState {
        return this.actions.get(name)!
    }

    update(): void {
        const pad = (this.pad = latestPad())

        for (const [name, binding] of Object.entries(bindings) as [ActionName, Binding][]) {
            let value = binding.keys.some((key) => this.keysDown.has(key) || this.keysTapped.has(key)) ? 1 : 0
            if (pad && binding.buttons) {
                for (const index of binding.buttons) value = Math.max(value, pad.buttons[index]?.value ?? 0)
            }

            const state = this.actions.get(name)!
            const active = value > 0.05
            state.value = value
            if (active !== state.active) {
                state.active = active
                this.events.emit('action', name, state)
            }
        }

        this.keysTapped.clear()

        const axes = pad?.axes ?? []
        const stick = (value = 0, deadzone: number, curve = 1) => {
            const reach = Math.abs(value)
            return reach <= deadzone ? 0 : Math.sign(value) * Math.min(1, (reach - deadzone) / (1 - deadzone)) ** curve
        }
        this.steerAxis = stick(axes[0], tuning.steer.deadzone, tuning.steer.curve)
        this.look.x = stick(axes[2], tuning.look.deadzone)
        this.look.y = stick(axes[3], tuning.look.deadzone)
        this.stepNav(axes[0] ?? 0, axes[1] ?? 0)

        if (pad && (axes.some((axis) => Math.abs(axis) > 0.3) || pad.buttons.some((button) => button.value > 0.5))) this.device = padStyle(pad)
    }

    /** The left stick as a menu's arrows: one step on the way out, then a repeat while it's held. */
    private stepNav(x: number, y: number): void {
        const reach = Math.max(Math.abs(x), Math.abs(y))
        if (reach < tuning.nav.off) this.nav.direction = null
        if (reach < tuning.nav.on) return
        const direction: NavDirection = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up'
        const now = performance.now()
        if (direction === this.nav.direction && now < this.nav.next) return
        this.nav.next = now + (direction === this.nav.direction ? tuning.nav.every : tuning.nav.delay) * 1000
        this.nav.direction = direction
        this.events.emit('nav', direction)
    }
}

/** The standard-mapped pad touched last: two pads in reach, the one in hand drives. */
function latestPad(): Gamepad | null {
    let latest: Gamepad | null = null
    for (const pad of navigator.getGamepads?.() ?? []) {
        if (pad?.connected && pad.mapping === 'standard' && (!latest || pad.timestamp > latest.timestamp)) latest = pad
    }
    return latest
}

/**
 * Sony's pads by name or vendor id (054c). Chrome reports "DualSense Wireless Controller
 * (STANDARD GAMEPAD Vendor: 054c …)", Safari the bare name. Xbox pads also call themselves
 * "Wireless Controller", so they're ruled out first.
 */
export function padStyle(pad: Gamepad): Device {
    if (/xbox|045e/i.test(pad.id)) return 'xbox'
    return /054c|playstation|dualsense|dualshock|wireless controller/i.test(pad.id) ? 'playstation' : 'xbox'
}

function isTyping(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null
    return !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
}
