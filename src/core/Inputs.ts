// Keyboard and gamepad action mapping. The bindings follow folio-2025's (Bruno Simon, MIT).
//
// Pads: any one the browser maps to the standard layout (data/pad.ts). The pod's key strip draws
// its buttons: PlayStation shapes on a DualSense or a DualShock, Xbox letters on anything else.
//
// Split screen: every seat reads its own source (InputSource). P1 has the keyboard and every pad
// no other seat holds (the one touched last drives); a pad that joins is that seat's alone. Two on
// one keyboard split it: P1 the left half (WASD, F E Q), P2 the right (arrows, J K L). The keys
// that aren't driving (Enter, G, M, V…) stay with P1 whatever the split.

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
    | 'music'
    | 'time'
    | 'buy'
    | 'accept'
    | 'players'
    | 'settings'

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
    // The radio (audio/Music.ts): the next station
    music: { keys: ['KeyY'] },
    // The time of day (DayCycle): system → clock → day → dusk → night → dawn
    time: { keys: ['KeyH'] },
    // ✕ / A: the paddock's go (it's the gun on the road). Enter already does this on keys.
    accept: { keys: [], buttons: [0] },
    // The paddock's split screen: P adds (or drops) a second driver on the keyboard's right half
    players: { keys: ['KeyP'] },
    // The camera panel on the road (CameraPanel): orbit the live view to set it
    settings: { keys: ['Escape'] },
    // The paddock's shop: buy the card you're on, or sell the fitted part (twice). It's each half's
    // brake key (B, or , on the arrows' half), as □ / X is the brake on the road
    buy: { keys: ['KeyB'], buttons: [2] },
}

/** Which keys a seat reads: the whole keyboard, one half of it (two on one keyboard), or none. */
export type KeyHalf = 'all' | 'left' | 'right' | 'none'

/** Where a seat's controls come from. */
export interface InputSource {
    keys: KeyHalf
    /** 'free': every pad no other seat holds (the one touched last drives); a number: that pad (`Gamepad.index`); null: none. */
    pad: 'free' | number | null
}

/** A car's own controls, and the paddock's buy: these follow the seat. Everything else (Enter, G, M, V…) is P1's alone. */
const seatActions = new Set<ActionName>([
    'forward', 'backward', 'left', 'right', 'boost', 'brake', 'driveMode', 'jump', 'respawn',
    'hydraulicsFrontLeft', 'hydraulicsFrontRight', 'hydraulicsBackLeft', 'hydraulicsBackRight',
    'fireGun', 'fireRockets', 'dropBomb', 'camera', 'buy',
])

/** The keyboard's two halves: a hand on WASD with F E Q beside it, a hand on the arrows with J K L. */
const halves: Record<'left' | 'right', Partial<Record<ActionName, string[]>>> = {
    left: {
        forward: ['KeyW'], backward: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
        boost: ['ShiftLeft'], brake: ['KeyB', 'ControlLeft'], driveMode: ['KeyX'], jump: ['Space'], respawn: ['KeyR'],
        hydraulicsFrontLeft: ['Digit2'], hydraulicsFrontRight: ['Digit3'], hydraulicsBackLeft: ['Digit1'], hydraulicsBackRight: ['Digit4'],
        fireGun: ['KeyF'], fireRockets: ['KeyE'], dropBomb: ['KeyQ'], camera: ['KeyC'], buy: ['KeyB'],
    },
    right: {
        forward: ['ArrowUp'], backward: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
        boost: ['ShiftRight', 'KeyI'], brake: ['Comma'], driveMode: ['KeyO'], jump: ['KeyU'], respawn: ['Slash'],
        fireGun: ['KeyJ'], fireRockets: ['KeyK'], dropBomb: ['KeyL'], camera: ['Period'], buy: ['Comma'],
    },
}

/** The keys an action listens to for a seat on `half`. */
function keysFor(name: ActionName, half: KeyHalf): string[] {
    if (half === 'all') return bindings[name].keys
    if (half === 'none') return []
    if (seatActions.has(name)) return halves[half][name] ?? []
    return half === 'left' ? bindings[name].keys : []
}

/** Pads a seat holds for itself (`Gamepad.index`): P1's free pads are the rest. */
const heldPads = new Set<number>()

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
    /** Where this seat's controls come from (`setSource`). */
    source: InputSource = { keys: 'all', pad: 'free' }

    private keysDown = new Set<string>()
    /** Keys pressed since the last poll: a tap shorter than one frame still fires its action. */
    private keysTapped = new Set<string>()
    /** Each action's keys for this seat's half of the keyboard. */
    private keyMap = new Map<ActionName, string[]>()
    /** Every key this seat listens to: a key of the other half doesn't make it a keyboard seat. */
    private ownKeys = new Set<string>()
    /** The left stick's menu step: the direction held, and when it steps next (performance.now ms). */
    private nav: { direction: NavDirection | null; next: number } = { direction: null, next: 0 }
    /**
     * False until the first poll from a new source: what's already held then (the button a pad
     * joined with) is where it starts, not a press.
     */
    private primed = false

    constructor(source?: InputSource) {
        for (const name of Object.keys(bindings) as ActionName[]) this.actions.set(name, { active: false, value: 0 })
        this.setSource(source ?? this.source)

        window.addEventListener('keydown', (event) => {
            if (isTyping(event)) return
            if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault()
            this.keysDown.add(event.code)
            this.keysTapped.add(event.code)
            if (this.ownKeys.has(event.code)) this.device = 'keys'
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

    /**
     * Read from another source: a seat joining or leaving, the keyboard split or whole again. A pad
     * of its own is held (P1's free pads skip it) until the source lets it go.
     */
    setSource(source: InputSource): void {
        if (typeof this.source.pad === 'number') heldPads.delete(this.source.pad)
        this.source = { ...source }
        this.primed = false
        if (typeof source.pad === 'number') heldPads.add(source.pad)
        this.keyMap.clear()
        this.ownKeys.clear()
        for (const name of Object.keys(bindings) as ActionName[]) {
            const keys = keysFor(name, source.keys)
            this.keyMap.set(name, keys)
            for (const key of keys) this.ownKeys.add(key)
        }
        if (source.keys === 'none' && this.device === 'keys') this.device = 'xbox'
        if (source.pad === null) this.device = 'keys'
    }

    /** Let go of a held pad (a seat leaving). */
    release(): void {
        this.setSource({ keys: 'none', pad: null })
    }

    /** What's held now is where this seat starts (a pad handed back mid-press isn't a press). */
    settle(): void {
        this.primed = false
    }

    update(): void {
        const pad = (this.pad = this.source.pad === 'free' ? latestPad() : this.source.pad === null ? null : padAt(this.source.pad))

        for (const [name, binding] of Object.entries(bindings) as [ActionName, Binding][]) {
            let value = this.keyMap.get(name)!.some((key) => this.keysDown.has(key) || this.keysTapped.has(key)) ? 1 : 0
            if (pad && binding.buttons) {
                for (const index of binding.buttons) value = Math.max(value, pad.buttons[index]?.value ?? 0)
            }

            const state = this.actions.get(name)!
            const active = value > 0.05
            state.value = value
            if (active !== state.active) {
                state.active = active
                if (this.primed) this.events.emit('action', name, state)
            }
        }
        this.primed = true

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
        // Its pad gone (unplugged, or taken by a player joining): back to the keys
        else if (!pad && this.source.keys !== 'none' && this.device !== 'keys') this.device = 'keys'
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

/** The standard-mapped pad touched last that no seat holds: two pads in reach, the one in hand drives. */
function latestPad(): Gamepad | null {
    let latest: Gamepad | null = null
    for (const pad of navigator.getGamepads?.() ?? []) {
        if (pad?.connected && pad.mapping === 'standard' && !heldPads.has(pad.index) && (!latest || pad.timestamp > latest.timestamp)) latest = pad
    }
    return latest
}

/** A held pad, while it's connected. */
function padAt(index: number): Gamepad | null {
    const pad = navigator.getGamepads?.()[index]
    return pad?.connected && pad.mapping === 'standard' ? pad : null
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
