// What every control does, and what it's called: one table for the inputs (core/Inputs reads the
// pad's), the key strip on the grid and the Controls screen, so none of them can disagree.
//
// The pad has two layers, as console games do. On the road the triggers drive, the shoulders
// shoot and the face buttons are the car's moves, so the thumb never has to choose between the
// gun and the turbo. In the menus (the paddock, the pause menu, the result) ✕ / A goes on and
// ○ / B goes back.

import type { ActionName, Device } from '../core/Inputs'

/**
 * Standard-mapping button indices: 0 ✕/A, 1 ○/B, 2 □/X, 3 △/Y, 4 L1/LB, 5 R1/RB, 6 L2/LT,
 * 7 R2/RT, 8 Create/Share/View, 9 Options/Menu, 10 L3, 11 R3, 12–15 the d-pad (↑ ↓ ← →),
 * 16 PS/Xbox, 17 the touchpad.
 */
export const BUTTON = { south: 0, east: 1, west: 2, north: 3, l1: 4, r1: 5, l2: 6, r2: 7, create: 8, options: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const

export type PadLayer = 'road' | 'menu'
export type PadStyle = Exclude<Device, 'keys'>

/** Which button does what, layer by layer. The sticks are the inputs' own: left steers (or steps a menu), right looks. */
export const padLayers: Record<PadLayer, Partial<Record<ActionName, number>>> = {
    road: {
        forward: BUTTON.r2,
        backward: BUTTON.l2,
        fireGun: BUTTON.l1,
        fireRockets: BUTTON.r1,
        dropBomb: BUTTON.north,
        jump: BUTTON.south,
        boost: BUTTON.east,
        brake: BUTTON.west,
        driveMode: BUTTON.up,
        respawn: BUTTON.down,
        camera: BUTTON.r3,
        pause: BUTTON.options,
    },
    menu: {
        accept: BUTTON.south,
        back: BUTTON.east,
        buy: BUTTON.west,
        previousStep: BUTTON.l1,
        nextStep: BUTTON.r1,
        restart: BUTTON.options, // the paddock's go, as Enter is
        seat: BUTTON.create,
    },
}

const glyphs: Record<PadStyle, Record<number, string>> = {
    playstation: { 0: '✕', 1: '○', 2: '□', 3: '△', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'CREATE', 9: 'OPTIONS', 10: 'L3', 11: 'R3', 12: 'd-up', 13: 'd-down' },
    xbox: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'VIEW', 9: 'MENU', 10: 'LS', 11: 'RS', 12: 'd-up', 13: 'd-down' },
}

/** A button's own name on that pad: ✕, R2, d-up (kit/caps.ts draws the symbols). */
export const padGlyph = (style: PadStyle, button: number): string => glyphs[style][button] ?? ''

/** The pad's button for an action on a layer, by name. */
export function padCap(style: PadStyle, layer: PadLayer, action: ActionName): string {
    const button = padLayers[layer][action]
    return button === undefined ? '' : padGlyph(style, button)
}

/** A control as the Controls screen prints it: its caps, what it does, and the parts of the drawing it is. */
export interface ControlRow {
    caps: string[]
    label: string
    /** Pad buttons (`12`), sticks ('left-stick') or key codes ('KeyW'): lit on the drawing with the row. */
    parts: (number | string)[]
}

const padRow = (style: PadStyle, action: ActionName, label: string): ControlRow => {
    const button = padLayers.road[action]!
    return { caps: [padGlyph(style, button)], label, parts: [button] }
}
const stick = (part: 'left-stick' | 'right-stick', label: string): ControlRow => ({ caps: ['stick'], label, parts: [part] })

/** The road's controls on a pad, by hand: the left column is the left hand's, top to bottom as they sit. */
export const padRows = (style: PadStyle): { left: ControlRow[]; right: ControlRow[] } => ({
    left: [
        padRow(style, 'backward', 'Brake / reverse'),
        padRow(style, 'fireGun', 'Gun · hold'),
        padRow(style, 'driveMode', '2H / 4L'),
        padRow(style, 'respawn', 'Back on track'),
        stick('left-stick', 'Steer'),
    ],
    right: [
        padRow(style, 'forward', 'Gas'),
        padRow(style, 'fireRockets', 'Rockets'),
        padRow(style, 'pause', 'Pause'),
        padRow(style, 'dropBomb', 'Bomb'),
        padRow(style, 'boost', 'Boost'),
        padRow(style, 'jump', 'Jump'),
        padRow(style, 'brake', 'Drift'),
        stick('right-stick', 'Look round'),
        padRow(style, 'camera', 'Camera view'),
    ],
})

/** The menus' line under the pad: the paddock's buttons. */
export const padMenuRow = (style: PadStyle): [caps: string[], label: string][] => [
    [['stick'], 'Pick'],
    [[padCap(style, 'menu', 'accept')], 'Go on / buy'],
    [[padCap(style, 'menu', 'back')], 'Back'],
    [[padCap(style, 'menu', 'buy')], 'Sell'],
    [[padCap(style, 'menu', 'previousStep'), padCap(style, 'menu', 'nextStep')], 'Step'],
    [[padCap(style, 'menu', 'restart')], 'Race'],
]

const key = (label: string, ...keys: [cap: string, code: string][]): ControlRow => ({ caps: keys.map(([cap]) => cap), label, parts: keys.map(([, code]) => code) })

/** The whole keyboard, one player: the driving hand, then everything else. */
export const keyRows: { left: ControlRow[]; right: ControlRow[] } = {
    left: [
        key('Drive', ['W', 'KeyW'], ['A', 'KeyA'], ['S', 'KeyS'], ['D', 'KeyD']),
        key('Boost', ['⇧', 'ShiftLeft']),
        key('Jump', ['SPACE', 'Space']),
        key('Drift', ['B', 'KeyB']),
        key('Gun · hold', ['F', 'KeyF']),
        key('Rockets', ['E', 'KeyE']),
        key('Bomb', ['Q', 'KeyQ']),
    ],
    right: [
        key('2H / 4L', ['X', 'KeyX']),
        key('Back on track', ['R', 'KeyR']),
        key('Camera view', ['C', 'KeyC']),
        key('Set camera', ['ESC', 'Escape']),
        key('Pause', ['P', 'KeyP']),
        key('Start / restart', ['↵', 'Enter']),
        key('Paddock', ['G', 'KeyG']),
    ],
}

/** Two on one keyboard: P1's half, P2's half. */
export const splitRows: { left: ControlRow[]; right: ControlRow[] } = {
    left: [
        key('Drive', ['W', 'KeyW'], ['A', 'KeyA'], ['S', 'KeyS'], ['D', 'KeyD']),
        key('Boost', ['⇧', 'ShiftLeft']),
        key('Jump', ['SPACE', 'Space']),
        key('Drift', ['B', 'KeyB']),
        key('Weapons', ['F', 'KeyF'], ['E', 'KeyE'], ['Q', 'KeyQ']),
        key('2H / 4L', ['X', 'KeyX']),
        key('Back on track', ['R', 'KeyR']),
        key('Camera view', ['C', 'KeyC']),
    ],
    right: [
        key('Drive', ['↑', 'ArrowUp'], ['←', 'ArrowLeft'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']),
        key('Boost', ['I', 'KeyI']),
        key('Jump', ['U', 'KeyU']),
        key('Drift', [',', 'Comma']),
        key('Weapons', ['J', 'KeyJ'], ['K', 'KeyK'], ['L', 'KeyL']),
        key('2H / 4L', ['O', 'KeyO']),
        key('Back on track', ['/', 'Slash']),
        key('Camera view', ['.', 'Period']),
    ],
}
