// Racing little wars: the weapons, what they fire, and what happens to whoever is hit.
//
//   gun      hold to fire: rounds owed at the gun's rate, a magazine and a reload; the swivel
//            tracks the best target inside its arc and the rounds lead it a little. Rounds are
//            swept rays each step (fast, never tunnel), drawn as tracers.
//   rockets  hold to fire tube after tube (refire), each tube rearms on its own. Homing rounds
//            turn toward the lock taken when they left; all of them have a proximity fuse.
//   bombs    tap to drop: a real body (Rapier) that tumbles and rolls, only meets the ground
//            (cars pass through; it decides when it goes off), arms, then waits for a car or its fuse.
//   blasts   folio-2025's explosion (Bruno Simon, MIT; see THIRD_PARTY_NOTICES.md): every car
//            inside the radius is thrown out and up — direction (dx, 0, dz) at half length plus
//            straight up, normalised, scaled by a linear fall-off from 1 m to the edge, the blast's
//            throw and the car's mass — and hurt by the same fall-off. Bombs inside go off too.
//   hull     armour shrugs off its share of every hit; at zero the car is wrecked: it burns dark
//            for a few seconds, then comes back where it was (shielded, blinking, full).
//   rams     a hard knock between two cars hurts the one that was hit most; a ram nose doubles it.
//
// Times (rates, reloads, fuses) are real seconds; flight (speeds, ranges) runs on the physics
// clock, the ticker's 2× time scale, like the cars.

import * as THREE from 'three/webgpu'
import { clamp, damp, remapClamp } from '../core/maths'
import { Emitter } from '../core/Emitter'
import type { BombKind } from '../data/arsenal'
import { BOMB_GROUPS, type Physics, type RigidBody } from '../physics/Physics'
import type { FollowCamera } from '../render/FollowCamera'
import { extras } from '../vehicle/assets'
import { Combatant, SHIELD_TIME, WRECK_TIME } from './Combatant'
import { Fx, type Tracer } from './Fx'
import { Sfx } from './Sfx'
import type * as RapierModule from '@dimforge/rapier3d'

export type CombatEvents = {
    /** `amount` is after armour. */
    hit: [target: Combatant, by: Combatant | null, amount: number]
    wreck: [victim: Combatant, by: Combatant | null]
    respawn: [combatant: Combatant]
    /** A player's view shook by `amount` (0..1): main.ts rumbles that seat's pad with it. */
    jolt: [amount: number, combatant: Combatant]
    /** A rocket leaves (homing on `target`, if it has a lock), or a bomb drops. */
    fire: [by: Combatant, slot: 'rockets' | 'bombs', target: Combatant | null]
    /** Homing pods held a lock long enough to call it (the HUD's lock marker closes then too). */
    lock: [by: Combatant, target: Combatant]
    /** A rocket locked on `target` went off without touching it. */
    miss: [target: Combatant, by: Combatant]
}

/** Seconds a homing lock is held before it's called a lock (as the HUD shows it). */
const LOCKED = 0.3

/** A player at the screen: their car, and their camera (it shakes with what hits them; the fight is heard from it). */
export interface CombatView {
    combatant: Combatant
    camera: FollowCamera
}

interface Bullet extends Tracer {
    speed: number
    /** Metres of range left. */
    left: number
    owner: Combatant
    damage: number
}

interface Rocket {
    mesh: THREE.Object3D
    position: THREE.Vector3
    direction: THREE.Vector3
    speed: number
    age: number
    life: number
    owner: Combatant
    target: Combatant | null
    homing: number
    damage: number
    blastDamage: number
    blast: number
    throw: number
}

interface Bomb {
    kind: BombKind | 'bomblet'
    body: RigidBody
    mesh: THREE.Object3D
    light: THREE.Object3D | null
    glow: THREE.Sprite
    /** Mesh-local fuse tip (barrels sputter there). */
    fuse: THREE.Vector3 | null
    owner: Combatant
    age: number
    armed: boolean
    done: boolean
    arm: number
    trigger: number
    timer: number
    damage: number
    blast: number
    throw: number
    bomblets: number
}

interface Blast {
    damage: number
    radius: number
    throw: number
    owner: Combatant | null
    /** Hit square-on (a rocket strike): takes `directDamage` on top. */
    direct?: Combatant | null
    directDamage?: number
    /** Fireball radius. */
    size: number
}

const UP = new THREE.Vector3(0, 1, 0)
const X = new THREE.Vector3(1, 0, 0)
const position = new THREE.Vector3()
const forward = new THREE.Vector3()
const aim = new THREE.Vector3()
const local = new THREE.Vector3()
const offset = new THREE.Vector3()
const inverse = new THREE.Quaternion()
const turn = new THREE.Quaternion()
const linvel = new THREE.Vector3()

/** Max live dropped bombs: the oldest fizzles out past this. */
const MAX_BOMBS = 32
/** Contact force (Rapier units) a car-on-car knock must pass to hurt, and hull per unit above it. */
const RAM_FORCE = 140
const RAM_DAMAGE = 0.035

const lightGeometry = new THREE.SphereGeometry(0.08, 8, 6)
/** Brighter than white in red, so the look's bloom picks it up. */
const bombRed = new THREE.Color('#ff2a14').multiplyScalar(2.2)
const lightMaterial = new THREE.MeshBasicMaterial({ color: bombRed })
/** A soft red round of light about a bomb. Drawn over, not added: added light is lost on pale sand. */
const glowMaterial = new THREE.SpriteMaterial({ color: '#ff2a14', map: glowTexture(), transparent: true, opacity: 0.8, depthWrite: false, fog: false })
/** The glow's width at full blink (m). */
const GLOW_SIZE: Record<Bomb['kind'], number> = { puck: 2.8, barrel: 3, cluster: 3, bomblet: 1.8 }

export class Combat {
    readonly combatants: Combatant[] = []
    readonly events = new Emitter<CombatEvents>()
    readonly fx: Fx
    readonly sfx = new Sfx()
    /** Weapons fire (drive mode, lights green). Timers, flight and bombs run regardless. */
    active = false
    /** Called when a wreck's time is up: put the car back on the road. */
    respawner: (combatant: Combatant) => void = () => {}
    /** The players' views, one per seat. */
    views: CombatView[] = []

    private weapons: THREE.Object3D | null = null
    private readonly bullets: Bullet[] = []
    private readonly spare: Bullet[] = []
    private readonly rockets: Rocket[] = []
    private readonly bombs: Bomb[] = []
    private readonly timers: { at: number; run: () => void }[] = []
    private readonly byBody = new Map<number, Combatant>()
    private readonly bombByBody = new Map<number, Bomb>()
    private readonly rams = new Map<string, number>()
    private readonly ray: RapierModule.Ray
    private clock = 0

    constructor(
        private readonly physics: Physics,
        private readonly scene: THREE.Scene,
        /** ?peace: the arsenal stays bolted on but never fires. */
        readonly peaceful = false,
    ) {
        this.fx = new Fx(scene)
        this.fx.tracers = this.bullets
        // One bomb's glow, never shown, so its shader is there before the first is dropped (Stage.warm)
        const glow = new THREE.Sprite(glowMaterial)
        glow.visible = false
        scene.add(glow)
        this.ray = new physics.rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })
    }

    setLibrary(weapons: THREE.Object3D | null): void {
        this.weapons = weapons
    }

    add(combatant: Combatant): void {
        if (!this.combatants.includes(combatant)) this.combatants.push(combatant)
    }

    /** Out of the fight (a rival benched for a player's car). */
    remove(combatant: Combatant): void {
        const index = this.combatants.indexOf(combatant)
        if (index >= 0) this.combatants.splice(index, 1)
    }

    /** Everything back to the start: no rounds in the air, no bombs down, every car whole. */
    reset(): void {
        for (const rocket of this.rockets) rocket.mesh.removeFromParent()
        this.rockets.length = 0
        for (const bomb of this.bombs) this.removeBomb(bomb)
        this.bombs.length = 0
        this.spare.push(...this.bullets)
        this.bullets.length = 0
        this.timers.length = 0
        this.fx.clear()
        for (const c of this.combatants) {
            c.restore()
            c.shield = 0
            c.retired = false
            if (c.vehicle) c.vehicle.disabled = false
            c.paint?.color.setScalar(1)
            c.visual?.blink(true)
        }
    }

    // ------------------------------------------------------------------ frame

    /** After the physics step (queries see this frame's world). `dt` real seconds, `dts` physics. */
    update(dt: number, dts: number): void {
        this.clock += dt
        this.byBody.clear()
        for (const c of this.combatants) if (c.vehicle) this.byBody.set(c.vehicle.body.handle, c)
        this.bombByBody.clear()
        for (const bomb of this.bombs) this.bombByBody.set(bomb.body.handle, bomb)

        this.physics.drainContactForces((a, b, force) => this.ram(a, b, force))

        for (const c of this.combatants) {
            if (!c.vehicle) continue
            c.hurt = Math.max(0, c.hurt - dt * 2.5)
            c.shield = Math.max(0, c.shield - dt)
            if (!c.alive) {
                c.wrecked -= dt
                if (Math.random() < dt * 22) this.fx.wreckSmoke(position.copy(c.position).addScaledVector(c.vehicle.upward, 0.6))
                if (c.wrecked <= 0) this.respawn(c)
            }
            this.kickUp(c, dt)
            this.target(c, dt)
            const armed = this.active && !this.peaceful && c.alive && !c.retired
            this.runGun(c, dt, armed)
            this.runRockets(c, dt, armed)
            this.runBombs(c, dt, armed)
        }

        this.flyBullets(dts)
        this.flyRockets(dts)
        this.tickBombs(dt)
        for (let i = this.timers.length - 1; i >= 0; i--) {
            if (this.timers[i].at > this.clock) continue
            const timer = this.timers.splice(i, 1)[0]
            timer.run()
        }
        this.fx.update(dt)
    }

    /** Sliding rear tyres throw up the ground (data/drift.ts), more the further the tail is out. */
    private kickUp(c: Combatant, dt: number): void {
        const vehicle = c.vehicle!
        if (vehicle.slide < 0.25 || vehicle.speed < 1.5) return
        const linvel = vehicle.body.linvel()
        local.set(linvel.x, linvel.y, linvel.z)
        for (const wheel of vehicle.wheels.slice(2)) {
            if (wheel.inContact && Math.random() < dt * 30 * vehicle.slide) this.fx.dust(wheel.contactPoint, local, wheel.surface)
        }
    }

    /** After the cars' visuals: the arsenal's moving parts follow the weapons' state. */
    updateVisuals(dt: number): void {
        for (const c of this.combatants) {
            if (!c.visual) continue
            c.arms?.aim(c.gun.yaw)
            c.arms?.spin(c.gun.spin * dt * 48)
            c.arms?.update(dt)
            c.visual.blink(c.shield <= 0 || (this.clock * 9) % 1 < 0.62)
        }
    }

    // ------------------------------------------------------------------ targeting

    /** Enemies a car can shoot at: alive, not shielded, still racing, not itself. */
    private enemies(of: Combatant): Combatant[] {
        return this.combatants.filter((c) => c !== of && c.vehicle && c.alive && c.shield <= 0 && !c.retired)
    }

    /**
     * The gun's target: the enemy nearest dead ahead inside its arc and range (seen from the
     * swivel, in the car's frame); the rockets' lock: the same inside the pods' lock cone.
     */
    private target(c: Combatant, dt: number): void {
        const { gun, rockets } = c.loadout
        const v = c.vehicle
        inverse.copy(v.quaternion).invert()
        let gunBest: Combatant | null = null
        let gunScore = Infinity
        let gunYaw = 0
        let lockBest: Combatant | null = null
        let lockScore = Infinity
        const lockCone = THREE.MathUtils.degToRad(rockets.homing > 0 ? rockets.lock : 5)
        for (const enemy of c.alive ? this.enemies(c) : []) {
            local.copy(enemy.position).sub(v.position).applyQuaternion(inverse)
            const distance = local.length()
            if (distance < 1.5) continue
            const yaw = Math.atan2(-local.z, local.x)
            const pitch = Math.atan2(local.y, Math.hypot(local.x, local.z))
            if (Math.abs(pitch) > 0.45) continue
            const score = Math.abs(yaw) * 30 + distance
            if (distance < gun.range && Math.abs(yaw) < THREE.MathUtils.degToRad(gun.arc) && score < gunScore) {
                gunBest = enemy
                gunScore = score
                gunYaw = yaw
            }
            if (distance < rockets.range * 0.85 && Math.abs(yaw) < lockCone && score < lockScore) {
                lockBest = enemy
                lockScore = score
            }
        }
        c.gun.target = gunBest
        c.gun.yaw += ((gunBest ? gunYaw : 0) - c.gun.yaw) * damp(gunBest ? 14 : 5, dt)
        const held = c.pods.lockTime
        c.pods.lockTime = lockBest && lockBest === c.pods.lock ? c.pods.lockTime + dt : 0
        c.pods.lock = lockBest
        if (lockBest && rockets.homing > 0 && held <= LOCKED && c.pods.lockTime > LOCKED) this.events.emit('lock', c, lockBest)
    }

    // ------------------------------------------------------------------ gun

    private runGun(c: Combatant, dt: number, armed: boolean): void {
        const spec = c.loadout.gun
        const g = c.gun
        if (g.reload > 0) {
            g.reload -= dt
            if (g.reload <= 0) {
                g.reload = 0
                g.ammo = spec.magazine
            }
        }
        const pulling = armed && c.intent.gun
        g.spin = spec.spinUp > 0 ? clamp(g.spin + (pulling ? dt / spec.spinUp : -dt / (spec.spinUp * 3)), 0, 1) : pulling ? 1 : 0
        const was = g.firing
        g.firing = pulling && g.reload === 0 && g.spin >= 1 && g.ammo > 0
        if (!g.firing) {
            g.owed = 0
            return
        }
        g.owed = was ? g.owed + dt * spec.rate : Math.max(1, g.owed)
        while (g.owed >= 1 && g.ammo > 0) {
            this.fireRound(c)
            g.owed -= 1
            g.ammo--
        }
        if (g.ammo <= 0) {
            g.reload = spec.reload
            g.owed = 0
            if (c.isPlayer) this.sfx.dry()
        }
    }

    private fireRound(c: Combatant): void {
        const spec = c.loadout.gun
        const g = c.gun
        const v = c.vehicle
        const barrel = g.barrel++
        if (!c.arms?.muzzleWorld(barrel, position, forward)) {
            position.copy(v.position).addScaledVector(v.upward, 1)
            forward.copy(v.forward)
        }
        // Lead the target a little; keep to where the gun is pointing if the lead swings too far
        aim.copy(forward)
        if (g.target) {
            const target = g.target
            const distance = target.position.distanceTo(position)
            const tv = target.vehicle.body.linvel()
            offset.set(tv.x, tv.y, tv.z).multiplyScalar(distance / spec.speed)
            aim.copy(target.position).addScaledVector(target.vehicle.upward, 0.25).add(offset).sub(position).normalize()
            if (aim.dot(forward) < 0.94) aim.copy(forward)
        }
        scatter(aim, THREE.MathUtils.degToRad(spec.spread) * (c.isPlayer ? 1 : 2.4)) // rivals are rougher shots
        const body = v.body.linvel()
        linvel.set(body.x, body.y, body.z)
        const velocity = aim.multiplyScalar(spec.speed).add(linvel)
        const bullet = this.spare.pop() ?? { position: new THREE.Vector3(), direction: new THREE.Vector3(), tracer: 0, speed: 0, left: 0, owner: c, damage: 0 }
        bullet.position.copy(position)
        bullet.speed = velocity.length()
        bullet.direction.copy(velocity).divideScalar(bullet.speed)
        bullet.tracer = 0
        bullet.left = spec.range
        bullet.owner = c
        bullet.damage = spec.damage
        this.bullets.push(bullet)

        c.arms?.flash(barrel)
        this.fx.whiff(position, linvel.multiplyScalar(0.8))
        if (c.arms?.ejectWorld(position, offset)) this.fx.casing(position, offset.multiplyScalar(2.2).add(linvel))
        this.sfx.shot(spec.id, this.near(position))
        if (c.isPlayer) this.jolt(c, 0.035)
    }

    private flyBullets(dts: number): void {
        const world = this.physics.world
        for (let i = this.bullets.length - 1; i >= 0; i--) {
            const b = this.bullets[i]
            const step = Math.min(b.speed * dts, b.left)
            this.ray.origin = b.position
            this.ray.dir = b.direction
            const hit = world.castRayAndGetNormal(this.ray, step, true, undefined, undefined, undefined, b.owner.vehicle.body)
            if (hit) {
                position.copy(b.position).addScaledVector(b.direction, hit.timeOfImpact)
                const parent = hit.collider.parent()
                const target = parent ? this.byBody.get(parent.handle) : undefined
                const bomb = parent ? this.bombByBody.get(parent.handle) : undefined
                if (target) {
                    this.hurt(target, b.damage, b.owner)
                    this.fx.impact(position, local.copy(b.direction).negate(), true)
                    if (b.owner.isPlayer && target !== b.owner) this.sfx.hit()
                } else if (bomb) {
                    this.detonate(bomb)
                } else {
                    this.fx.impact(position, local.set(hit.normal.x, hit.normal.y, hit.normal.z), false)
                }
                this.spare.push(this.bullets.splice(i, 1)[0])
                continue
            }
            b.position.addScaledVector(b.direction, step)
            b.left -= step
            // A streak at least one frame of travel long (rounds cover ~5 m a frame), so it reads as a line
            b.tracer = Math.min(b.tracer + step, Math.max(3.2, step * 1.5))
            if (b.left <= 0) this.spare.push(this.bullets.splice(i, 1)[0])
        }
    }

    // ------------------------------------------------------------------ rockets

    private runRockets(c: Combatant, dt: number, armed: boolean): void {
        const spec = c.loadout.rockets
        const pods = c.pods
        pods.cooldown = Math.max(0, pods.cooldown - dt)
        const empty = pods.filled.indexOf(false)
        if (empty >= 0) {
            pods.rearm += dt
            if (pods.rearm >= spec.rearm) {
                pods.rearm = 0
                // Reload in firing order, so the next round out is the oldest one back in
                for (let k = 0; k < pods.filled.length; k++) {
                    const tube = (pods.next + k) % pods.filled.length
                    if (!pods.filled[tube]) {
                        pods.filled[tube] = true
                        break
                    }
                }
                c.arms?.setLoaded(pods.filled)
            }
        } else pods.rearm = 0
        if (!armed || !c.intent.rockets || pods.cooldown > 0) return
        for (let k = 0; k < pods.filled.length; k++) {
            const tube = (pods.next + k) % pods.filled.length
            if (!pods.filled[tube]) continue
            pods.filled[tube] = false
            pods.next = (tube + 1) % pods.filled.length
            pods.cooldown = spec.refire
            c.arms?.setLoaded(pods.filled)
            this.launch(c, tube)
            return
        }
        pods.cooldown = 0.25
        if (c.isPlayer) this.sfx.dry()
    }

    private launch(c: Combatant, tube: number): void {
        const spec = c.loadout.rockets
        const v = c.vehicle
        if (!c.arms?.tubeWorld(tube, position, forward)) {
            position.copy(v.position).addScaledVector(v.upward, 0.8)
            forward.copy(v.forward)
        }
        const mesh = this.weapons?.getObjectByName(spec.round)?.clone(true) ?? fallbackRound()
        mesh.position.copy(position)
        mesh.quaternion.setFromUnitVectors(X, forward)
        this.scene.add(mesh)
        const body = v.body.linvel()
        linvel.set(body.x, body.y, body.z)
        const velocity = forward.clone().multiplyScalar(spec.speed).add(linvel)
        const speed = velocity.length()
        this.rockets.push({
            mesh,
            position: position.clone(),
            direction: velocity.divideScalar(speed),
            speed,
            age: 0,
            life: spec.range / spec.speed,
            owner: c,
            target: spec.homing > 0 ? c.pods.lock : null,
            homing: spec.homing,
            damage: spec.damage,
            blastDamage: spec.blastDamage,
            blast: spec.blast,
            throw: spec.throw,
        })
        for (let i = 0; i < 5; i++) this.fx.exhaust(position, local.copy(forward).multiplyScalar(-3 - Math.random() * 3).add(linvel), true)
        this.sfx.rocket(this.near(position))
        if (c.isPlayer) this.jolt(c, 0.12)
        this.events.emit('fire', c, 'rockets', spec.homing > 0 ? c.pods.lock : null)
    }

    private flyRockets(dts: number): void {
        const world = this.physics.world
        for (let i = this.rockets.length - 1; i >= 0; i--) {
            const r = this.rockets[i]
            r.age += dts
            // Home: turn toward the lock (with a little lead), at most `homing` rad per physics second
            if (r.target && r.homing > 0 && r.age > 0.12) {
                if (!r.target.alive || r.target.retired) r.target = null
                else {
                    const tv = r.target.vehicle.body.linvel()
                    aim.copy(r.target.position).addScaledVector(r.target.vehicle.upward, 0.35)
                    aim.add(offset.set(tv.x, tv.y, tv.z).multiplyScalar(Math.min(0.6, aim.distanceTo(r.position) / r.speed)))
                    aim.sub(r.position).normalize()
                    const angle = r.direction.angleTo(aim)
                    if (angle > 1e-4) {
                        local.crossVectors(r.direction, aim).normalize()
                        turn.setFromAxisAngle(local, Math.min(angle, r.homing * dts))
                        r.direction.applyQuaternion(turn).normalize()
                    }
                }
            }
            const step = r.speed * dts
            this.ray.origin = r.position
            this.ray.dir = r.direction
            const hit = world.castRay(this.ray, step, true, undefined, undefined, undefined, r.owner.vehicle.body)
            if (hit) {
                position.copy(r.position).addScaledVector(r.direction, Math.max(0, hit.timeOfImpact - 0.1))
                const parent = hit.collider.parent()
                const bomb = parent ? this.bombByBody.get(parent.handle) : undefined
                if (bomb) this.detonate(bomb)
                this.burst(r, position, parent ? (this.byBody.get(parent.handle) ?? null) : null)
                this.rockets.splice(i, 1)
                continue
            }
            r.position.addScaledVector(r.direction, step)
            // Proximity fuse: a near miss still goes off beside the car
            const close = this.combatants.find((c) => c !== r.owner && c.vehicle && c.alive && !c.retired && c.position.distanceToSquared(r.position) < 1.6)
            if (close || r.age >= r.life) {
                this.burst(r, r.position, close ?? null)
                this.rockets.splice(i, 1)
                continue
            }
            r.mesh.position.copy(r.position)
            r.mesh.quaternion.setFromUnitVectors(X, r.direction)
            const tail = position.copy(r.position).addScaledVector(r.direction, -0.32)
            this.fx.exhaust(tail, local.copy(r.direction).multiplyScalar(-4), Math.random() < 0.7)
        }
    }

    private burst(r: Rocket, at: THREE.Vector3, direct: Combatant | null): void {
        r.mesh.removeFromParent()
        // Homing on a car that's still about, and gone off out of its blast's reach: a miss
        const aim = r.target
        if (aim && aim !== direct && aim.alive && !aim.retired && aim.position.distanceTo(at) > r.blast) this.events.emit('miss', aim, r.owner)
        const airborne = r.age >= r.life && !direct
        this.explode(at, {
            damage: r.blastDamage * (airborne ? 0.6 : 1),
            radius: r.blast,
            throw: r.throw,
            owner: r.owner,
            direct,
            directDamage: r.damage,
            size: r.blast * (airborne ? 0.32 : 0.45),
        })
    }

    // ------------------------------------------------------------------ bombs

    private runBombs(c: Combatant, dt: number, armed: boolean): void {
        const spec = c.loadout.bombs
        const d = c.dropper
        d.cooldown = Math.max(0, d.cooldown - dt)
        if (d.loaded < spec.ammo) {
            d.rearm += dt
            if (d.rearm >= spec.rearm) {
                d.rearm = 0
                d.loaded++
            }
        } else d.rearm = 0
        const pressed = c.intent.bombs && !d.held
        d.held = c.intent.bombs
        if (!armed || !pressed || d.cooldown > 0) return
        if (d.loaded <= 0) {
            if (c.isPlayer) this.sfx.dry()
            return
        }
        d.loaded--
        d.cooldown = 0.35
        this.drop(c)
    }

    private drop(c: Combatant): void {
        const spec = c.loadout.bombs
        const v = c.vehicle
        const exit = v.spec.arms?.bombs ?? [-2, 0.2, 0]
        position.set(exit[0] - 0.25, exit[1], exit[2]).applyQuaternion(v.quaternion).add(v.position)
        const body = v.body.linvel()
        linvel.set(body.x, body.y, body.z).multiplyScalar(spec.kind === 'barrel' ? 0.55 : 0.4).addScaledVector(v.forward, -2.2)
        linvel.y = Math.min(linvel.y, 0) - 0.5
        const yaw = Math.atan2(-v.forward.z, v.forward.x)
        // A barrel leaves rolling backwards (about its own axis, the car's sideways)
        const spin = spec.kind === 'barrel' ? v.sideward.clone().multiplyScalar(-6) : new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3)
        this.spawnBomb(spec.kind, c, position, linvel, spin, yaw, {
            arm: spec.arm,
            trigger: spec.trigger,
            timer: spec.fuse,
            damage: spec.damage,
            blast: spec.blast,
            throw: spec.throw,
            bomblets: spec.bomblets,
        })
        this.sfx.drop(this.near(position))
        this.events.emit('fire', c, 'bombs', null)
    }

    private spawnBomb(
        kind: Bomb['kind'],
        owner: Combatant,
        at: THREE.Vector3,
        velocity: THREE.Vector3,
        spin: THREE.Vector3,
        yaw: number,
        tune: Pick<Bomb, 'arm' | 'trigger' | 'timer' | 'damage' | 'blast' | 'throw' | 'bomblets'>,
    ): void {
        const { rapier, world } = this.physics
        // Over the cap the oldest fizzles out (marked done: tickBombs drops it, indices stay put)
        const live = this.bombs.filter((bomb) => !bomb.done)
        if (live.length >= MAX_BOMBS) this.removeBomb(live[0])
        const rotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw)
        const body = world.createRigidBody(
            rapier.RigidBodyDesc.dynamic()
                .setTranslation(at.x, at.y, at.z)
                .setRotation(rotation)
                .setLinvel(velocity.x, velocity.y, velocity.z)
                .setAngvel(spin)
                .setLinearDamping(0.25)
                .setAngularDamping(kind === 'barrel' ? 0.15 : 0.8)
                .setCcdEnabled(true),
        )
        const shape = bombBody(rapier, kind)
        world.createCollider(shape.setRestitution(0.25).setCollisionGroups(BOMB_GROUPS), body)

        const mesh = this.weapons?.getObjectByName(`bomb_${kind}`)?.clone(true) ?? fallbackBomb()
        mesh.position.copy(at)
        mesh.quaternion.copy(rotation)
        this.scene.add(mesh)
        const data = extras<{ light?: [number, number, number]; fuse?: [number, number, number] }>(mesh)
        // The barrel's fuse sputters; the rest carry a red lamp. All of them glow, so they show from far off
        let light: THREE.Object3D | null = null
        if (kind !== 'barrel') {
            light = new THREE.Mesh(lightGeometry, lightMaterial)
            light.position.set(...(data?.light ?? [0, 0.15, 0]))
            mesh.add(light)
        }
        const glow = new THREE.Sprite(glowMaterial)
        glow.position.copy(at)
        this.scene.add(glow)
        const bomb: Bomb = { kind, body, mesh, light, glow, fuse: data?.fuse ? new THREE.Vector3(...data.fuse) : null, owner, age: 0, armed: false, done: false, ...tune }
        this.bombs.push(bomb)
        this.bombByBody.set(body.handle, bomb)
    }

    private tickBombs(dt: number): void {
        for (let i = this.bombs.length - 1; i >= 0; i--) {
            const bomb = this.bombs[i]
            if (bomb.done) {
                this.bombs.splice(i, 1)
                continue
            }
            bomb.age += dt
            const t = bomb.body.translation()
            const q = bomb.body.rotation()
            bomb.mesh.position.set(t.x, t.y, t.z)
            bomb.mesh.quaternion.set(q.x, q.y, q.z, q.w)
            if (t.y < -30) {
                this.removeBomb(bomb)
                this.bombs.splice(i, 1)
                continue
            }
            if (!bomb.armed && bomb.age >= bomb.arm) {
                bomb.armed = true
                if (bomb.kind === 'cluster') {
                    this.split(bomb)
                    this.bombs.splice(i, 1)
                    continue
                }
            }
            // A slow blink while it arms, a quick one once it's live; the glow swells with it and never goes out
            const lit = (this.clock * (bomb.armed ? 5 : 1.6)) % 1 < 0.45
            if (bomb.light) bomb.light.visible = lit
            const size = GLOW_SIZE[bomb.kind] * (lit ? 1 : 0.6)
            bomb.glow.scale.setScalar(bomb.glow.scale.x + (size - bomb.glow.scale.x) * Math.min(1, dt * 24))
            bomb.glow.position.copy(bomb.mesh.position)
            bomb.glow.position.y += 0.3
            if (bomb.fuse) this.fx.sputter(position.copy(bomb.fuse).applyQuaternion(bomb.mesh.quaternion).add(bomb.mesh.position))
            if (bomb.armed) {
                const trigger = bomb.trigger * bomb.trigger
                // The dropper is safe from its own bomb for a while (it is driving away from it)
                const victim = this.combatants.find(
                    (c) => c.vehicle && c.alive && !c.retired && (c !== bomb.owner || bomb.age > 4) && c.position.distanceToSquared(bomb.mesh.position) < trigger,
                )
                if (victim || bomb.age >= bomb.timer) this.detonate(bomb)
            }
        }
    }

    /** A cluster can opens: its bomblets scatter across the road, each its own small bomb. */
    private split(can: Bomb): void {
        const at = can.mesh.position.clone().add(new THREE.Vector3(0, 0.25, 0))
        this.removeBomb(can)
        this.fx.explosion(at, 0.35, at.y - 0.4)
        this.sfx.clank(this.near(at))
        for (let k = 0; k < can.bomblets; k++) {
            const a = (k / can.bomblets) * Math.PI * 2 + Math.random() * 0.8
            const velocity = new THREE.Vector3(Math.cos(a) * (2.5 + Math.random() * 2), 3 + Math.random() * 1.5, Math.sin(a) * (2.5 + Math.random() * 2))
            this.spawnBomb('bomblet', can.owner, at, velocity, new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8), 0, {
                arm: 0.4,
                trigger: can.trigger,
                timer: can.timer,
                damage: can.damage,
                blast: can.blast,
                throw: can.throw,
                bomblets: 0,
            })
        }
    }

    private removeBomb(bomb: Bomb): void {
        if (!bomb.done) {
            bomb.done = true
            this.physics.world.removeRigidBody(bomb.body)
            this.bombByBody.delete(bomb.body.handle)
        }
        bomb.mesh.removeFromParent()
        bomb.glow.removeFromParent()
    }

    private detonate(bomb: Bomb): void {
        if (bomb.done) return
        const at = bomb.mesh.position.clone().add(new THREE.Vector3(0, 0.2, 0))
        this.removeBomb(bomb)
        this.explode(at, { damage: bomb.damage, radius: bomb.blast, throw: bomb.throw, owner: bomb.owner, size: bomb.blast * 0.42 })
    }

    // ------------------------------------------------------------------ blasts and damage

    /** Folio's explosion, with hull damage by the same fall-off. */
    explode(at: THREE.Vector3, blast: Blast): void {
        this.ray.origin = { x: at.x, y: at.y + 0.5, z: at.z }
        this.ray.dir = { x: 0, y: -1, z: 0 }
        const ground = this.physics.world.castRay(this.ray, 4, true, undefined, undefined, undefined, undefined, (collider) => !collider.parent()?.isDynamic())
        this.fx.explosion(at, blast.size, ground ? at.y + 0.5 - ground.timeOfImpact : at.y - 0.6)
        this.sfx.boom(blast.size, this.near(at))
        for (const { combatant: player } of this.views) {
            if (player.vehicle) this.jolt(player, clamp(1.15 - player.position.distanceTo(at) / 28, 0, 1) * clamp(blast.size / 1.6, 0.35, 1))
        }

        for (const c of this.combatants) {
            if (!c.vehicle) continue
            if (c === blast.direct && blast.directDamage) this.hurt(c, blast.directDamage, blast.owner)
            const distance = c.position.distanceTo(at)
            if (distance >= blast.radius) continue
            const fade = remapClamp(distance, 1, blast.radius, 1, 0)
            this.hurt(c, blast.damage * fade * (c === blast.owner ? 0.5 : 1), blast.owner)
            // Folio: out (at half weight) and up, normalised; a tumble on top for show
            local.set(c.position.x - at.x, 0, c.position.z - at.z)
            if (local.lengthSq() < 1e-6) local.set(Math.random() - 0.5, 0, Math.random() - 0.5)
            local.setLength(0.5)
            local.y = 1
            local.normalize().multiplyScalar(fade * blast.throw * c.vehicle.mass)
            c.vehicle.body.applyImpulse(local, true)
            offset.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).multiplyScalar(fade * blast.throw * c.vehicle.mass * 0.35)
            c.vehicle.body.applyTorqueImpulse(offset, true)
        }
        // Bombs caught in it go off a beat later: chains ripple down the road
        const radius = blast.radius * blast.radius
        for (const bomb of this.bombs) {
            if (bomb.done || bomb.mesh.position.distanceToSquared(at) > radius) continue
            this.timers.push({ at: this.clock + 0.08 + Math.random() * 0.12, run: () => this.detonate(bomb) })
        }
    }

    /** A player's view shakes, and their pad with it (`jolt`). */
    private jolt(c: Combatant, amount: number): void {
        const view = this.views.find((v) => v.combatant === c)
        if (amount <= 0 || !view) return
        view.camera.shake(amount)
        this.events.emit('jolt', amount, c)
    }

    /** Hull damage, after armour. Shielded cars and wrecks take none. */
    hurt(target: Combatant, amount: number, by: Combatant | null): void {
        if (!target.alive || target.retired || target.shield > 0 || amount <= 0) return
        const dealt = amount * (1 - target.loadout.armor.reduction)
        target.hull = Math.max(0, target.hull - dealt)
        target.hurt = 1
        if (by && by !== target) target.lastHitBy = by
        this.events.emit('hit', target, by, dealt)
        if (target.hull <= 0) this.wreck(target, by && by !== target ? by : target.lastHitBy)
    }

    /**
     * Off the edge of the world (MapDef.deadly): the car is wrecked, credited to whoever hit it last,
     * and comes back like any wreck. True while it's out; false where wrecks don't count (home after
     * the flag), so the caller just puts it back.
     */
    fall(c: Combatant): boolean {
        if (!c.alive) return true
        if (c.retired) return false
        this.wreck(c, c.lastHitBy)
        return true
    }

    private wreck(c: Combatant, by: Combatant | null): void {
        c.wrecked = WRECK_TIME
        c.hull = 0
        c.vehicle.disabled = true
        c.gun.firing = false
        c.paint?.color.setScalar(0.2)
        const mass = c.vehicle.mass
        c.vehicle.body.applyImpulse({ x: 0, y: 4.5 * mass, z: 0 }, true)
        c.vehicle.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * mass * 1.6, y: (Math.random() - 0.5) * mass, z: (Math.random() - 0.5) * mass * 1.6 }, true)
        this.events.emit('wreck', c, by)
        // The tank goes up: a small blast of its own, credited to whoever did it
        this.explode(position.copy(c.position).addScaledVector(c.vehicle.upward, 0.5), { damage: 8, radius: 3.6, throw: 3, owner: by, size: 1.9 })
    }

    private respawn(c: Combatant): void {
        c.restore()
        c.shield = SHIELD_TIME
        c.vehicle.disabled = false
        c.paint?.color.setScalar(1)
        this.respawner(c)
        this.events.emit('respawn', c)
    }

    /** Car-on-car contact forces: the car that was hit hardest (least closing speed of its own) takes the damage. */
    private ram(colliderA: number, colliderB: number, force: number): void {
        if (force < RAM_FORCE) return
        const world = this.physics.world
        const a = this.byBody.get(world.getCollider(colliderA)?.parent()?.handle ?? -1)
        const b = this.byBody.get(world.getCollider(colliderB)?.parent()?.handle ?? -1)
        if (!a || !b || a === b) return
        const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`
        if ((this.rams.get(key) ?? 0) > this.clock) return
        this.rams.set(key, this.clock + 0.45)
        // Who drove into whom: the closing speed each brought to the knock
        local.copy(b.position).sub(a.position).normalize()
        const va = a.vehicle.body.linvel()
        const vb = b.vehicle.body.linvel()
        const intoB = va.x * local.x + va.y * local.y + va.z * local.z
        const intoA = -(vb.x * local.x + vb.y * local.y + vb.z * local.z)
        const [rammer, rammed] = intoB >= intoA ? [a, b] : [b, a]
        const base = (force - RAM_FORCE) * RAM_DAMAGE
        const nose = (c: Combatant) => (c.loadout.armor.pieces >= 3 ? 2 : 1)
        this.hurt(rammed, base * nose(rammer), rammer)
        this.hurt(rammer, base * 0.35, rammed)
        this.sfx.clank(this.near(rammed.position))
        this.fx.impact(position.copy(rammed.position).add(rammer.position).multiplyScalar(0.5).addScaledVector(UP, 0.3), local, true)
        if (rammed.isPlayer) this.jolt(rammed, 0.25)
        if (rammer.isPlayer) this.jolt(rammer, 0.25)
    }

    /**
     * 1 at the listener, fading out by 60 m. A player hears from the point their camera looks
     * at, not the camera itself: the isometric view sits ~55 m out, which would mute everything.
     * Split screen shares one speaker: the nearest player's ears.
     */
    private near(at: THREE.Vector3): number {
        let nearest = Infinity
        for (const view of this.views) nearest = Math.min(nearest, at.distanceTo(view.camera.focusPoint))
        return clamp(1 - nearest / 60, 0, 1) ** 1.4
    }
}

/** Tip a unit direction into a random cone of half-angle `angle`. */
function scatter(direction: THREE.Vector3, angle: number): void {
    if (angle <= 0) return
    const tilt = Math.sqrt(Math.random()) * angle
    local.copy(direction).cross(Math.abs(direction.y) < 0.9 ? UP : X).normalize()
    turn.setFromAxisAngle(local, tilt)
    const roll = new THREE.Quaternion().setFromAxisAngle(direction, Math.random() * Math.PI * 2)
    direction.applyQuaternion(turn).applyQuaternion(roll).normalize()
}

function fallbackRound(): THREE.Object3D {
    return new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.4, 6).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#e8e2cf' }))
}

function fallbackBomb(): THREE.Object3D {
    return new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.14, 8), new THREE.MeshStandardMaterial({ color: '#cf2a20' }))
}

/** A bomb's collider, the size of its model (art/arsenal/build_arsenal.py, bombs_units). */
function bombBody(rapier: Physics['rapier'], kind: Bomb['kind']) {
    switch (kind) {
        case 'puck':
            return rapier.ColliderDesc.cylinder(0.11, 0.33).setMass(0.35).setFriction(0.9)
        case 'barrel':
            return rapier.ColliderDesc.cylinder(0.32, 0.31).setRotation(new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2)).setMass(0.6).setFriction(0.6)
        case 'cluster':
            return rapier.ColliderDesc.cylinder(0.25, 0.27).setMass(0.45).setFriction(0.7)
        case 'bomblet':
            return rapier.ColliderDesc.ball(0.156).setMass(0.1).setFriction(0.8)
    }
}

/** White, soft all the way out, and thin in the middle so the bomb shows through. */
function glowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')!
    const fade = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    fade.addColorStop(0, 'rgb(255 255 255 / 0.3)')
    fade.addColorStop(0.25, 'rgb(255 255 255 / 0.5)')
    fade.addColorStop(0.6, 'rgb(255 255 255 / 0.16)')
    fade.addColorStop(1, 'rgb(255 255 255 / 0)')
    context.fillStyle = fade
    context.fillRect(0, 0, 64, 64)
    return new THREE.CanvasTexture(canvas)
}
