import { Pane } from 'tweakpane'
import { drift } from '../data/drift'
import { driveModes, lug, traction } from '../data/drivetrain'
import { pad } from '../data/pad'
import { surfaceIds } from '../data/surfaces'
import { mix } from '../data/voices'
import type { VehiclePhysics } from '../physics/VehiclePhysics'

/** Live tuning panel, enabled with `?debug`. Bindings mirror folio's debug panel. */
export function createDebugPanel(vehicle: VehiclePhysics): Pane | null {
    if (!new URLSearchParams(location.search).has('debug')) return null

    const pane = new Pane({ title: 'RCNG tuning' })
    const drive = pane.addFolder({ title: 'Drive' })
    const spec = vehicle.spec
    drive.addBinding(spec.drive, 'steeringAmplitude', { min: 0, max: Math.PI * 0.5, step: 0.01 })
    drive.addBinding(spec.drive, 'engineForceAmplitude', { min: 0, max: 1000, step: 1 })
    drive.addBinding(spec.drive, 'boostMultiplier', { min: 1, max: 5, step: 0.01 })
    drive.addBinding(spec.drive, 'topSpeed', { min: 0, max: 20, step: 0.1 })
    drive.addBinding(spec.drive, 'topSpeedBoost', { min: 0, max: 60, step: 0.1 })
    drive.addBinding(spec.drive, 'brakeAmplitude', { min: 0, max: 200, step: 0.1 })
    drive.addBinding(spec.drive, 'coastDrag', { min: 0, max: 2, step: 0.01 })

    // Shared by every car (data/drivetrain.ts): 4L's range, traction and the high-range lug
    const low = pane.addFolder({ title: 'Drive modes', expanded: false })
    low.addBinding(vehicle, 'mode', { readonly: true })
    low.addBinding(driveModes.low, 'ratio', { min: 1, max: 6, step: 0.05 })
    low.addBinding(driveModes.low, 'force', { min: 0.5, max: 3, step: 0.01 })
    low.addBinding(driveModes.low, 'engineBrake', { min: 1, max: 10, step: 0.1 })
    low.addBinding(driveModes.low, 'overRev', { min: 0, max: 2, step: 0.01 })
    low.addBinding(driveModes.low, 'bind', { min: 0, max: 1, step: 0.01 })
    low.addBinding(driveModes.low, 'shift', { min: 0, max: 2, step: 0.05 })
    low.addBinding(traction, 'capacity', { label: 'traction', min: 0.5, max: 6, step: 0.05 })
    low.addBinding(lug, 'floor', { label: 'lug floor', min: 0, max: 1, step: 0.01 })
    low.addBinding(lug, 'share', { label: 'lug share', min: 0.05, max: 1, step: 0.01 })

    const slide = pane.addFolder({ title: 'Drift', expanded: false })
    slide.addBinding(vehicle, 'slide', { readonly: true })
    slide.addBinding(drift, 'peak', { label: 'peak °', min: 1, max: 20, step: 0.5 })
    slide.addBinding(drift, 'full', { label: 'full °', min: 5, max: 45, step: 0.5 })
    slide.addBinding(drift, 'kinetic', { min: 0.2, max: 1, step: 0.01 })
    slide.addBinding(drift, 'power', { min: 0, max: 0.6, step: 0.01 })
    slide.addBinding(drift, 'handbrake', { min: 0, max: 1, step: 0.01 })
    slide.addBinding(drift, 'selfSteer', { label: 'self-steer', min: 0, max: 2, step: 0.05 })
    slide.addBinding(drift, 'lock', { min: 1, max: 2, step: 0.05 })

    const sound = pane.addFolder({ title: 'Sound', expanded: false })
    sound.addBinding(vehicle, 'revs', { readonly: true })
    sound.addBinding(mix, 'engine', { min: 0, max: 4, step: 0.05 })
    sound.addBinding(mix, 'reverb', { min: 0, max: 2, step: 0.05 })
    sound.addBinding(mix, 'garage', { min: 0, max: 1, step: 0.01 })
    sound.addBinding(mix, 'rivals', { min: 0, max: 2, step: 0.01 })
    sound.addBinding(mix, 'hearing', { label: 'hearing m', min: 2, max: 60, step: 1 })
    sound.addBinding(mix, 'doppler', { min: 0, max: 1.5, step: 0.05 })
    sound.addBinding(mix, 'road', { min: 0, max: 0.3, step: 0.005 })
    sound.addBinding(mix, 'gear', { label: '4L whine', min: 0, max: 0.2, step: 0.005 })
    sound.addBinding(mix, 'blower', { min: 0, max: 0.2, step: 0.002 })
    sound.addBinding(mix, 'whistle', { min: 0, max: 0.2, step: 0.002 })

    const controller = pane.addFolder({ title: 'Pad', expanded: false })
    controller.addBinding(pad.steer, 'deadzone', { label: 'steer deadzone', min: 0, max: 0.4, step: 0.01 })
    controller.addBinding(pad.steer, 'curve', { label: 'steer curve', min: 1, max: 3, step: 0.05 })
    controller.addBinding(pad.look, 'yaw', { label: 'look speed', min: 0.5, max: 6, step: 0.1 })
    controller.addBinding(pad.rumble, 'scale', { label: 'rumble', min: 0, max: 2, step: 0.05 })

    const wheels = pane.addFolder({ title: 'Wheels', expanded: false })
    const apply = () => vehicle.applyWheelSettings()
    wheels.addBinding(spec.wheels, 'frictionSlip', { min: 0, max: 3, step: 0.01 })
    wheels.addBinding(spec.wheels, 'sideFrictionStiffness', { min: 0, max: 10, step: 0.01 }).on('change', apply)
    wheels.addBinding(spec.wheels, 'maxSuspensionForce', { min: 0, max: 1000, step: 1 }).on('change', apply)
    wheels.addBinding(spec.wheels, 'suspensionCompression', { min: 0, max: 30, step: 0.01 }).on('change', apply)
    wheels.addBinding(spec.wheels, 'suspensionRelaxation', { min: 0, max: 10, step: 0.01 }).on('change', apply)
    wheels.addBinding(spec.wheels.suspensionHeights, 'low', { label: 'restLow', min: 0, max: 2, step: 0.01 })
    wheels.addBinding(spec.wheels.suspensionStiffness, 'low', { label: 'stiffLow', min: 0, max: 100, step: 0.1 })

    const tire = pane.addFolder({ title: 'Mounted tire', expanded: false })
    const refreshTire = () => {
        tire.children.forEach((child) => child.dispose())
        tire.title = `Tire · ${vehicle.tire.name}`
        tire.addBinding(vehicle.tire, 'lateral', { min: 0, max: 2, step: 0.01 }).on('change', apply)
        for (const surface of surfaceIds) {
            tire.addBinding(vehicle.tire.grip, surface, { label: `grip ${surface}`, min: 0, max: 2, step: 0.01 })
            tire.addBinding(vehicle.tire.flow, surface, { label: `flow ${surface}`, min: 0, max: 2, step: 0.01 })
        }
    }
    refreshTire()
    ;(pane as Pane & { refreshTire?: () => void }).refreshTire = refreshTire
    return pane
}
