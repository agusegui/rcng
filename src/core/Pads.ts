// Whose pad is whose. The first pad touched is P1's, and stays P1's: the browser's timestamps can't
// say which pad is in hand (two Sony pads on Bluetooth report all the time, so "the latest" flips
// between them every frame), only a press can. Any other pad is spare until it's pressed: in the
// paddock that press asks to join. A pad that drops (Bluetooth asleep, a flat battery) leaves its
// seat waiting, and gets it back at its first press, whatever number the browser gives it then.

import { BUTTON } from '../data/controls'
import type { Inputs } from './Inputs'

/** Alone on the road, another pad takes over once P1's has been still this long. */
const IDLE_MS = 3000
/** The buttons that ask to join: ✕ / A, Options / Menu, Create / View. */
const joinButtons: number[] = [BUTTON.south, BUTTON.options, BUTTON.create]

export interface PadRules {
    /** A spare pad's ✕ / A joins (the paddock, with a seat left). */
    joining: boolean
    /** Alone on the road: a second pad picked up may take over from P1's. */
    roaming: boolean
}

export class Pads {
    /** Connected pads no player holds, as of the last update. */
    spare: Gamepad[] = []
    /** What was held at the last update, pad by pad: a press is a button that wasn't. */
    private readonly down = new Map<number, Set<number>>()
    private readonly touchedAt = new Map<number, number>()

    constructor(private readonly hooks: { join: (pad: Gamepad) => void; spare: (pad: Gamepad) => void }) {}

    /** Before the seats read their inputs, once a frame. `players` in seat order, P1 first. */
    update(players: Inputs[], rules: PadRules): void {
        const now = performance.now()
        const pads = standardPads()
        for (const index of this.down.keys()) if (!pads.some((pad) => pad.index === index)) this.down.delete(index)

        for (const pad of pads) {
            const before = this.down.get(pad.index)
            const held = heldOn(pad)
            const pressed = [...held].filter((button) => !before?.has(button))
            this.down.set(pad.index, held)
            if (held.size) this.touchedAt.set(pad.index, now)
            if (!pressed.length || players.some((player) => player.padIndex === pad.index)) continue

            const owner = this.waiting(players, pad) ?? (this.takesOver(players[0], rules, now) ? players[0] : null)
            if (owner) owner.takePad(pad)
            else if (rules.joining && pressed.some((button) => joinButtons.includes(button))) this.hooks.join(pad)
            else if (!rules.joining && pressed.includes(BUTTON.south)) this.hooks.spare(pad)
        }
        this.spare = pads.filter((pad) => !players.some((player) => player.padIndex === pad.index))
    }

    /** The player this pad belongs to: one whose own pad has gone, the same pad first, else P1 with none yet. */
    private waiting(players: Inputs[], pad: Gamepad): Inputs | null {
        const lost = players.filter((player) => player.padLost)
        return (
            lost.find((player) => player.padIndex === pad.index) ??
            lost.find((player) => player.padId === pad.id) ??
            lost[0] ??
            players.find((player) => player.source.pad === 'free' && player.padIndex === null) ??
            null
        )
    }

    private takesOver(p1: Inputs, rules: PadRules, now: number): boolean {
        return rules.roaming && p1.padIndex !== null && now - (this.touchedAt.get(p1.padIndex) ?? 0) > IDLE_MS
    }
}

/** What's held on a pad: its buttons, and a stick pushed well over (as −1, −2) — a resting stick's jitter isn't a touch. */
function heldOn(pad: Gamepad): Set<number> {
    const held = new Set<number>()
    pad.buttons.forEach((button, index) => button.value > 0.5 && held.add(index))
    if (Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) > 0.6) held.add(-1)
    if (Math.hypot(pad.axes[2] ?? 0, pad.axes[3] ?? 0) > 0.6) held.add(-2)
    return held
}

/** The pads the browser maps to the standard layout. */
export function standardPads(): Gamepad[] {
    return [...(navigator.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => !!pad?.connected && pad.mapping === 'standard')
}

/** A pad by number, while it's connected. */
export function padAt(index: number): Gamepad | null {
    const pad = navigator.getGamepads?.()[index]
    return pad?.connected && pad.mapping === 'standard' ? pad : null
}
