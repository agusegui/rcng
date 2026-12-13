// Pad rumble. Knocks add to two levels that settle by themselves, as the camera's shake does: the
// heavy motor and the light one. The pad follows them in short, overlapping pulses (data/pad.ts).
// It only runs while the pad is driving, and only where the browser can drive the motors: Chrome,
// Edge and Safari, on DualSense, DualShock 4 and Xbox pads. Elsewhere it does nothing.

import { pad as tuning } from '../data/pad'
import type { Inputs } from './Inputs'

export class Rumble {
    private strong = 0
    private weak = 0
    private clock = 0
    /** The last pulse sent: its strengths and when (null: the motors are still). */
    private sent: { strong: number; weak: number; at: number } | null = null

    constructor(private readonly inputs: Inputs) {
        // A pad left buzzing in another tab would be no fun
        document.addEventListener('visibilitychange', () => document.hidden && this.stop())
        window.addEventListener('blur', () => this.stop())
    }

    /** A knock, 0..1 per motor: `strong` is the heavy one (blasts, landings), `weak` the light one (shots, scrapes). */
    add(strong: number, weak = strong): void {
        this.strong = Math.min(1, this.strong + Math.max(0, strong))
        this.weak = Math.min(1, this.weak + Math.max(0, weak))
    }

    /** A camera shake (Combat's `jolt`, 0..1) felt in the hands: the light motor carries the small ones. */
    jolt(amount: number): void {
        this.add(amount, amount * 3)
    }

    update(dt: number): void {
        this.clock += dt
        this.strong *= Math.exp(-tuning.rumble.decay.strong * dt)
        this.weak *= Math.exp(-tuning.rumble.decay.weak * dt)

        const actuator = this.inputs.device === 'keys' || document.hidden ? null : this.inputs.pad?.vibrationActuator
        if (!actuator) {
            this.strong = this.weak = 0
            return
        }
        const { scale, floor, pulse, resend } = tuning.rumble
        const strong = Math.min(1, this.strong * scale)
        const weak = Math.min(1, this.weak * scale)
        if (strong < floor && weak < floor) {
            // Let the last pulse run out: it's only `pulse` long
            this.sent = null
            return
        }
        const sent = this.sent
        const due = !sent || this.clock - sent.at >= resend || strong > sent.strong + 0.08 || weak > sent.weak + 0.08
        if (!due) return
        actuator.playEffect('dual-rumble', { startDelay: 0, duration: pulse * 1000, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {})
        this.sent = { strong, weak, at: this.clock }
    }

    /** Still the motors now. */
    stop(): void {
        this.strong = this.weak = 0
        this.sent = null
        this.inputs.pad?.vibrationActuator?.reset().catch(() => {})
    }
}
