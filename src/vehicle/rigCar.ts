// A whole car from a build, for a split-screen seat: physics, body, tyres, the engine bay, paint and
// the arsenal, bound to the seat's combatant. P1's car is put together part by part by the garage
// (main.ts), where each part can be swapped and previewed; a guest's is built whole from its car's
// saved build, and rebuilt to change it.

import type * as THREE from 'three/webgpu'
import { ArmsVisual } from '../combat/ArmsVisual'
import type { Combatant } from '../combat/Combatant'
import { buildLoadout, buildPaint, type Build } from '../data/build'
import { engineTune, families } from '../data/engines'
import { paintCells } from '../data/paint'
import { shocks, turbos } from '../data/parts'
import { tires } from '../data/tires'
import { vehicles, type VehicleId } from '../data/vehicles'
import { voiceProfile, type VoiceProfile } from '../data/voices'
import type { Physics } from '../physics/Physics'
import { VehiclePhysics } from '../physics/VehiclePhysics'
import { loadArsenal, loadBody, loadEngines, loadTire, loadWeapons } from './assets'
import { Livery } from './Livery'
import { VehicleVisual } from './VehicleVisual'

export interface CarRig {
    car: VehicleId
    vehicle: VehiclePhysics
    visual: VehicleVisual
    voice: VoiceProfile
    /** Off the road: the body out of the world, the model out of the scene. */
    dispose(): void
}

/** Build `car` to `build` at `pose`, and put `combatant` in it. */
export async function rigCar(physics: Physics, scene: THREE.Scene, combatant: Combatant, car: VehicleId, build: Build, pose: { position: THREE.Vector3; yaw: number }): Promise<CarRig> {
    const spec = vehicles[car]
    const [body, tire, library, weapons, carArms] = await Promise.all([loadBody(spec), loadTire(tires[build.tire]), loadEngines(car), loadWeapons(), loadArsenal(car)])

    const vehicle = new VehiclePhysics(physics, spec, tires[build.tire], pose.position)
    vehicle.moveTo(pose.position, pose.yaw)
    const visual = new VehicleVisual(scene, vehicle, { wake: true, player: true }) // a guest's: their own lamps light the road on Medium
    const livery = new Livery(body.object, car) // before setBody: the rig's knuckles leave the body tree
    visual.setBody(body.object)
    visual.setTire(tire.object)

    const turbo = turbos[build.turbo]
    const shock = shocks[build.shocks]
    vehicle.setParts({ engine: engineTune(car, build.engine), turbo, shocks: shock })
    vehicle.setMode('high', true)
    if (library) visual.setParts(library, build.engine, turbo, families[car].cams[build.engine.cams].cover)
    const paint = buildPaint(car, build)
    livery.apply({ ...(paint ? paintCells(car, paint) : {}), ...(shock.coil ? { coil: shock.coil } : {}) })

    combatant.car = car // the hull's size is the car's
    combatant.setLoadout(buildLoadout(build))
    const arms = weapons ? new ArmsVisual(spec, weapons, carArms) : null
    if (arms) visual.root.add(arms.group)
    combatant.bind(vehicle, visual, arms, livery.material)
    combatant.restore()

    return {
        car,
        vehicle,
        visual,
        voice: voiceProfile(car, build.engine, turbo),
        dispose() {
            arms?.dispose()
            visual.dispose()
            vehicle.dispose()
        },
    }
}
