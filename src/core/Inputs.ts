// Keyboard and gamepad action mapping. The bindings follow folio-2025's (Bruno Simon, MIT).
//
// Pads: any one the browser maps to the standard layout (data/pad.ts). What each button does is in
// data/controls.ts, in two layers: the road's and the menus' (`setPadLayer`). The pod's key strip
// draws its buttons: PlayStation shapes on a DualSense or a DualShock, Xbox letters on anything else.
//
// Split screen: every seat reads its own source (InputSource). P1 has the keyboard and the first pad
// touched; a pad that joins is that seat's alone (core/Pads.ts says whose is whose). Two on one
// keyboard split it: P1 the left half (WASD, F E Q), P2 the right (arrows, J K L). The keys
// that aren't driving (Enter, G, M, V…) stay with P1 whatever the split.

import { BUTTON, padLayers, type PadLayer } from '../data/controls'
import { pad as tuning } from '../data/pad'
import { Emitter } from './Emitter'
import { padAt } from './Pads'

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
    | 'pause'
    | 'back'
    | 'previousStep'
    | 'nextStep'
    | 'seat'

/** What the driver last touched. The HUD draws its key caps, or the pad's own buttons. */
export type Device = 'keys' | 'xbox' | 'playstation'

/** A step through a menu, from the left stick or the d-pad. */
export type NavDirection = 'left' | 'right' | 'up' | 'down'

/** The keyboard's keys. The pad's buttons are in data/controls.ts. */
const bindings: Record<ActionName, string[]> = {
    forward: ['ArrowUp', 'KeyW'],
    backward: ['ArrowDown', 'KeyS'],
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    boost: ['ShiftLeft', 'ShiftRight'],
    brake: ['KeyB', 'ControlLeft'],
    // The transfer case, 2H ↔ 4L (data/drivetrain.ts)
    driveMode: ['KeyX'],
    jump: ['Space'],
    respawn: ['KeyR'],
    hydraulicsFrontLeft: ['Digit2'],
    hydraulicsFrontRight: ['Digit3'],
    hydraulicsBackLeft: ['Digit1'],
    hydraulicsBackRight: ['Digit4'],
    nextTire: ['KeyT', 'BracketRight'],
    previousTire: ['BracketLeft'],
    restart: ['Enter', 'NumpadEnter'],
    garage: ['KeyG'],
    camera: ['KeyC'],
    nextVehicle: ['KeyV'],
    // The arsenal (src/combat): hold to fire the gun and rockets, tap to drop a bomb
    fireGun: ['KeyF', 'KeyJ'],
    fireRockets: ['KeyE', 'KeyK'],
    dropBomb: ['KeyQ', 'KeyL'],
    mute: ['KeyM'],
    voices: ['KeyN'],
    // The radio (audio/Music.ts): the next station
    music: ['KeyY'],
    // The time of day (DayCycle): system → clock → day → dusk → night → dawn
    time: ['KeyH'],
    // The camera panel on the road (CameraPanel): orbit the live view to set it
    settings: ['Escape'],
    // P: in the paddock it adds (or drops) a second driver on the keyboard's right half; on the
    // road it's the pause menu, as Options is on a pad (main.ts tells them apart)
    players: ['KeyP'],
    pause: [],
    // The paddock's shop: buy the card you're on, or sell the fitted part (twice). It's each half's
    // brake key (B, or , on the arrows' half), as □ / X is the brake on the road
    buy: ['KeyB'],
    // The menus' own buttons, on a pad only: go on, back, the previous / next step, join or leave
    accept: [],
    back: [],
    previousStep: [],
    nextStep: [],
    seat: [],
}

/** Which keys a seat reads: the whole keyboard, one half of it (two on one keyboard), or none. */
export type KeyHalf = 'all' | 'left' | 'right' | 'none'

/** Where a seat's controls come from. */
export interface InputSource {
    keys: KeyHalf
    /** 'free': the first pad touched that no other seat holds; a number: that pad (`Gamepad.index`); null: none. */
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
    if (half === 'all') return bindings[name]
    if (half === 'none') return []
    if (seatActions.has(name)) return halves[half][name] ?? []
    return half === 'left' ? bindings[name] : []
}

/** The pads' layer (data/controls.ts): one for everyone at the screen. */
let padLayer: PadLayer = 'menu'
/** On the road, or in a menu (the paddock, the pause menu, the result)? A button held across the change waits for its next press. */
export function setPadLayer(layer: PadLayer): void {
    padLayer = layer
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
    /** The pad that drives, as of the last update (null: none, or it's gone quiet). */
    pad: Gamepad | null = null
    /** The seat's pad: its number in the browser, kept while it's unplugged, and its name (null: none yet). */
    padIndex: number | null = null
    padId: string | null = null
    /** Where this seat's controls come from (`setSource`). */
    source: InputSource = { keys: 'all', pad: 'free' }

    private keysDown = new Set<string>()
    /** Keys pressed since the last poll: a tap shorter than one frame still fires its action. */
    private keysTapped = new Set<string>()
    /** Each action's keys for this seat's half of the keyboard. */
    private keyMap = new Map<ActionName, string[]>()
    /** Every key this seat listens to: a key of the other half doesn't make it a keyboard seat. */
    private ownKeys = new Set<string>()
    /** The menu step: the direction held, and when it steps next (performance.now ms). */
    private nav: { direction: NavDirection | null; next: number } = { direction: null, next: 0 }
    /** The stick was already over when the pad was taken or the menu opened: no steps until it's back. */
    private navStale = false
    /**
     * False until the first poll from a new source: what's already held then (the button a pad
     * joined with) is where it starts, not a press.
     */
    private primed = false
    /** Buttons held when the pad was taken or its layer changed: they do nothing until let go. */
    private readonly stale = new Set<number>()
    private layer: PadLayer = padLayer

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

    /** Read from another source: a seat joining, the keyboard split or whole again. */
    setSource(source: InputSource): void {
        this.source = { ...source }
        this.primed = false
        if (typeof source.pad === 'number') this.padIndex = source.pad
        if (source.pad === null) this.padIndex = this.padId = null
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

    /** This pad is the seat's now (core/Pads). The press that took it isn't a press in the game. */
    takePad(pad: Gamepad): void {
        this.padIndex = pad.index
        this.padId = pad.id
        if (typeof this.source.pad === 'number') this.source.pad = pad.index
        this.device = padStyle(pad)
        this.holdStill(pad)
    }

    /** Hand the pad over (P1's joining as a player of its own). */
    dropPad(): void {
        this.padIndex = this.padId = null
    }

    /** It had a pad, and the pad's gone: unplugged, asleep, or not pressed yet since the page loaded. */
    get padLost(): boolean {
        return this.padIndex !== null && !padAt(this.padIndex)
    }

    /** What's held now does nothing until it's let go (but the triggers: a foot already down stays down). */
    private holdStill(pad: Gamepad | null): void {
        this.primed = false
        this.navStale = true
        pad?.buttons.forEach((button, index) => {
            if (button.value > 0.05 && index !== BUTTON.l2 && index !== BUTTON.r2) this.stale.add(index)
        })
    }

    update(): void {
        const before = this.pad
        const pad = (this.pad = this.padIndex === null ? null : padAt(this.padIndex))
        // Just woken (the page loaded, or it was asleep): the press that woke it isn't a press in the game
        if (pad && !before) {
            this.holdStill(pad)
            if (this.source.keys === 'none') this.device = padStyle(pad)
        }
        // A seat asked for by number (?players=): this is the pad it meant
        if (pad && this.padId === null) this.padId = pad.id
        if (this.layer !== padLayer) {
            this.layer = padLayer
            this.holdStill(pad)
        }
        for (const index of this.stale) if ((pad?.buttons[index]?.value ?? 0) <= 0.05) this.stale.delete(index)
        const press = (index: number | undefined) => (index === undefined || this.stale.has(index) ? 0 : (pad?.buttons[index]?.value ?? 0))

        for (const name of Object.keys(bindings) as ActionName[]) {
            const key = this.keyMap.get(name)!.some((key) => this.keysDown.has(key) || this.keysTapped.has(key))
            const value = Math.max(key ? 1 : 0, press(padLayers[this.layer][name]))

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
        // The d-pad steps a menu as the stick does (on the road its arrows are buttons of their own)
        const arrow = (index: number) => (press(index) > 0.5 ? 1 : 0)
        const [x, y] = [arrow(BUTTON.right) - arrow(BUTTON.left), arrow(BUTTON.down) - arrow(BUTTON.up)]
        if (this.layer === 'menu') this.stepNav(x || (axes[0] ?? 0), y || (axes[1] ?? 0))

        if (pad && (axes.some((axis) => Math.abs(axis) > 0.3) || pad.buttons.some((button) => button.value > 0.5))) this.device = padStyle(pad)
        // Its pad gone (unplugged, or taken by a player joining): back to the keys
        else if (!pad && this.source.keys !== 'none' && this.device !== 'keys') this.device = 'keys'
    }

    /** The left stick or the d-pad as a menu's arrows: one step on the way out, then a repeat while it's held. */
    private stepNav(x: number, y: number): void {
        const reach = Math.max(Math.abs(x), Math.abs(y))
        if (reach < tuning.nav.off) {
            this.nav.direction = null
            this.navStale = false
        }
        if (this.navStale) return
        if (reach < tuning.nav.on) return
        const direction: NavDirection = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up'
        const now = performance.now()
        if (direction === this.nav.direction && now < this.nav.next) return
        this.nav.next = now + (direction === this.nav.direction ? tuning.nav.every : tuning.nav.delay) * 1000
        this.nav.direction = direction
        this.events.emit('nav', direction)
    }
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

/** A pad's name for the seats' chips: the two Sony pads tell themselves apart. */
export function padName(pad: Gamepad | null, style: Device): string {
    const id = pad?.id ?? ''
    if (/0ce6|0df2|dualsense/i.test(id)) return 'DualSense'
    if (/05c4|09cc|0ba0|dualshock/i.test(id)) return 'DualShock 4'
    return style === 'playstation' ? 'PlayStation pad' : /xbox|045e/i.test(id) ? 'Xbox pad' : 'Pad'
}

function isTyping(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null
    return !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
}
