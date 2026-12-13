import * as THREE from 'three/webgpu'
import type { Combat } from '../combat/Combat'
import type { Combatant } from '../combat/Combatant'
import './combat.css'

const projected = new THREE.Vector3()

interface Tag {
    root: HTMLElement
    fill: HTMLElement
}

/**
 * The fight on screen: your hull and the three weapons (what's loaded, what's coming back),
 * a bracket on the rockets' lock, floating name-and-hull tags over the others, hit markers, a
 * red edge when you're hit, the wreck banner, and a feed of who wrecked whom.
 */
export class CombatHud {
    private readonly root: HTMLElement
    private readonly hullFill: HTMLElement
    private readonly hullValue: HTMLElement
    private readonly gunName: HTMLElement
    private readonly gunCount: HTMLElement
    private readonly gunFill: HTMLElement
    private readonly rocketName: HTMLElement
    private readonly rocketPips: HTMLElement
    private readonly rocketFill: HTMLElement
    private readonly bombName: HTMLElement
    private readonly bombPips: HTMLElement
    private readonly bombFill: HTMLElement
    private readonly lock: HTMLElement
    private readonly marker: HTMLElement
    private readonly hurt: HTMLElement
    private readonly wreck: HTMLElement
    private readonly wreckTime: HTMLElement
    private readonly feed: HTMLElement
    private readonly tagLayer: HTMLElement
    private readonly tags = new Map<number, Tag>()
    private markerTime = 0
    /** Whoever the player hit last (the marker sits on them). */
    private markerOn: Combatant | null = null
    private hurtLevel = 0

    constructor(
        parent: HTMLElement,
        private readonly combat: Combat,
        private readonly camera: THREE.PerspectiveCamera,
    ) {
        parent.insertAdjacentHTML(
            'beforeend',
            `<div class="cb">
                <div class="cb-hurt"></div>
                <div class="cb-tags"></div>
                <div class="cb-lock"><i></i><i></i><i></i><i></i><span>LOCK</span></div>
                <div class="cb-marker"><i></i><i></i><i></i><i></i></div>
                <div class="cb-wreck"><b>WRECKED</b><span>Back in <em>3</em></span></div>
                <div class="cb-feed"></div>
                <section class="cb-panel">
                    <div class="cb-hull"><span>Hull</span><i><em></em></i><b>100</b></div>
                    <div class="cb-slot cb-gun"><kbd>F</kbd><span class="cb-name"></span><b class="cb-count"></b><i><em></em></i></div>
                    <div class="cb-slot cb-rockets"><kbd>E</kbd><span class="cb-name"></span><b class="cb-pips"></b><i><em></em></i></div>
                    <div class="cb-slot cb-bombs"><kbd>Q</kbd><span class="cb-name"></span><b class="cb-pips"></b><i><em></em></i></div>
                </section>
            </div>`,
        )
        const root = parent.querySelector<HTMLElement>('.cb')!
        this.root = root
        this.hullFill = root.querySelector('.cb-hull em')!
        this.hullValue = root.querySelector('.cb-hull b')!
        this.gunName = root.querySelector('.cb-gun .cb-name')!
        this.gunCount = root.querySelector('.cb-gun .cb-count')!
        this.gunFill = root.querySelector('.cb-gun em')!
        this.rocketName = root.querySelector('.cb-rockets .cb-name')!
        this.rocketPips = root.querySelector('.cb-rockets .cb-pips')!
        this.rocketFill = root.querySelector('.cb-rockets em')!
        this.bombName = root.querySelector('.cb-bombs .cb-name')!
        this.bombPips = root.querySelector('.cb-bombs .cb-pips')!
        this.bombFill = root.querySelector('.cb-bombs em')!
        this.lock = root.querySelector('.cb-lock')!
        this.marker = root.querySelector('.cb-marker')!
        this.hurt = root.querySelector('.cb-hurt')!
        this.wreck = root.querySelector('.cb-wreck')!
        this.wreckTime = root.querySelector('.cb-wreck em')!
        this.feed = root.querySelector('.cb-feed')!
        this.tagLayer = root.querySelector('.cb-tags')!

        combat.events.on('hit', (target, by, amount) => {
            if (by?.isPlayer && target !== by) {
                this.markerTime = 0.14
                this.markerOn = target
                this.marker.classList.toggle('is-heavy', amount >= 8)
            }
            if (target.isPlayer) this.hurtLevel = Math.min(1, this.hurtLevel + 0.25 + amount / 40)
        })
        combat.events.on('wreck', (victim, by) => this.announce(victim, by))
        if (combat.peaceful) root.classList.add('is-peaceful')
    }

    setVisible(visible: boolean): void {
        this.root.classList.toggle('is-hidden', !visible)
    }

    private announce(victim: Combatant, by: Combatant | null): void {
        const who = (c: Combatant) => `<b style="--tint:${c.isPlayer ? 'var(--signal)' : c.color}">${c.isPlayer ? 'You' : c.name}</b>`
        const line = document.createElement('div')
        line.className = `cb-line${victim.isPlayer || by?.isPlayer ? ' is-yours' : ''}`
        line.innerHTML = by && by !== victim ? `${who(by)}<span>wrecked</span>${who(victim)}` : `${who(victim)}<span>${victim.isPlayer ? 'wrecked yourself' : 'wrecked itself'}</span>`
        this.feed.prepend(line)
        while (this.feed.children.length > 4) this.feed.lastElementChild!.remove()
        setTimeout(() => line.classList.add('is-old'), 4200)
        setTimeout(() => line.remove(), 4800)
    }

    /** Project a world point; null when it's behind the camera or well off the screen. */
    private screen(point: THREE.Vector3): { x: number; y: number } | null {
        projected.copy(point).project(this.camera)
        if (projected.z > 1 || projected.z < -1 || Math.abs(projected.x) > 1.15 || Math.abs(projected.y) > 1.15) return null
        return { x: (projected.x * 0.5 + 0.5) * window.innerWidth, y: (-projected.y * 0.5 + 0.5) * window.innerHeight }
    }

    update(player: Combatant | undefined, dt: number): void {
        if (!player?.vehicle) return
        const { gun, rockets, bombs } = player.loadout

        // Hull
        const hull = player.hull / Math.max(player.maxHull, 1)
        this.hullFill.style.transform = `scaleX(${hull.toFixed(3)})`
        this.hullValue.textContent = String(Math.ceil(player.hull))
        this.root.classList.toggle('is-low', hull < 0.3 && player.alive)
        this.root.classList.toggle('is-shielded', player.shield > 0)

        // Gun: rounds left, or the reload filling up
        this.gunName.textContent = gun.name
        const reloading = player.gun.reload > 0
        this.gunCount.textContent = reloading ? 'RELOAD' : String(player.gun.ammo)
        this.gunFill.style.transform = `scaleX(${(reloading ? 1 - player.gun.reload / gun.reload : player.gun.ammo / gun.magazine).toFixed(3)})`
        this.root.querySelector('.cb-gun')!.classList.toggle('is-reloading', reloading)

        // Rockets and bombs: a pip per round, the next one's rearm filling the bar
        this.rocketName.textContent = rockets.name
        this.rocketPips.innerHTML = pips(player.rocketsLoaded, rockets.ammo)
        this.rocketFill.style.transform = `scaleX(${(player.rocketsLoaded >= rockets.ammo ? 1 : player.pods.rearm / rockets.rearm).toFixed(3)})`
        this.bombName.textContent = bombs.name
        this.bombPips.innerHTML = pips(player.dropper.loaded, bombs.ammo)
        this.bombFill.style.transform = `scaleX(${(player.dropper.loaded >= bombs.ammo ? 1 : player.dropper.rearm / bombs.rearm).toFixed(3)})`

        // Lock bracket: homing rockets only
        const lock = rockets.homing > 0 && player.alive ? player.pods.lock : null
        const at = lock ? this.screen(projected.copy(lock.position).addScaledVector(lock.vehicle.upward, 0.6)) : null
        this.lock.classList.toggle('is-on', !!at)
        this.lock.classList.toggle('is-locked', !!at && player.pods.lockTime > 0.3)
        if (at) this.lock.style.transform = `translate(${at.x}px, ${at.y}px)`

        // Hit marker: on whoever was hit
        this.markerTime = Math.max(0, this.markerTime - dt)
        const hit = this.markerTime > 0 && this.markerOn ? this.screen(projected.copy(this.markerOn.position).addScaledVector(this.markerOn.vehicle.upward, 0.6)) : null
        this.marker.classList.toggle('is-on', !!hit)
        if (hit) this.marker.style.transform = `translate(${hit.x}px, ${hit.y}px)`

        // Red edge when hurt
        this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.6)
        this.hurt.style.opacity = (this.hurtLevel + (!player.alive ? 0.35 : 0)).toFixed(3)

        // Wreck banner
        this.wreck.classList.toggle('is-on', !player.alive)
        if (!player.alive) this.wreckTime.textContent = String(Math.max(1, Math.ceil(player.wrecked)))

        this.updateTags(player)
    }

    /** Name and hull over each other car, fading with distance. */
    private updateTags(player: Combatant): void {
        const seen = new Set<number>()
        for (const c of this.combat.combatants) {
            if (c === player || !c.vehicle) continue
            seen.add(c.id)
            let tag = this.tags.get(c.id)
            if (!tag) {
                const root = document.createElement('div')
                root.className = 'cb-tag'
                root.style.setProperty('--tint', c.color)
                root.innerHTML = `<span>${c.name}</span><i><em></em></i>`
                this.tagLayer.appendChild(root)
                tag = { root, fill: root.querySelector('em')! }
                this.tags.set(c.id, tag)
            }
            const distance = c.position.distanceTo(this.camera.position)
            const at = distance < 90 ? this.screen(projected.copy(c.position).add(new THREE.Vector3(0, 2.1, 0))) : null
            tag.root.classList.toggle('is-on', !!at && c.visual.root.visible)
            if (!at) continue
            const scale = THREE.MathUtils.clamp(1.25 - distance / 80, 0.55, 1)
            tag.root.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`
            tag.fill.style.transform = `scaleX(${(c.hull / Math.max(c.maxHull, 1)).toFixed(3)})`
            tag.root.classList.toggle('is-hit', c.hurt > 0.6)
            tag.root.classList.toggle('is-wrecked', !c.alive)
        }
        for (const [id, tag] of this.tags) {
            if (seen.has(id)) continue
            tag.root.remove()
            this.tags.delete(id)
        }
    }
}

const pips = (loaded: number, total: number) =>
    Array.from({ length: total }, (_, i) => `<i class="${i < loaded ? 'is-full' : ''}"></i>`).join('')
