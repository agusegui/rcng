// Input → vehicle controls. Adapted from folio-2025's Player (Bruno Simon, MIT).

import type { Inputs } from '../core/Inputs'
import { drift } from '../data/drift'
import type { SuspensionState } from '../data/vehicles'
import type { VehicleControls } from '../physics/VehiclePhysics'

export class Player {
    readonly controls: VehicleControls = {
        accelerating: 0,
        steering: 0,
        braking: 0,
        handbrake: false,
        boosting: 0,
        suspensions: ['low', 'low', 'low', 'low'],
    }

    /** The arsenal's triggers this frame (held). */
    readonly fire = { gun: false, rockets: false, bombs: false }

    constructor(private readonly inputs: Inputs) {}

    update(): void {
        const get = (name: Parameters<Inputs['get']>[0]) => this.inputs.get(name)
        const controls = this.controls

        controls.accelerating = 0
        controls.steering = 0
        controls.boosting = 0
        controls.braking = 0

        if (get('forward').active) controls.accelerating += get('forward').value
        if (get('backward').active) controls.accelerating -= get('backward').value
        if (get('boost').active) controls.boosting = 1
        if (get('brake').active) {
            controls.accelerating = 0
            controls.braking = 1
        }

        if (get('right').active) controls.steering -= 1
        if (get('left').active) controls.steering += 1
        if (controls.steering === 0 && this.inputs.steerAxis !== 0) controls.steering = -this.inputs.steerAxis
        // Braking while steering is the handbrake: the tail swings out (data/drift.ts)
        controls.handbrake = controls.braking > 0 && Math.abs(controls.steering) >= drift.steer

        // Hydraulics: Space lifts all four (jump), digits lift one corner (folio's lowrider)
        const jump = get('jump').active
        const corner = [
            get('hydraulicsFrontRight').active,
            get('hydraulicsFrontLeft').active,
            get('hydraulicsBackRight').active,
            get('hydraulicsBackLeft').active,
        ]
        const lifted: SuspensionState = jump ? 'high' : 'mid'
        controls.suspensions = corner.map((active) => (jump || active ? lifted : 'low'))

        this.fire.gun = get('fireGun').active
        this.fire.rockets = get('fireRockets').active
        this.fire.bombs = get('dropBomb').active
    }
}
