// Keyboard + gamepad action mapping. Bindings follow folio-2025's (Bruno Simon, MIT).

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

interface Binding {
    keys: string[]
    /** Standard-mapping gamepad button indices. */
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
    // Tire swaps are keyboard-only: the shoulder buttons fire the arsenal
    nextTire: { keys: ['KeyT', 'BracketRight'] },
    previousTire: { keys: ['BracketLeft'] },
    restart: { keys: ['Enter', 'NumpadEnter'], buttons: [9] },
    garage: { keys: ['KeyG'] },
    camera: { keys: ['KeyC'] },
    nextVehicle: { keys: ['KeyV'] },
    // The arsenal (src/combat): hold to fire the gun and rockets, tap to drop a bomb
    fireGun: { keys: ['KeyF', 'KeyJ'], buttons: [0] },
    fireRockets: { keys: ['KeyE', 'KeyK'], buttons: [5] },
    dropBomb: { keys: ['KeyQ', 'KeyL'], buttons: [4] },
    mute: { keys: ['KeyM'] },
}

export interface ActionState {
    active: boolean
    /** 0..1 — analog triggers report partial values, keys report 1. */
    value: number
}

const STICK_DEADZONE = 0.15

export class Inputs {
    readonly actions = new Map<ActionName, ActionState>()
    readonly events = new Emitter<{ action: [ActionName, ActionState] }>()
    /** Left-stick X with deadzone applied, -1..1. */
    steerAxis = 0
    /** What the driver last touched: the HUD draws its key caps or pad buttons. */
    device: 'keys' | 'pad' = 'keys'

    private keysDown = new Set<string>()
    /** Keys pressed since the last poll: a tap shorter than one frame still fires its action. */
    private keysTapped = new Set<string>()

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
        const pad = navigator.getGamepads?.().find((gamepad) => gamepad?.mapping === 'standard') ?? null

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

        const stickX = pad?.axes[0] ?? 0
        this.steerAxis = Math.abs(stickX) > STICK_DEADZONE ? stickX : 0
        if (pad && (this.steerAxis !== 0 || pad.buttons.some((button) => button.value > 0.5))) this.device = 'pad'
    }
}

function isTyping(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null
    return !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
}
