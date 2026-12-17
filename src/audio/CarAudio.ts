// The cars' voices (audio/car.worklet.ts, voiced by data/voices.ts): one per car, fed once a frame
// from what the car is doing.
// - The engine is a low hum on the tach's revs, through its gearbox: an upshift dips the throttle
//   as the revs fall to the next gear, a downshift blips it. The throttle is the pedal, so the car
//   revs on the grid with the clutch in. Every engine feeds one shared hall (a convolution reverb).
// - A blower whines with the revs, and a turbo hisses with its boost and sighs as the throttle
//   shuts. 4L's straight-cut gears whine with road speed. The tyres rumble on the ground under them.
// - The player's car sits in the middle, idling on the deck in the paddock, and blips when a part
//   is fitted. Rivals come from where they are: quieter with distance, from their side, and bent
//   in pitch as they pass. Split screen shares the speakers: every player's car sits in the middle
//   (a little quieter each, so two or four don't roar), and a rival is heard from the nearest one.

import * as THREE from 'three/webgpu'
import type { Sfx } from '../combat/Sfx'
import { mix, roadVoices, type VoiceProfile, type VoiceState } from '../data/voices'
import type { SurfaceId } from '../data/surfaces'
import type { VehicleControls, VehiclePhysics } from '../physics/VehiclePhysics'
import { rpmOf } from '../ui/hud/signals'
import { hall } from './hall'
import workletUrl from './car.worklet?worker&url'

export interface CarSound {
    vehicle: VehiclePhysics
    controls: VehicleControls
    profile: VoiceProfile
    /** The player's: centred, full volume, with the tyres. */
    player: boolean
}

interface Voice {
    node: AudioWorkletNode
    profile: VoiceProfile | null
    state: VoiceState
    /** Last frame's pedal (the blow-off). */
    pedal: number
    blowWait: number
    /** Seconds the car has had no wheel down (a player's: the landing's thump). */
    air: number
}

const SPEED_OF_SOUND = 343
const toCar = new THREE.Vector3()
const closing = new THREE.Vector3()

export class CarAudio {
    private loading: Promise<void> | null = null
    private ready = false
    private readonly voices = new Map<VehiclePhysics, Voice>()
    /** The engines' shared hall: the voices send into it, its return goes to the master. */
    private hall: { input: ConvolverNode; send: GainNode } | null = null
    /** Seconds since the last blip (a part fitted on the deck). */
    private blipAge = Infinity

    constructor(private readonly sfx: Sfx) {}

    /** A blip of the throttle: a new part fitted on the deck. */
    blip(): void {
        this.blipAge = 0
    }

    /**
     * Once a frame. `listeners`: the players' cars (a rival is heard from the nearest); `right`:
     * the camera's right, for which side a rival is on; `driving`: on the road (rivals and tyres
     * are heard, the paddock idle is not).
     */
    update(cars: CarSound[], listeners: VehiclePhysics[], right: THREE.Vector3, driving: boolean, dt: number): void {
        const bus = this.sfx.bus
        if (!bus) return
        if (!this.loading) {
            this.loading = bus.context.audioWorklet
                .addModule(workletUrl)
                .then(() => void (this.ready = true))
                .catch((error) => console.warn('Car voices unavailable:', error))
        }
        if (!this.ready) return
        this.blipAge += dt
        if (!this.hall) {
            const input = bus.context.createConvolver()
            input.buffer = hall(bus.context)
            const send = bus.context.createGain()
            input.connect(send).connect(bus.master)
            this.hall = { input, send }
        }
        this.hall.send.gain.setTargetAtTime(mix.reverb, bus.context.currentTime, 0.05)

        // Each player's engine a little quieter in split screen: together about as loud as one
        const share = 1 / Math.sqrt(Math.max(1, cars.filter((car) => car.player).length))
        for (const car of cars) {
            const voice = this.voices.get(car.vehicle) ?? this.add(car, bus)
            if (voice.profile !== car.profile) {
                voice.profile = car.profile
                voice.node.port.postMessage({ voice: car.profile })
            }
            this.voice(car, voice, nearest(car.vehicle, listeners), right, driving, share, dt)
            voice.node.port.postMessage({ state: voice.state })
        }

        // Cars gone (a swapped player car, rivals sent home): stop their voices
        for (const [vehicle, voice] of this.voices) {
            if (cars.some((car) => car.vehicle === vehicle)) continue
            voice.node.port.postMessage({ stop: true })
            voice.node.disconnect()
            this.voices.delete(vehicle)
        }
    }

    private add(car: CarSound, bus: { context: AudioContext; master: GainNode }): Voice {
        const node = new AudioWorkletNode(bus.context, 'car-voice', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] })
        node.connect(bus.master, 0)
        if (this.hall) node.connect(this.hall.input, 1)
        const voice: Voice = {
            node,
            profile: null,
            state: { revs: 0.12, bend: 1, load: 0, whines: [0, 0, 0, 0, 0, 0], road: 0, roadTone: 300, grit: 0, gain: 0, pan: 0, hold: 0.25 },
            pedal: 0,
            blowWait: 0,
            air: 0,
        }
        this.voices.set(car.vehicle, voice)
        return voice
    }

    private voice(car: CarSound, voice: Voice, listener: VehiclePhysics | null, right: THREE.Vector3, driving: boolean, share: number, dt: number): void {
        const { vehicle, profile } = car
        const state = voice.state
        const pedal = vehicle.disabled ? 0 : Math.min(1, Math.abs(car.controls.accelerating))
        let revs = vehicle.revs
        let load = pedal
        // A gear change: the throttle dips through an upshift, a downshift blips to match the revs
        if (vehicle.gearShift > 0 && !vehicle.disabled) load = vehicle.gearDown ? Math.max(load, 0.5) : Math.min(load, 0.08)

        // A blip on the deck: throttle snapped open, then shut, the revs falling back
        if (car.player && this.blipAge < 1.5) {
            const t = this.blipAge
            revs = Math.max(revs, 0.12 + 0.5 * (t < 0.12 ? t / 0.12 : Math.exp(-(t - 0.12) / 0.22)))
            load = Math.max(load, t < 0.12 ? 1 : 0)
        }

        // Where a rival is: how near, which side, how fast it closes (Doppler)
        let near = 1
        let pan = 0
        let bend = 1
        if (!car.player && listener) {
            toCar.subVectors(vehicle.position, listener.position)
            const distance = toCar.length()
            near = driving ? mix.rivals / (1 + (distance / mix.hearing) ** 2) : 0
            if (distance > 0.01) {
                toCar.divideScalar(distance)
                pan = THREE.MathUtils.clamp(toCar.dot(right), -1, 1) * 0.85
                const step = Math.max(dt, 1e-3)
                closing.subVectors(listener.velocity, vehicle.velocity).divideScalar(step) // m/s, real time
                bend = THREE.MathUtils.clamp(1 / (1 - (mix.doppler * closing.dot(toCar)) / SPEED_OF_SOUND), 0.8, 1.25)
            }
        }

        const rpm = vehicle.disabled ? 0 : rpmOf(revs, profile.redline) * bend
        const boost = vehicle.boostLevel
        state.revs = revs
        state.bend = bend
        state.load = load
        state.gain = vehicle.disabled ? 0 : mix.engine * (car.player ? (driving ? share : mix.garage) : near)
        state.pan = pan

        // Whines: 4L's gears with road speed, the blower with the revs, the turbo with its boost
        const w = state.whines
        w[0] = vehicle.speed * mix.gearPitch * bend
        w[1] = vehicle.mode === 'low' && !vehicle.disabled ? mix.gear * Math.min(1, vehicle.speed / 1.5) * (0.35 + 0.65 * load) * near : 0
        w[2] = rpm * 0.2
        w[3] = profile.blower ? mix.blower * profile.blower * (0.3 + 0.7 * load) * (0.6 + 0.4 * boost) * near : 0
        w[4] = (900 + 2200 * boost) * bend
        w[5] = mix.whistle * profile.whistle * boost * (0.3 + 0.7 * load) * near

        // The blow-off valve, as the throttle shuts on boost (the anti-lag bangs instead)
        voice.blowWait -= dt
        if (profile.whistle && !profile.antilag && voice.pedal > 0.5 && pedal < 0.1 && boost > 0.4 && voice.blowWait <= 0) {
            this.sfx.blowOff(car.player ? 1 : near)
            voice.blowWait = 0.6
        }
        voice.pedal = pedal

        // The tyres: the player's only, on the ground most of its wheels are on
        state.road = 0
        state.grit = 0
        if (car.player && driving) {
            const grounded = vehicle.wheels.filter((wheel) => wheel.inContact)
            if (grounded.length) {
                const ground = mostly(grounded.map((wheel) => wheel.surface))
                const road = roadVoices[ground]
                state.road = mix.road * road.gain * share * Math.min(1, vehicle.speed / 10) * (grounded.length / vehicle.wheels.length)
                state.roadTone = road.tone
                state.grit = road.grit * Math.min(1, vehicle.speed / 8)
            }
            // Landing a jump
            if (vehicle.wheelsInContact === 0) voice.air += dt
            else {
                if (voice.air > 0.35) this.sfx.land(Math.min(1, (voice.air - 0.25) / 1))
                voice.air = 0
            }
        }
    }
}

/** The listener nearest a car (null: none). */
function nearest(vehicle: VehiclePhysics, listeners: VehiclePhysics[]): VehiclePhysics | null {
    let best: VehiclePhysics | null = null
    let distance = Infinity
    for (const listener of listeners) {
        const d = listener.position.distanceToSquared(vehicle.position)
        if (d < distance) [best, distance] = [listener, d]
    }
    return best
}

/** The surface most of these wheels are on. */
function mostly(list: SurfaceId[]): SurfaceId {
    let best = list[0]
    let count = 0
    for (const surface of list) {
        const n = list.filter((other) => other === surface).length
        if (n > count) [best, count] = [surface, n]
    }
    return best
}
