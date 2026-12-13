// ?ui=kit: the HUD kit on a bench, no game. All six pods in their own skins, each fed fake
// signals in a different state (the Paper kit board's states), plus the world tags, so every
// skin can be checked at 1:1 in one place. Nothing here touches the engine: the pods only
// ever see DriverSignals, which is the point of the contract.

import type { VehicleId } from '../../data/vehicles'
import { families } from '../../data/engines'
import { paceNotes } from '../../race/PaceNotes'
import { KeyStrip } from './KeyStrip'
import type { Message } from './messages'
import type { NavPath, NavSample } from './Nav'
import { Pod, type PodRace } from './Pod'
import { createSignals, type DriverSignals } from './signals'
import '../kit/tokens.css'
import './hud.css'
import './gallery.css'

interface Bench {
    car: VehicleId
    caption: string
    seat: number
    message: Message
    race: Omit<PodRace, 'distance' | 'lapShare'> & { lapShare: number }
    /** Where on the bench road it starts, metres. */
    at: number
    state: (signals: DriverSignals, t: number) => void
}

const arms = (s: DriverSignals, gun: number, rockets: number, bombs: number) => {
    s.arms[0] = { count: gun, fill: gun / 30, state: 'ready', locked: false }
    s.arms[1] = { count: rockets, fill: rockets / 8, state: rockets ? 'ready' : 'empty', locked: false }
    s.arms[2] = { count: bombs, fill: bombs / 3, state: bombs ? 'ready' : 'empty', locked: false }
    s.arms[3] = { count: 0, fill: 0, state: 'off', locked: false }
}

/** The Paper board's six states. */
const benches: Bench[] = [
    {
        car: 'buggy01', caption: 'Chasing · boost burning', seat: 1, at: 40,
        race: { position: 4, of: 4, laps: 3, lapsDone: 1, lapShare: 0.44 },
        message: { text: '+1.20 TO 3RD', tone: 'info' },
        state: (s, t) => {
            arms(s, 18, 5, 2)
            s.charges = 2
            s.burn = 1 - ((t * 0.4) % 1)
        },
    },
    {
        car: 'safari02', caption: 'Go · lights out', seat: 1, at: 300,
        race: { position: 1, of: 4, laps: 3, lapsDone: 0, lapShare: 0.02 },
        message: { text: 'GO', tone: 'go' },
        state: (s) => {
            arms(s, 30, 8, 3)
            s.hull = 1
        },
    },
    {
        car: 'wedge03', caption: 'Best lap · pixel screens', seat: 2, at: 520,
        race: { position: 2, of: 4, laps: 3, lapsDone: 1, lapShare: 0.3 },
        message: { text: 'BEST LAP 1:09.8', tone: 'best' },
        state: (s) => {
            arms(s, 52, 4, 1)
            s.hull = 0.9
        },
    },
    {
        car: 'trail04', caption: 'Wrong way · reload · lock', seat: 3, at: 760,
        race: { position: 3, of: 4, laps: 3, lapsDone: 0, lapShare: 0.2 },
        message: { text: 'WRONG WAY', tone: 'warn' },
        state: (s, t) => {
            arms(s, 0, 1, 2)
            s.arms[0] = { count: 0, fill: (t * 0.5) % 1, state: 'reload', locked: false }
            s.arms[1].locked = true
            s.mode = 'low'
            s.hull = 0.5
            s.charges = 1
        },
    },
    {
        car: 'hatch05', caption: 'Leading · low hull · empty', seat: 4, at: 980,
        race: { position: 1, of: 4, laps: 3, lapsDone: 2, lapShare: 0.6 },
        message: { text: 'LEADING +2.4', tone: 'info' },
        state: (s, t) => {
            arms(s, 9, 0, 3)
            s.arms[1].fill = (t * 0.25) % 1
            s.hull = 0.2
            s.charges = 0
            s.regen = (t * 0.3) % 1
        },
    },
    {
        car: 'ridge06', caption: 'Missed CP · 4L advised', seat: 2, at: 1200,
        race: { position: 3, of: 4, laps: 3, lapsDone: 2, lapShare: 0.1 },
        message: { text: 'MISSED CP', tone: 'warn' },
        state: (s) => {
            arms(s, 24, 2, 0)
            s.advice = 'low'
        },
    },
]

/**
 * A bench road: a closed wobbly loop, about 1.4 km, with hairpins and sweepers, sampled
 * every 1.5 m like a Track (position, right, width, curvature, distance).
 */
function benchRoad(): NavPath {
    const dense: [number, number][] = []
    const steps = 4000
    for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2
        const r = 200 + 70 * Math.sin(3 * a) + 30 * Math.sin(5 * a + 1)
        dense.push([r * Math.cos(a), r * Math.sin(a)])
    }
    // Resample by arc length
    const spacing = 1.5
    const points: [number, number][] = [dense[0]]
    let carry = 0
    for (let i = 1; i <= steps; i++) {
        const [x0, z0] = dense[i - 1]
        const [x1, z1] = dense[i % steps]
        const seg = Math.hypot(x1 - x0, z1 - z0)
        let along = spacing - carry
        while (along <= seg) {
            const k = along / seg
            points.push([x0 + (x1 - x0) * k, z0 + (z1 - z0) * k])
            along += spacing
        }
        carry = seg - (along - spacing)
    }
    const count = points.length
    const tangent = (i: number) => {
        const [x0, z0] = points[(i - 1 + count) % count]
        const [x1, z1] = points[(i + 1) % count]
        const l = Math.hypot(x1 - x0, z1 - z0) || 1
        return [(x1 - x0) / l, (z1 - z0) / l]
    }
    const samples: NavSample[] = points.map(([x, z], i) => {
        const [tx, tz] = tangent(i)
        const [nx, nz] = tangent(i + 1)
        const right = { x: -tz, z: tx }
        // Positive turning left: the tangent swings away from the right
        const curvature = -((nx - tx) * right.x + (nz - tz) * right.z) / spacing
        return { position: { x, z }, right, width: 11, curvature, distance: i * spacing }
    })
    return { samples, spacing, length: count * spacing }
}

export function showGallery(parent: HTMLElement): void {
    document.title = 'RCNG — HUD kit'
    const root = document.createElement('div')
    root.className = 'gallery'
    root.innerHTML = `<header class="gallery-head"><b>RCNG · HUD kit</b><span>Race pod with nav, 420 × 112, at 1:1 · fake signals on a bench road</span></header><div class="gallery-grid"></div><div class="gallery-world"></div>`
    parent.appendChild(root)
    const grid = root.querySelector<HTMLElement>('.gallery-grid')!

    const road = benchRoad()
    const notes = paceNotes(road)
    const cells = benches.map((bench, i) => {
        const cell = document.createElement('figure')
        cell.className = 'gallery-cell'
        grid.appendChild(cell)
        const pod = new Pod(cell)
        pod.el.style.position = 'relative'
        cell.insertAdjacentHTML('beforeend', `<figcaption><b>${String(i + 1).padStart(2, '0')}</b> ${bench.car.replace(/\d+$/, '')} · P${bench.seat} · ${bench.caption}</figcaption>`)
        const signals = createSignals(bench.car, bench.seat)
        signals.redline = families[bench.car].redline
        pod.configure(bench.car, signals.redline, bench.seat)
        pod.setPath(road, notes, bench.race.laps)
        return { bench, pod, signals }
    })

    // World tags as they hang over a car: a seat, an AI, a hit, a docked one
    const world = root.querySelector<HTMLElement>('.gallery-world')!
    world.innerHTML = [
        ['P2', 'Wedge', 0.9, '', ''],
        ['', 'Neon Knife', 0.84, '', ''],
        ['', 'Big Iron', 0.3, 'is-hit', ''],
        ['P3', 'Trail', 0.5, '', 'left'],
    ]
        .map(([seat, name, hull, state, dock]) => {
            const tint = seat === 'P2' ? 'var(--p2)' : seat === 'P3' ? 'var(--p3)' : 'var(--ai)'
            const chip = seat ? `<b class="tag-seat">${seat}</b>` : '<i class="tag-ai"></i>'
            return `<div class="tag is-on ${state}" ${dock ? `data-dock="${dock}"` : ''} style="--tint:${tint};position:relative"><div class="tag-card"><div class="tag-row">${chip}<span class="tag-name">${name}</span></div><div class="tag-hull"><em style="width:${Math.round(Number(hull) * 88)}px"></em></div></div><i class="tag-stem"></i></div>`
        })
        .join('')
    const keys = new KeyStrip(world)
    keys.setDevice('keys')
    keys.setVisible(true)
    keys.el.style.position = 'relative'
    keys.el.style.left = '0'
    keys.el.style.bottom = '0'
    keys.el.style.transform = 'none'

    let last = performance.now()
    const start = last
    const frame = (now: number) => {
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        const t = (now - start) / 1000
        for (const { bench, pod, signals } of cells) {
            // A throttle that breathes: revs sweep, speed follows; the car drives the road
            const sweep = 0.5 + 0.5 * Math.sin(t * 1.3 + bench.seat)
            signals.rpm = 900 + sweep * (signals.redline + 300 - 900)
            signals.speed = 20 + sweep * 110
            signals.charges = 3
            signals.burn = 0
            signals.regen = 0
            signals.hull = 0.7
            signals.advice = null
            signals.mode = 'high'
            bench.state(signals, t)
            const distance = (bench.at + t * 18) % road.length
            const i = Math.round(distance / road.spacing) % road.samples.length
            const here = road.samples[i]
            signals.x = here.position.x
            signals.z = here.position.z
            signals.fx = here.right.z
            signals.fz = -here.right.x
            pod.update(signals, { ...bench.race, distance }, bench.message, t, dt)
        }
        requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
}
