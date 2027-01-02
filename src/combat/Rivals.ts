// The other cars in the fight. On a map they race the lap: a look-ahead point on their own
// lane of the track, throttle eased off for corners, a turbo charge on a long straight, 4L for the
// sand, the mud and steep climbs they see coming, and the usual recoveries (back out when stuck,
// unflip, respawn when lost). They use their weapons the way a
// player would: bursts at whoever the gun has tracked, rockets at a lock, a bomb for whoever
// sits on their bumper. On the proving grid they are parked target dummies.
//
// Each rival is a full car (VehiclePhysics, VehicleVisual, livery, arsenal), so everything the
// player's car can do to them, they can do back.

import * as THREE from 'three/webgpu'
import { clamp } from '../core/maths'
import type { Ticker } from '../core/Ticker'
import { armors, bombs, guns, rockets, type ArmorId, type BombId, type GunId, type RocketId } from '../data/arsenal'
import type { DriveMode } from '../data/drivetrain'
import { buildLoadout, type Build } from '../data/build'
import { engineTune } from '../data/engines'
import { shocks, turboCharges, turbos } from '../data/parts'
import { liveries, paintCells } from '../data/paint'
import { surfaces } from '../data/surfaces'
import { tires } from '../data/tires'
import { vehicles, type VehicleId } from '../data/vehicles'
import type { Physics } from '../physics/Physics'
import { VehiclePhysics, type VehicleControls } from '../physics/VehiclePhysics'
import { COOL_DOWN_SPEED } from '../race/Race'
import { loadArsenal, loadBody, loadTire, loadWeapons } from '../vehicle/assets'
import { Livery } from '../vehicle/Livery'
import { VehicleVisual } from '../vehicle/VehicleVisual'
import type { Track } from '../world/map/Track'
import { ArmsVisual } from './ArmsVisual'
import type { Combat } from './Combat'
import { Combatant } from './Combatant'

export interface RivalCast {
    name: string
    car: VehicleId
    color: string
    gun: GunId
    rockets: RocketId
    bombs: BombId
    armor: ArmorId
    /** Throttle and turbo appetite (1 = flat out wherever it can); a keen driver also shifts sooner. */
    pace: number
}

/** The regulars: one per car, each with its own idea of a fight. */
export const rivalCast: RivalCast[] = [
    { name: 'Sidewinder', car: 'buggy01', color: '#f2b705', gun: 'twin', rockets: 'darts', bombs: 'barrels', armor: 'grilles', pace: 1 },
    { name: 'Dune Baron', car: 'safari02', color: '#35b07a', gun: 'rattler', rockets: 'hornets', bombs: 'pucks', armor: 'plates', pace: 0.95 },
    { name: 'Neon Knife', car: 'wedge03', color: '#e04bd8', gun: 'buzzsaw', rockets: 'darts', bombs: 'cluster', armor: 'bare', pace: 1 },
    { name: 'Big Iron', car: 'trail04', color: '#4a8de0', gun: 'rattler', rockets: 'seekers', bombs: 'barrels', armor: 'juggernaut', pace: 0.92 },
    { name: 'Lamplighter', car: 'hatch05', color: '#ff8a1f', gun: 'rattler', rockets: 'darts', bombs: 'pucks', armor: 'grilles', pace: 0.98 },
    { name: 'Cold Front', car: 'ridge06', color: '#3fd6d0', gun: 'buzzsaw', rockets: 'hornets', bombs: 'cluster', armor: 'plates', pace: 0.94 },
]

/**
 * Who lines up against `player`: the `count` regulars whose cars follow the player's in `order`
 * (wrapping round), so every car meets every other across the line-up. `names` (car ids or rival
 * names, e.g. from `?rivals=hatch05,ridge06`) picks them outright.
 */
export function pickRivals(player: VehicleId, order: readonly VehicleId[], count = 3, names: string[] = []): RivalCast[] {
    if (names.length) {
        const wanted = rivalCast.filter((cast) => names.includes(cast.car) || names.includes(cast.name.toLowerCase()))
        if (wanted.length) return wanted.slice(0, count)
    }
    const start = order.indexOf(player)
    const picked: RivalCast[] = []
    for (let k = 1; k <= order.length && picked.length < count; k++) {
        const car = order[(start + k) % order.length]
        const cast = rivalCast.find((c) => c.car === car && car !== player)
        if (cast) picked.push(cast)
    }
    return picked
}

/**
 * How a rival judges a bend, in speed units: `hold` is the cornering pull per unit of tyre grip
 * (measured at full lock on a pad), `brake` the slowing it counts on, and `smooth` the metres a
 * bend is averaged over (a kink the road's width lets it cut isn't a corner).
 */
const cornering = { hold: 6.5, brake: 7, smooth: 9 }

type Pose = { position: THREE.Vector3; yaw: number }

const inverse = new THREE.Quaternion()
const local = new THREE.Vector3()

export class Rival {
    readonly combatant: Combatant
    readonly controls: VehicleControls = { accelerating: 0, steering: 0, braking: 1, boosting: 0, suspensions: ['low', 'low', 'low', 'low'] }
    vehicle!: VehiclePhysics
    visual!: VehicleVisual
    /** Where it starts (grid slot or dummy spot). */
    home: Pose
    private hint = 0
    private lane = 0
    private laneTarget = 0
    private laneTimer = 0
    private stuck = 0
    private stuckCount = 0
    private reverse = 0
    private flipped = 0
    private lost = 0
    private burst = 0
    /** How long the gun has held its current target (they take a moment to react). */
    private seen = 0
    private lastTarget: Combatant | null = null
    private bombWait = 3
    private rocketWait = 2
    private boostWait = 0
    /** How long the road has asked for the other drive mode, and the wait since the last shift. */
    private shiftWant = 0
    private shiftHold = 0
    /** Track distance last frame, and how far it has driven since its charges were last filled. */
    private lastAt = 0
    private driven = 0
    /** The speed each stretch of track can be flown off and still land on it (Track.flightSpeeds). */
    flight: readonly number[] = []

    /** `build`: what it bought in the cup (src/data/economy.ts); none races its signature kit on stock parts. */
    constructor(
        readonly cast: RivalCast,
        home: Pose,
        readonly build: Build | null = null,
    ) {
        this.home = home
        this.combatant = new Combatant(cast.name, cast.car, false, cast.color)
        this.combatant.setLoadout(build ? buildLoadout(build) : { gun: guns[cast.gun], rockets: rockets[cast.rockets], bombs: bombs[cast.bombs], armor: armors[cast.armor] })
    }

    /** Distance along the track it last knew it was at. */
    distance(track: Track): number {
        return track.samples[this.hint].distance
    }

    place(pose: Pose, track: Track | null): void {
        this.vehicle.moveTo(pose.position, pose.yaw)
        const hit = track?.nearest(pose.position.x, pose.position.z, 40)
        if (hit) {
            this.hint = hit.index
            // It keeps the line it was put down on for a moment: off the grid, its own column, so
            // the field doesn't pile into the middle at the green
            this.lane = this.laneTarget = hit.lateral
            this.laneTimer = 2.5
        }
        if (track) this.lastAt = this.distance(track)
        this.stuck = this.reverse = this.flipped = this.lost = 0
        this.stuckCount = 0
    }

    /** Back on the grid: charges full, 2H, and the run from the grid to the line isn't a lap. */
    resetLap(): void {
        this.vehicle.resetCharges()
        this.vehicle.setMode('high', true)
        this.driven = 0
    }

    /**
     * 4L for sand, mud or a steep climb close ahead, but like a driver who knows the trick: it
     * carries its speed in on 2H and shifts once the car has slowed into 4L's range, so it never
     * brakes itself on the limiter. Back to 2H once firm road lies ahead. When stuck or spinning,
     * it takes the car's own hint. It shifts after a moment's thought (quicker the keener it is)
     * and never flaps.
     */
    private chooseMode(track: Track, index: number, dt: number): void {
        const v = this.vehicle
        const reach = Math.round(clamp(8 + v.speed * 1.6, 10, 30) / track.spacing)
        let rough = false
        for (let k = 0; k <= reach && !rough; k += 2) {
            const sample = track.samples[(index + k) % track.samples.length]
            rough = sample.surface === 'sand' || sample.surface === 'mud' || sample.tangent.y > 0.16
        }
        const slowEnough = v.speed < v.redlineSpeed('low') * 1.15
        const want: DriveMode = (rough && (slowEnough || v.mode === 'low')) || v.advice === 'low' ? 'low' : 'high'
        this.shiftHold -= dt
        this.shiftWant = want !== v.mode ? this.shiftWant + dt : 0
        if (this.shiftWant > 0.15 + (1 - this.cast.pace) * 4 && this.shiftHold <= 0) {
            v.setMode(want)
            this.shiftWant = 0
            this.shiftHold = 1.5
        }
    }

    /** One frame of driving. `holding`: on the grid (or in the paddock): brakes on. */
    drive(track: Track | null, dt: number, holding: boolean): void {
        const c = this.controls
        const v = this.vehicle
        c.boosting = 0
        if (holding || !track || !this.combatant.alive) {
            c.accelerating = 0
            c.steering = 0
            c.braking = 1
            return
        }
        c.braking = 0
        const hit = track.nearestLocal(v.position.x, v.position.z, this.hint, 16)
        this.hint = hit.index
        const sample = track.samples[hit.index]
        // Crossing the line refills the turbo, like the player's lap: only once most of a lap is driven
        let step = sample.distance - this.lastAt
        if (step < -track.length / 2) step += track.length
        if (step > 0 && step < 12) this.driven += step
        if (this.lastAt > track.length - 40 && sample.distance < 40 && this.driven > track.length * 0.7) {
            v.refillCharges()
            this.driven = 0
        }
        this.lastAt = sample.distance
        if (this.reverse <= 0) this.chooseMode(track, hit.index, dt)

        // A lane of its own, drifting now and then
        this.laneTimer -= dt
        if (this.laneTimer <= 0) {
            this.laneTimer = 3 + Math.random() * 4
            this.laneTarget = (Math.random() * 2 - 1) * Math.max(0, sample.width / 2 - 1.8)
        }
        // A kicker coming up: line up on its centre and take the jump square. Off its edge a car
        // flies crooked, or rides a flank down into the verge.
        const kicker = track.kickerSpans.some((span) => {
            const ahead = (span.from - sample.distance + track.length) % track.length
            const inside = (sample.distance - span.from + track.length) % track.length < (span.to - span.from + track.length) % track.length
            return ahead < 45 || inside
        })
        // So is a deck hardly wider than two cars, with nothing beside it (the desk's steel rule)
        const narrow = [0, 12, 24].some((ahead) => track.samples[(hit.index + Math.round(ahead / track.spacing)) % track.samples.length].width < 8)
        if (kicker || narrow) this.laneTarget = 0
        // Nature standing in the trail (?trail islands): pass it on the roomier side
        let avoiding = false
        for (const island of track.islands) {
            const ahead = (island.distance - sample.distance + track.length) % track.length
            if (ahead > 40 && ahead < track.length - 4) continue
            const clear = island.radius + 1.7
            if (Math.abs(this.laneTarget - island.lateral) >= clear) continue
            const edge = sample.width / 2 - 1.2
            const left = island.lateral - clear
            const right = island.lateral + clear
            this.laneTarget = left + edge >= edge - right ? Math.max(-edge, left) : Math.min(edge, right)
            avoiding = true
        }
        this.lane += (this.laneTarget - this.lane) * Math.min(1, dt * (kicker || narrow || avoiding ? 2.5 : 0.6))

        const speed = v.speed
        const look = clamp(6 + speed * 0.5, 6, 24)
        const target = track.poseAt(sample.distance + look, this.lane, 0).position
        inverse.copy(v.quaternion).invert()
        local.copy(target).sub(v.position).applyQuaternion(inverse)
        const angle = Math.atan2(-local.z, local.x) // + = left

        c.steering = clamp(angle * 2.2, -1, 1)
        c.accelerating = this.cast.pace
        // Quick enough for the bend it's in or the one it can still brake for: ease off, then brake
        const over = speed - this.cornerSpeed(track, hit.index, speed)
        if (over > 0) c.accelerating = over > 1 ? 0 : 0.35
        if (Math.abs(angle) > 0.65 && speed > 9) c.accelerating = Math.min(c.accelerating, 0.35)
        if (over > 1.5 || (Math.abs(angle) > 1.1 && speed > 11)) {
            c.accelerating = 0
            c.braking = clamp(over / 6, 0.4, 0.8)
        }
        // Turbo: a few charges a lap, spread over it (one per stretch of lap driven), each on a clear
        // run with the car already rolling; a charge saved past its stretch takes a shorter run. One
        // frame's press lights one (edge-triggered); then a pause before it thinks about another.
        this.boostWait -= dt
        const spent = turboCharges.perLap - v.charges
        const due = Math.ceil((this.driven / track.length + 0.1) * turboCharges.perLap)
        if (spent < due && this.boostWait <= 0 && v.charges > 0 && v.burn <= 0 && speed > 7 && Math.abs(angle) < 0.12) {
            // Saved past its stretch: a shorter run will do; the line in sight: use it or lose it
            const last = this.driven > track.length * 0.85
            const late = last || due - spent > 1
            const run = Math.round((last ? 20 : late ? 30 : 45) / track.spacing)
            let ahead = 0
            for (let k = 0; k < run; k += 2) ahead = Math.max(ahead, Math.abs(track.samples[(hit.index + k) % track.samples.length].curvature))
            if (ahead < (last ? 0.03 : 0.015)) {
                if (Math.random() < this.cast.pace * 0.9) c.boosting = 1
                this.boostWait = 3 + Math.random() * 3
            }
        }

        // Home (it took the flag): a cool-down lap at a cruise, out of the fight, no turbo
        // After the flag: cruise, except on a jump's run-up (too slow and it drops into the gap)
        if (this.combatant.retired && !track.nearGap(sample.distance)) {
            c.boosting = 0
            if (speed > COOL_DOWN_SPEED) {
                c.accelerating = 0
                c.braking = Math.max(c.braking, speed > COOL_DOWN_SPEED * 1.4 ? 0.35 : 0)
            } else c.accelerating = Math.min(c.accelerating, 0.5)
        }

        // Stuck: back out, then try again; give up and respawn if it keeps happening
        if (this.reverse > 0) {
            this.reverse -= dt
            c.accelerating = -1
            c.steering = -c.steering
            c.boosting = 0
        } else if (speed < 1.2 && c.accelerating > 0.3) {
            this.stuck += dt
            if (this.stuck > 1.8) {
                this.stuck = 0
                this.reverse = 1.1
                this.stuckCount++
            }
        } else {
            this.stuck = Math.max(0, this.stuck - dt)
            this.stuckCount = Math.max(0, this.stuckCount - dt * 0.15)
        }

        if (v.upsideDownRatio > 0.5) {
            this.flipped += dt
            if (this.flipped > 1 && this.flipped - dt <= 1) v.unflip()
        } else this.flipped = 0

        // Lost: far off the road, or down a hole under it (a rift it failed to jump), which no
        // amount of driving at the road above will get it out of
        const sunk = v.position.y < sample.position.y - track.sunk
        this.lost = Math.abs(hit.lateral) > sample.width / 2 + 12 || sunk ? this.lost + dt : 0
        if (this.stuckCount >= 3 || this.flipped > 3.5 || this.lost > (sunk ? 2.5 : 6)) this.recover(track)
    }

    /**
     * The speed to carry here: for every bend it could still have to brake for, what its tyres hold
     * there (`cornering`) and every crest that would throw it off the road (`flight`), plus what the brakes take off on the way.
     */
    private cornerSpeed(track: Track, index: number, speed: number): number {
        const { samples, spacing } = track
        const reach = Math.ceil((8 + (speed * speed) / (2 * cornering.brake)) / spacing)
        const window = Math.max(1, Math.round(cornering.smooth / spacing))
        let bend = 0
        for (let k = 0; k < window; k++) bend += samples[(index + k) % samples.length].curvature
        let best = Infinity
        for (let k = 0; k < reach; k++) {
            const at = samples[(index + k) % samples.length]
            const hold = this.vehicle.spec.wheels.frictionSlip * surfaces[at.surface].grip * this.vehicle.tire.grip[at.surface]
            const corner = (cornering.hold * hold) / Math.max(Math.abs(bend / window), 1e-4)
            const fly = this.flight[(index + k) % samples.length] ?? Infinity
            best = Math.min(best, Math.min(corner, fly * fly) + 2 * cornering.brake * k * spacing)
            bend += samples[(index + k + window) % samples.length].curvature - at.curvature
        }
        return Math.sqrt(best)
    }

    /** Back on the road where it was, facing the right way. */
    recover(track: Track | null): void {
        if (!track) return this.place(this.home, null)
        // Past a gap it fell into (a rift under a jump), never back over the hole
        const pose = track.poseAt(track.safeDistance(this.distance(track)), this.lane)
        this.vehicle.physics.clearOfGround(pose.position)
        this.place(pose, track)
    }

    /**
     * Weapons: short bursts at the gun's target once it has held it a moment, a rocket now and
     * then at a lock, a bomb for a tailgater. Deliberately less than a player could do: three of
     * them on one car should hurt, not shred it in seconds.
     */
    fight(dt: number, others: Combatant[]): void {
        const me = this.combatant
        const intent = me.intent
        intent.gun = intent.rockets = intent.bombs = false
        if (!me.alive) return
        const target = me.gun.target
        this.seen = target && target === this.lastTarget ? this.seen + dt : 0
        this.lastTarget = target
        this.burst -= dt
        if (target && this.seen > 0.7 && target.position.distanceTo(me.position) < 36) {
            if (this.burst < -(1.2 + Math.random() * 1.6)) this.burst = 0.4 + Math.random() * 0.5
            intent.gun = this.burst > 0
        }
        this.rocketWait -= dt
        if (me.pods.lock && this.rocketWait <= 0 && me.pods.lockTime > 0.5) {
            intent.rockets = true
            this.rocketWait = 2.5 + Math.random() * 3.5
        }
        this.bombWait -= dt
        if (this.bombWait <= 0) {
            inverse.copy(me.vehicle.quaternion).invert()
            const tailgater = others.some((other) => {
                if (other === me || !other.alive) return false
                local.copy(other.position).sub(me.position).applyQuaternion(inverse)
                return local.x < -2.5 && local.x > -22 && Math.abs(local.z) < 3.5
            })
            if (tailgater) {
                intent.bombs = true
                this.bombWait = 2.5 + Math.random() * 4
            }
        }
    }
}

export class Rivals {
    /** The ones racing. */
    readonly list: Rival[] = []
    /** Every one spawned, racing or sat out, in cast order. */
    private readonly roster: Rival[] = []
    /** How many race and from where (`field`): the rest sit out. Null: all of them, from their own homes. */
    private lineup: { count: number; homes: Pose[] } | null = null
    /** Seconds after the green light before they start shooting (let the pack spread out). */
    private calm = 0
    private readonly flight: readonly number[]

    constructor(
        private readonly physics: Physics,
        private readonly scene: THREE.Scene,
        private readonly combat: Combat,
        private readonly track: Track | null,
        airGravity = 1,
        /** A fall below the track's floor wrecks the car (MapDef.deadly). */
        private readonly deadly = false,
    ) {
        this.flight = track?.flightSpeeds(airGravity) ?? []
    }

    /**
     * Build the rivals at their home poses (async: models load). `builds`: each one's cup build (its
     * vault's tyres, engine, turbo, shocks and arsenal); none, or null for one, races the signature
     * kit on all-terrains and a stock engine.
     */
    async spawn(casts: RivalCast[], homes: Pose[], builds?: (cast: RivalCast) => Build | null): Promise<void> {
        const weapons = await loadWeapons()
        await Promise.all(
            casts.map(async (cast, i) => {
                const spec = vehicles[cast.car]
                const build = builds?.(cast) ?? null
                const tireSpec = tires[build?.tire ?? 'allTerrain']
                const [body, tire, carArms] = await Promise.all([loadBody(spec), loadTire(tireSpec), loadArsenal(cast.car)])
                const rival = new Rival(cast, homes[i], build)
                rival.flight = this.flight
                const vehicle = new VehiclePhysics(this.physics, spec, tireSpec, homes[i].position)
                if (build) vehicle.setParts({ engine: engineTune(cast.car, build.engine), turbo: turbos[build.turbo], shocks: shocks[build.shocks] })
                vehicle.moveTo(homes[i].position, homes[i].yaw)
                const visual = new VehicleVisual(this.scene, vehicle)
                const livery = new Livery(body.object, cast.car)
                const paint = liveries(cast.car)[1] ?? liveries(cast.car)[0]
                livery.apply(paintCells(cast.car, paint))
                visual.setBody(body.object)
                visual.setTire(tire.object)
                const arms = weapons ? new ArmsVisual(spec, weapons, carArms) : null
                if (arms) visual.root.add(arms.group)
                rival.vehicle = vehicle
                rival.visual = visual
                rival.combatant.bind(vehicle, visual, arms, livery.material)
                rival.place(homes[i], this.track)
                this.roster[i] = rival
            }),
        )
        this.applyLineup()
    }

    /**
     * Split screen: `count` of them race, from `homes` (the grid slots behind the players); the rest
     * sit out, their bodies out of the world and out of the fight. The field stays the same size,
     * a player in each place given up.
     */
    field(count: number, homes: Pose[]): void {
        this.lineup = { count, homes }
        this.applyLineup()
    }

    private applyLineup(): void {
        const count = this.lineup?.count ?? this.roster.length
        this.list.length = 0
        this.roster.forEach((rival, i) => {
            if (!rival) return
            const racing = i < count
            rival.vehicle.body.setEnabled(racing)
            rival.visual.root.visible = racing
            if (racing) {
                const home = this.lineup?.homes[i]
                if (home) rival.home = home
                rival.place(rival.home, this.track)
                this.list.push(rival)
                this.combat.add(rival.combatant)
            } else this.combat.remove(rival.combatant)
        })
    }

    find(combatant: Combatant): Rival | undefined {
        return this.list.find((rival) => rival.combatant === combatant)
    }

    /** Back to the start: home poses, brakes on. */
    reset(): void {
        for (const rival of this.list) {
            rival.place(rival.home, this.track)
            rival.resetLap()
        }
    }

    /** After a wreck: where it was on the lap (or its dummy spot). */
    respawn(combatant: Combatant): void {
        this.find(combatant)?.recover(this.track)
    }

    updatePre(ticker: Ticker, holding: boolean, armed: boolean): void {
        this.calm = armed ? this.calm - ticker.delta : 2.5
        for (const rival of this.list) {
            rival.drive(this.track, ticker.delta, holding)
            if (armed && this.track && this.calm <= 0) rival.fight(ticker.delta, this.combat.combatants)
            else rival.combatant.intent.gun = rival.combatant.intent.rockets = rival.combatant.intent.bombs = false
            rival.vehicle.updatePrePhysics(rival.controls, ticker)
        }
    }

    updatePost(ticker: Ticker): void {
        for (const rival of this.list) {
            rival.vehicle.updatePostPhysics(ticker)
            if (rival.vehicle.position.y < (this.track?.floor ?? -20) && !(this.deadly && this.combat.fall(rival.combatant))) rival.recover(this.track)
        }
    }

    updateVisuals(ticker: Ticker): void {
        for (const rival of this.list) rival.visual.update(rival.controls, ticker)
    }
}
