// What hangs in the world over one driver's view: rival tags, the rockets' lock bracket,
// the hit marker and the red edge when hurt. Positions follow the cars, so only the anatomy
// is on the grid (snapped to whole pixels, never scaled).
//
// The dodge rule: nothing here draws under a pod or the console.
//   · A tag that would is docked to the car's outer side on a horizontal 8 x 2 stem.
//   · A lock whose chip would loses the chip to below the box.

import * as THREE from 'three/webgpu'
import { aiColor, playerColors } from '../kit/skins'
import { grow, intersects, type Rect } from './layout'

export interface WorldTarget {
    id: number
    name: string
    /** A player's seat (numbered chip in its colour), or null for an AI (a grey bar). */
    seat: number | null
    position: THREE.Vector3
    hull: number
    hit: boolean
    wrecked: boolean
    visible: boolean
}

interface Tag {
    root: HTMLDivElement
    fill: HTMLElement
    x: number
    y: number
    dock: string
    hull: number
}

const TAG = { w: 96, h: 32, stem: 8 }
const LOCK_CHIP = { w: 44, h: 16, gap: 4 }
/** Tags show for cars within this distance of the driver. */
const TAG_RANGE = 80

const point = new THREE.Vector3()
const ndc = new THREE.Vector3()
const side = new THREE.Vector3()

export class WorldLayer {
    readonly el: HTMLDivElement
    private readonly tagLayer: HTMLDivElement
    private readonly lock: HTMLDivElement
    private readonly marker: HTMLDivElement
    private readonly hurt: HTMLDivElement
    private readonly tags = new Map<number, Tag>()
    private view: Rect = { x: 0, y: 0, w: 1, h: 1 }
    /** Pods and the console, in this view's coordinates, grown by the 8 px clearance. */
    private obstacles: Rect[] = []
    private lockKey = ''

    constructor(parent: HTMLElement) {
        this.el = document.createElement('div')
        this.el.className = 'world'
        this.el.innerHTML = `
            <div class="world-hurt"></div>
            <div class="world-tags"></div>
            <div class="world-lock"><i></i><i></i><i></i><i></i><span>LOCK</span></div>
            <div class="world-marker"><i></i><i></i><i></i><i></i></div>`
        parent.appendChild(this.el)
        this.tagLayer = this.el.querySelector('.world-tags')!
        this.lock = this.el.querySelector('.world-lock')!
        this.marker = this.el.querySelector('.world-marker')!
        this.hurt = this.el.querySelector('.world-hurt')!
    }

    /** The view's rectangle on screen, and what mustn't be drawn over (screen coordinates). */
    setView(view: Rect, obstacles: Rect[]): void {
        this.view = view
        Object.assign(this.el.style, { left: `${view.x}px`, top: `${view.y}px`, width: `${view.w}px`, height: `${view.h}px` })
        this.obstacles = obstacles.map((r) => grow({ x: r.x - view.x, y: r.y - view.y, w: r.w, h: r.h }, 8))
    }

    /** A world point → this view's pixels, or null behind the camera / well off screen. */
    private project(camera: THREE.Camera, at: THREE.Vector3): { x: number; y: number } | null {
        ndc.copy(at).project(camera)
        if (ndc.z > 1 || ndc.z < -1 || Math.abs(ndc.x) > 1.1 || Math.abs(ndc.y) > 1.1) return null
        return { x: (ndc.x * 0.5 + 0.5) * this.view.w, y: (-ndc.y * 0.5 + 0.5) * this.view.h }
    }

    /** How many pixels a metre sideways is at a point (the car's size on screen). */
    private pixelsPerMetre(camera: THREE.Camera, at: THREE.Vector3, centre: { x: number; y: number }): number {
        side.setFromMatrixColumn(camera.matrixWorld, 0).normalize()
        const edge = this.project(camera, point.copy(at).add(side))
        return edge ? Math.hypot(edge.x - centre.x, edge.y - centre.y) : 0
    }

    private blocked(rect: Rect): boolean {
        return this.obstacles.some((o) => intersects(rect, o))
    }

    update(
        camera: THREE.Camera,
        viewer: THREE.Vector3,
        targets: WorldTarget[],
        lock: { target: WorldTarget; locked: boolean } | null,
        marker: { target: WorldTarget; heavy: boolean } | null,
        hurt: number,
    ): void {
        this.updateTags(camera, viewer, targets)
        this.updateLock(camera, lock)

        const hit = marker ? this.project(camera, point.copy(marker.target.position).setY(marker.target.position.y + 0.6)) : null
        this.marker.classList.toggle('is-on', !!hit)
        if (hit) {
            this.marker.classList.toggle('is-heavy', marker!.heavy)
            this.marker.style.transform = `translate(${Math.round(hit.x)}px, ${Math.round(hit.y)}px)`
        }
        const edge = hurt.toFixed(2)
        if (this.hurt.style.opacity !== edge) this.hurt.style.opacity = edge
    }

    private updateTags(camera: THREE.Camera, viewer: THREE.Vector3, targets: WorldTarget[]): void {
        const seen = new Set<number>()
        const centreX = this.view.w / 2
        for (const target of targets) {
            seen.add(target.id)
            const tag = this.tags.get(target.id) ?? this.makeTag(target)
            const near = target.visible && target.position.distanceTo(viewer) < TAG_RANGE
            const top = near ? this.project(camera, point.copy(target.position).setY(target.position.y + 1.9)) : null
            const mid = top ? this.project(camera, point.copy(target.position).setY(target.position.y + 0.6)) : null
            let place: { x: number; y: number; dock: string } | null = null
            if (top && mid) {
                // Above the car, stem down to the roof…
                const above = { x: Math.round(top.x - TAG.w / 2), y: Math.round(top.y - TAG.h - TAG.stem), w: TAG.w, h: TAG.h + TAG.stem }
                if (!this.blocked(above)) place = { x: above.x, y: above.y, dock: 'above' }
                else {
                    // …or beside it, outer side first, stem across to its flank
                    const half = Math.max(16, this.pixelsPerMetre(camera, point.copy(target.position).setY(target.position.y + 0.6), mid) * 1.3)
                    const sides = mid.x < centreX ? ['left', 'right'] : ['right', 'left']
                    for (const dock of sides) {
                        const x = dock === 'left' ? Math.round(mid.x - half - TAG.stem - TAG.w) : Math.round(mid.x + half)
                        const rect = { x, y: Math.round(mid.y - TAG.h / 2), w: TAG.w + TAG.stem, h: TAG.h }
                        if (!this.blocked(rect)) {
                            place = { x: rect.x, y: rect.y, dock }
                            break
                        }
                    }
                }
            }
            tag.root.classList.toggle('is-on', !!place)
            if (!place) continue
            if (place.dock !== tag.dock) {
                tag.dock = place.dock
                tag.root.dataset.dock = place.dock
            }
            if (place.x !== tag.x || place.y !== tag.y) {
                tag.x = place.x
                tag.y = place.y
                tag.root.style.transform = `translate(${place.x}px, ${place.y}px)`
            }
            // The hull bar: 88 px of track, whole pixels
            const hull = Math.round(Math.max(0, Math.min(1, target.hull)) * 88)
            if (hull !== tag.hull) {
                tag.hull = hull
                tag.fill.style.width = `${hull}px`
            }
            tag.root.classList.toggle('is-hit', target.hit)
            tag.root.classList.toggle('is-wrecked', target.wrecked)
        }
        for (const [id, tag] of this.tags) {
            if (seen.has(id)) continue
            tag.root.remove()
            this.tags.delete(id)
        }
    }

    private makeTag(target: WorldTarget): Tag {
        const root = document.createElement('div')
        root.className = 'tag'
        const color = target.seat === null ? aiColor : playerColors[target.seat - 1]
        root.style.setProperty('--tint', color)
        const chip = target.seat === null ? '<i class="tag-ai"></i>' : `<b class="tag-seat${target.seat === 4 ? ' is-dark' : ''}">P${target.seat}</b>`
        root.innerHTML = `<div class="tag-card"><div class="tag-row">${chip}<span class="tag-name"></span></div><div class="tag-hull"><em></em></div></div><i class="tag-stem"></i>`
        root.querySelector('.tag-name')!.textContent = target.name
        this.tagLayer.appendChild(root)
        const tag: Tag = { root, fill: root.querySelector('em')!, x: Number.NaN, y: Number.NaN, dock: '', hull: -1 }
        this.tags.set(target.id, tag)
        return tag
    }

    private updateLock(camera: THREE.Camera, lock: { target: WorldTarget; locked: boolean } | null): void {
        const mid = lock && lock.target.visible ? this.project(camera, point.copy(lock.target.position).setY(lock.target.position.y + 0.6)) : null
        this.lock.classList.toggle('is-on', !!mid)
        if (!lock || !mid) {
            this.lockKey = ''
            return
        }
        // The box frames the car: about 3 m across and half as tall, on the 8 px grid
        const metre = this.pixelsPerMetre(camera, point.copy(lock.target.position).setY(lock.target.position.y + 0.6), mid)
        const w = Math.min(360, Math.max(64, Math.round((metre * 3.4) / 8) * 8))
        const h = Math.min(192, Math.max(48, Math.round((w * 0.5) / 8) * 8))
        const x = Math.round(mid.x - w / 2)
        const y = Math.round(mid.y - h / 2)
        const chipTop = { x, y: y - LOCK_CHIP.h - LOCK_CHIP.gap, w: LOCK_CHIP.w, h: LOCK_CHIP.h }
        const chip = this.blocked(chipTop) ? 'below' : 'above'
        const key = `${x}|${y}|${w}|${h}|${chip}|${lock.locked}`
        if (key === this.lockKey) return
        this.lockKey = key
        Object.assign(this.lock.style, { transform: `translate(${x}px, ${y}px)`, width: `${w}px`, height: `${h}px` })
        this.lock.dataset.chip = chip
        this.lock.classList.toggle('is-locked', lock.locked)
    }
}
