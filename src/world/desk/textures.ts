// The desk's printed and grained surfaces, drawn on canvases at load (nothing to download): birch,
// the plywood's edge, the cutting mat's grid, the steel rule, paper, page edges, the laptop's screen
// and key legends, titles.

import * as THREE from 'three/webgpu'
import { mulberry32 } from '../noise'
import type { Track } from '../map/Track'
import { CM, type TableDef } from './types'

const FACE = 'Archivo, system-ui, sans-serif'
export const INK = '#1b1c1f'
export const PAPER = '#f3f0e9'
export const RED = '#d8281c'

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const element = document.createElement('canvas')
    element.width = width
    element.height = height
    return [element, element.getContext('2d')!]
}

function texture(element: HTMLCanvasElement, options: { repeat?: boolean; data?: boolean } = {}): THREE.CanvasTexture {
    const out = new THREE.CanvasTexture(element)
    if (!options.data) out.colorSpace = THREE.SRGBColorSpace
    if (options.repeat) out.wrapS = out.wrapT = THREE.RepeatWrapping
    out.anisotropy = 8
    return out
}

/** Birch, its grain along x, repeating: fine fibres, a few wandering growth lines, and the flecks that say birch. */
export function birch(): THREE.CanvasTexture {
    const [element, ctx] = canvas(2048, 1024)
    const random = mulberry32(11)
    ctx.fillStyle = '#d2b288'
    ctx.fillRect(0, 0, 2048, 1024)
    const line = (y0: number, x0: number, length: number, sway: number, phase: number) => {
        // Drawn again a tile over, so the edges meet
        for (const dx of [0, -2048])
            for (const dy of [0, y0 > 900 ? -1024 : y0 < 124 ? 1024 : 0]) {
                ctx.beginPath()
                for (let x = 0; x <= length; x += 32) {
                    const a = ((x0 + x) / 2048) * Math.PI * 2
                    const y = y0 + dy + Math.sin(a + phase) * sway + Math.sin(a * 3 + phase * 2) * sway * 0.3
                    if (x) ctx.lineTo(x0 + x + dx, y)
                    else ctx.moveTo(x0 + dx, y)
                }
                ctx.stroke()
            }
    }
    // Broad bands of tone, then growth lines, then fibres
    for (let i = 0; i < 26; i++) {
        ctx.strokeStyle = random() < 0.5 ? 'rgba(196,152,100,0.07)' : 'rgba(240,214,172,0.10)'
        ctx.lineWidth = 20 + random() * 60
        line(random() * 1024, 0, 2048, 10 + random() * 16, random() * 6)
    }
    for (let i = 0; i < 70; i++) {
        ctx.strokeStyle = `rgba(150,104,58,${0.03 + random() * 0.07})`
        ctx.lineWidth = 1 + random() * 2
        line(random() * 1024, 0, 2048, 12 + random() * 14, random() * 6)
    }
    for (let i = 0; i < 2600; i++) {
        ctx.strokeStyle = random() < 0.6 ? `rgba(140,98,56,${0.05 + random() * 0.1})` : `rgba(248,226,190,${0.06 + random() * 0.1})`
        ctx.lineWidth = 0.6 + random()
        line(random() * 1024, random() * 2048, 60 + random() * 320, 2, random() * 6)
    }
    for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(128,80,40,${0.18 + random() * 0.25})`
        ctx.fillRect(random() * 2048, random() * 1024, 4 + random() * 14, 1 + random())
    }
    return texture(element, { repeat: true })
}

/** The desktop's edge: birch plies, alternately long grain and end grain. Once top to bottom. */
export function plies(): THREE.CanvasTexture {
    const [element, ctx] = canvas(512, 128)
    const random = mulberry32(5)
    const layers = 11
    for (let i = 0; i < layers; i++) {
        ctx.fillStyle = i % 2 ? '#a77c4c' : '#dcbd90'
        ctx.fillRect(0, (i * 128) / layers, 512, 128 / layers + 1)
        ctx.fillStyle = 'rgba(70,40,18,0.5)'
        ctx.fillRect(0, (i * 128) / layers, 512, 0.8)
    }
    for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(80,48,22,${random() * 0.16})`
        ctx.fillRect(random() * 512, random() * 128, 1 + random() * 8, 1)
    }
    return texture(element, { repeat: true })
}

/** 5 cm of cutting mat, as a mask: 1 where the grid is printed. */
export function matGrid(): THREE.CanvasTexture {
    const [element, ctx] = canvas(1024, 1024)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, 1024, 1024)
    const px = 1024 / 5
    ctx.fillStyle = '#6a6a6a'
    for (let i = 1; i < 5; i++) {
        ctx.fillRect(i * px - 3.5, 0, 7, 1024)
        ctx.fillRect(0, i * px - 3.5, 1024, 7)
    }
    ctx.fillStyle = '#fff'
    for (const at of [-6, 1024 - 6]) {
        ctx.fillRect(at, 0, 12, 1024)
        ctx.fillRect(0, at, 1024, 12)
    }
    return texture(element, { repeat: true, data: true })
}

/** White words on nothing, tinted by the material: one line of text, as large as fits. */
export function words(text: string, width = 1024, height = 256, weight = 800): THREE.CanvasTexture {
    const [element, ctx] = canvas(width, height)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    let size = height * 0.9
    ctx.font = `${weight} ${size}px ${FACE}`
    size *= Math.min(1, (width * 0.96) / ctx.measureText(text).width)
    ctx.font = `${weight} ${size}px ${FACE}`
    ctx.fillText(text, width / 2, height * 0.54)
    return texture(element)
}

/** The mat's numbers, every 5 cm from 0 to 115, a cell each. */
export const NUMBERS = 24
export function numbers(): THREE.CanvasTexture {
    const [element, ctx] = canvas(NUMBERS * 128, 64)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `600 52px ${FACE}`
    for (let i = 0; i < NUMBERS; i++) ctx.fillText(String(i * 5), 64 + i * 128, 35)
    return texture(element)
}

/** A 30 cm steel rule: millimetres down both edges, a hole at the far end. */
export function rule(length: number, width: number): THREE.CanvasTexture {
    const [element, ctx] = canvas(4096, Math.round((4096 * width) / length))
    const h = element.height
    const random = mulberry32(3)
    ctx.fillStyle = '#aeb2b7'
    ctx.fillRect(0, 0, 4096, h)
    for (let i = 0; i < 1400; i++) {
        ctx.fillStyle = random() < 0.5 ? `rgba(255,255,255,${random() * 0.12})` : `rgba(60,66,72,${random() * 0.1})`
        ctx.fillRect(random() * 4096, random() * h, 200 + random() * 900, 1)
    }
    const px = (4096 * CM) / length // a centimetre
    const first = px * 0.5
    const count = Math.floor((4096 - first * 2) / px + 1e-6)
    ctx.fillStyle = '#25282c'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `600 ${px * 0.52}px ${FACE}`
    for (let mm = 0; mm <= count * 10; mm++) {
        const x = first + (mm * px) / 10
        const tick = px * (mm % 10 === 0 ? 0.85 : mm % 5 === 0 ? 0.62 : 0.4)
        ctx.fillRect(x - 1.6, 0, 3.2, tick)
        ctx.fillRect(x - 1.6, h - tick, 3.2, tick)
        if (mm % 10 || mm === 0 || mm === count * 10) continue
        ctx.fillText(String(mm / 10), x, px * 1.25)
        // The other edge reads from the other side
        ctx.save()
        ctx.translate(x, h - px * 1.25)
        ctx.rotate(Math.PI)
        ctx.fillText(String(count - mm / 10), 0, 0)
        ctx.restore()
    }
    return texture(element)
}

/** The edge of a block of pages: fine uneven lines, repeating. */
export function pages(): THREE.CanvasTexture {
    const [element, ctx] = canvas(256, 256)
    const random = mulberry32(8)
    ctx.fillStyle = '#ebe3d2'
    ctx.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 2) {
        const k = random()
        ctx.fillStyle = k < 0.5 ? `rgba(120,98,66,${0.1 + random() * 0.28})` : `rgba(255,252,244,${random() * 0.5})`
        ctx.fillRect(0, y, 256, 1 + random())
    }
    return texture(element, { repeat: true })
}

/** The lap's centre line fitted into a box on a canvas. */
function trace(ctx: CanvasRenderingContext2D, track: Track, x: number, y: number, w: number, h: number): { start: [number, number]; path: () => void } {
    const xs = track.samples.map((s) => s.position.x)
    const zs = track.samples.map((s) => s.position.z)
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    const k = Math.min(w / (x1 - x0), h / (z1 - z0))
    const at = (px: number, pz: number): [number, number] => [x + w / 2 + (px - (x0 + x1) / 2) * k, y + h / 2 + (pz - (z0 + z1) / 2) * k]
    const path = () => {
        ctx.beginPath()
        track.samples.forEach((s, i) => (i ? ctx.lineTo(...at(s.position.x, s.position.z)) : ctx.moveTo(...at(s.position.x, s.position.z))))
        ctx.closePath()
        ctx.stroke()
    }
    return { start: at(track.samples[0].position.x, track.samples[0].position.z), path }
}

/** Four sheets on one canvas, a quarter each: blank, dot grid, the lap's plan, a type proof. */
export const printCell = { blank: [0, 0], dots: [1, 0], plan: [0, 1], type: [1, 1] } as const
export function prints(track: Track): THREE.CanvasTexture {
    const S = 2048
    const H = S / 2
    const [element, ctx] = canvas(S, S)
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, S, S)
    ctx.fillStyle = 'rgba(60,64,70,0.42)'
    for (let x = 32; x < H; x += 32) for (let y = 32; y < H; y += 32) ctx.fillRect(H + x - 2, y - 2, 4, 4)

    // The plan, drawn across the sheet
    ctx.save()
    ctx.translate(0, H)
    ctx.lineJoin = 'round'
    ctx.strokeStyle = INK
    const plan = trace(ctx, track, 90, 170, H - 180, H - 330)
    ctx.lineWidth = 26
    plan.path()
    ctx.strokeStyle = PAPER
    ctx.lineWidth = 17
    plan.path()
    ctx.strokeStyle = RED
    ctx.lineWidth = 2.5
    ctx.setLineDash([14, 10])
    plan.path()
    ctx.setLineDash([])
    ctx.fillStyle = RED
    ctx.beginPath()
    ctx.arc(...plan.start, 15, 0, 7)
    ctx.fill()
    ctx.fillStyle = INK
    ctx.font = `800 54px ${FACE}`
    ctx.fillText('The Desk', 90, 110)
    ctx.font = `500 30px ${FACE}`
    ctx.fillText(`${Math.round(track.length)} m`, 90, H - 80)
    ctx.restore()

    // The proof
    ctx.save()
    ctx.translate(H, H)
    ctx.fillStyle = INK
    ctx.font = `900 330px ${FACE}`
    ctx.fillText('RC', 70, 400)
    ctx.fillText('NG', 70, 700)
    ctx.fillStyle = RED
    ctx.fillRect(74, 800, 420, 26)
    ctx.restore()
    return texture(element)
}

export interface Key {
    x: number
    z: number
    w: number
    d: number
    label: string
}

/** The key legends, over the whole keyboard (`width` × `depth` m, keys placed from its middle). */
export function legends(keys: Key[], width: number, depth: number): THREE.CanvasTexture {
    const [element, ctx] = canvas(2048, Math.round((2048 * depth) / width))
    const px = 2048 / width
    ctx.fillStyle = '#e8e8e6'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const key of keys) {
        ctx.font = `500 ${(key.label.length > 1 ? 0.42 : 0.85) * px}px ${FACE}`
        ctx.fillText(key.label, (key.x + width / 2) * px, (key.z + depth / 2) * px)
    }
    return texture(element)
}

/** What stands on the desk, darkening it where it meets it: soft pools under and round each thing. 1 = lit. */
export function contact(width: number, depth: number, prints: { x: number; z: number; w: number; d: number; yaw: number; height: number; round?: boolean }[]): THREE.CanvasTexture {
    const px = 5
    const [element, ctx] = canvas(width * px, depth * px)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, element.width, element.height)
    const FAR = element.width * 2
    for (const print of prints) {
        for (const [spread, alpha] of [[Math.min(9, 0.5 + print.height * 0.9), 0.34], [Math.min(2, 0.2 + print.height * 0.25), 0.4]]) {
            ctx.save()
            // Only the blur is wanted: the shape itself is drawn off the canvas, its shadow thrown onto it
            ctx.shadowColor = `rgba(40,24,12,${alpha})`
            ctx.shadowBlur = spread * px * 2
            ctx.shadowOffsetX = FAR
            ctx.translate((print.x + width / 2) * px - FAR, (print.z + depth / 2) * px)
            ctx.rotate(-THREE.MathUtils.degToRad(print.yaw))
            ctx.beginPath()
            if (print.round) ctx.ellipse(0, 0, (print.w / 2) * px, (print.d / 2) * px, 0, 0, 7)
            else ctx.rect((-print.w / 2) * px, (-print.d / 2) * px, print.w * px, print.d * px)
            ctx.fill()
            ctx.restore()
        }
    }
    return texture(element)
}

/** Brown paper over `box` (m), with the lap drawn on it in marker, and what someone doodled beside it. */
export function kraft(track: Track, box: { x: number; z: number; width: number; depth: number }, table: TableDef): THREE.CanvasTexture {
    const px = 26
    const [element, ctx] = canvas(Math.round(box.width * px), Math.round(box.depth * px))
    const [W, H] = [element.width, element.height]
    const random = mulberry32(17)
    ctx.fillStyle = '#b3977a'
    ctx.fillRect(0, 0, W, H)
    // Machine-made: faint ribs along the roll, and fibres every way
    for (let y = 0; y < H; y += 5) {
        ctx.fillStyle = random() < 0.5 ? `rgba(92,60,30,${random() * 0.07})` : `rgba(240,206,158,${random() * 0.08})`
        ctx.fillRect(0, y, W, 2 + random() * 3)
    }
    ctx.lineWidth = 1.5
    for (let i = 0; i < 15000; i++) {
        const [x, y, a, l] = [random() * W, random() * H, (random() - 0.5) * 1.5, 5 + random() * 20]
        ctx.strokeStyle = random() < 0.55 ? `rgba(84,58,34,${0.06 + random() * 0.16})` : `rgba(246,226,196,${0.06 + random() * 0.17})`
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.quadraticCurveTo(x + (Math.cos(a) * l) / 2, y + (Math.sin(a) * l) / 2 + random() * 4 - 2, x + Math.cos(a) * l, y + Math.sin(a) * l)
        ctx.stroke()
    }
    // Where it's been handled: soft dents, light on one side and dark on the other
    for (let i = 0; i < 46; i++) {
        const [x, y, a, l] = [random() * W, random() * H, random() * 3, 120 + random() * 420]
        for (const [off, tone] of [[0, 'rgba(70,42,18,0.16)'], [5, 'rgba(255,230,190,0.2)']] as const) {
            ctx.strokeStyle = tone
            ctx.lineWidth = 5
            ctx.beginPath()
            ctx.moveTo(x + off, y + off)
            ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 24, y + Math.sin(a) * l * 0.5 - 18, x + Math.cos(a) * l + off, y + Math.sin(a) * l + off)
            ctx.stroke()
        }
    }
    const at = (x: number, z: number): [number, number] => [(x - box.x) * px, (z - box.z) * px]
    // Coffee soaks in round the pool, and the mug has stood here before
    const [cx, cy] = at(table.spill.x, table.spill.z)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(table.spill.radius[0] * px, table.spill.radius[1] * px)
    const soak = ctx.createRadialGradient(0, 0, 0.8, 0, 0, 1.4)
    soak.addColorStop(0, 'rgba(74,38,14,0.6)')
    soak.addColorStop(1, 'rgba(74,38,14,0)')
    ctx.fillStyle = soak
    ctx.fillRect(-1.5, -1.5, 3, 3)
    ctx.restore()
    for (const [dx, dz] of [[-17, -9], [-11, 13]]) {
        ctx.strokeStyle = 'rgba(84,44,16,0.42)'
        ctx.lineWidth = 9
        ctx.beginPath()
        ctx.arc(...at(table.mug.x + dx, table.mug.z + dz), 5.5 * px, 0.4, 5.9)
        ctx.stroke()
    }

    // Marker: a line that wanders as a hand does, gone over twice
    ctx.lineCap = ctx.lineJoin = 'round'
    const pen = (points: [number, number][], ink: string, width: number, wobble = 0.1) => {
        for (const pass of [0, 1]) {
            ctx.strokeStyle = ink
            ctx.globalAlpha = pass ? 0.55 : 0.9
            ctx.lineWidth = width * px * (pass ? 0.7 : 1)
            ctx.beginPath()
            points.forEach(([x, z], i) => {
                const [a, b] = at(x + Math.sin(i * 0.9 + pass * 2) * wobble, z + Math.cos(i * 0.7 + pass * 3) * wobble)
                if (i) ctx.lineTo(a, b)
                else ctx.moveTo(a, b)
            })
            ctx.stroke()
        }
        ctx.globalAlpha = 1
    }
    const on = track.samples.filter((s) => s.position.x > box.x + 0.6 && s.position.x < box.x + box.width)
    for (const side of [-1, 1]) pen(on.map((s) => [s.position.x + s.right.x * side * (s.width / 2), s.position.z + s.right.z * side * (s.width / 2)]), INK, 0.5)
    // Which way: a red arrow now and then
    for (let i = 14; i < on.length - 6; i += 20) {
        const { position: p, tangent: t, right: r } = on[i]
        const spot = (f: number, s: number): [number, number] => [p.x + t.x * f + r.x * s, p.z + t.z * f + r.z * s]
        pen([spot(-2.6, 0), spot(0, 0.1), spot(2.6, 0)], RED, 0.42, 0.05)
        pen([spot(0.9, -1.7), spot(2.7, 0), spot(0.9, 1.7)], RED, 0.42, 0.05)
    }
    // Doodles, in the same pen
    const sketch = (x: number, z: number, size: number, lines: [number, number][][], ink = INK) => {
        for (const line of lines) pen(line.map(([a, b]) => [x + a * size, z - b * size]), ink, 0.28, 0.06)
    }
    const arc = (x: number, y: number, r: number, from: number, to: number): [number, number][] => Array.from({ length: 15 }, (_, i) => [x + Math.cos(from + ((to - from) * i) / 14) * r, y + Math.sin(from + ((to - from) * i) / 14) * r])
    const cactus: [number, number][][] = [
        [[-0.28, 0], [-0.3, 1.9], ...arc(0, 2, 0.3, Math.PI, 0), [0.28, 0]],
        [[-0.3, 0.8], [-0.85, 0.85], [-0.95, 1.5], [-0.75, 1.5], [-0.66, 1.1], [-0.3, 1.08]],
        [[0.3, 1.1], [0.85, 1.12], [0.95, 1.8], [0.75, 1.8], [0.66, 1.4], [0.3, 1.36]],
        [[-0.9, 0], [0.9, 0]],
    ]
    const mesa: [number, number][][] = [
        [[-3.2, 0], [-2.2, 0.5], [-1.9, 1.7], [-0.3, 1.8], [-0.1, 1.2], [0.9, 1.15], [1.2, 0.5], [2.9, 0]],
        [[-1.7, 1.4], [-1.75, 0.8]], [[-1.2, 1.5], [-1.2, 0.9]], [[-0.7, 1.5], [-0.72, 0.7]], [[0.3, 0.9], [0.3, 0.5]],
    ]
    for (const doodle of table.doodles) {
        if (doodle.kind === 'cactus') sketch(doodle.x, doodle.z, doodle.size, cactus)
        else if (doodle.kind === 'mesa') sketch(doodle.x, doodle.z, doodle.size, mesa)
        else sketch(doodle.x, doodle.z, doodle.size, [arc(0, 0, 1, 0, 6.4), ...Array.from({ length: 9 }, (_, i): [number, number][] => [1.35, 1.9].map((r) => [Math.cos(i * 0.7) * r, Math.sin(i * 0.7) * r]))], RED)
    }
    return texture(element)
}

/** Packing foam, repeating: charcoal, open pores. */
export function foam(): THREE.CanvasTexture {
    const S = 512
    const [element, ctx] = canvas(S, S)
    const random = mulberry32(29)
    ctx.fillStyle = '#7b7f88'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = random() < 0.6 ? `rgba(18,19,22,${0.15 + random() * 0.4})` : `rgba(160,164,172,${0.08 + random() * 0.22})`
        ctx.beginPath()
        ctx.arc(random() * S, random() * S, 0.8 + random() * 2.2, 0, 7)
        ctx.fill()
    }
    return texture(element, { repeat: true })
}

/** The open photo book, `width` × `depth` m: a frame from Red Mesa bled off the left page, its caption and columns on the right. */
export function spread(width: number, depth: number): THREE.CanvasTexture {
    const [element, ctx] = canvas(2048, Math.round((2048 * depth) / width))
    const [W, H] = [element.width, element.height]
    const out = texture(element)
    const page = () => {
        // The pages turn down into the gutter, and it's dark in there
        const fold = ctx.createLinearGradient(0, 0, W, 0)
        for (const [stop, alpha] of [[0, 0.06], [0.06, 0], [0.4, 0], [0.47, 0.16], [0.5, 0.6], [0.53, 0.16], [0.6, 0], [0.94, 0], [1, 0.06]]) fold.addColorStop(stop, `rgba(48,34,20,${alpha})`)
        ctx.fillStyle = fold
        ctx.fillRect(0, 0, W, H)
    }
    ctx.fillStyle = '#f1ede3'
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = INK
    ctx.font = `900 150px ${FACE}`
    ctx.fillText('RED', W * 0.57, H * 0.17)
    ctx.fillText('MESA', W * 0.57, H * 0.25)
    ctx.fillStyle = RED
    ctx.fillRect(W * 0.573, H * 0.285, 190, 16)
    // Columns, too small to read from a car
    const random = mulberry32(6)
    ctx.fillStyle = 'rgba(40,38,36,0.5)'
    for (const column of [0.573, 0.775])
        for (let y = H * 0.36; y < H * 0.9; y += 19) {
            if (random() < 0.07) continue
            ctx.fillRect(W * column, y, W * 0.175 * (random() < 0.14 ? 0.3 + random() * 0.5 : 0.95 + random() * 0.05), 7)
        }
    page()
    const photo = new Image()
    photo.onload = () => {
        const [w, h] = [photo.width / 2, photo.height / 2]
        const crop = Math.min(w, (h * W * 0.5) / H)
        ctx.drawImage(photo, (w - crop) / 2, 0, crop, h, 0, 0, W / 2, H)
        page()
        out.needsUpdate = true
    }
    photo.src = '/models/worlds/desk-photos.webp'
    return out
}

/** Slide film, four frames long, repeating along u: sprocket holes cut out, a small desert in each frame. */
export function film(): THREE.CanvasTexture {
    const [element, ctx] = canvas(2048, 472)
    const frame = 512 // 38 mm
    const mm = frame / 38
    ctx.fillStyle = '#17130f'
    ctx.fillRect(0, 0, 2048, 472)
    const skies = [['#5d8fc4', '#f2cfa0', '#b4683a', '#8a4526'], ['#c98d63', '#eec79d', '#a8502c', '#6f2f1b'], ['#0c0e14', '#1d212b', '#9a9ca2', '#5f6269'], ['#3b4f86', '#f09a5a', '#9c5330', '#57301f']]
    skies.forEach(([top, horizon, land, near], i) => {
        const [x, y, w, h] = [i * frame + mm, 5.5 * mm, 36 * mm, 24 * mm]
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y, w, h)
        ctx.clip()
        const sky = ctx.createLinearGradient(0, y, 0, y + h * 0.6)
        sky.addColorStop(0, top)
        sky.addColorStop(1, horizon)
        ctx.fillStyle = sky
        ctx.fillRect(x, y, w, h)
        // A mesa or two, then the ground and a road running into it
        ctx.fillStyle = land
        for (const [a, b, rise] of [[0.08, 0.34, 0.3], [0.55, 0.92, 0.2 + i * 0.04]]) {
            ctx.beginPath()
            ctx.moveTo(x + w * (a - 0.04), y + h * 0.62)
            ctx.lineTo(x + w * a, y + h * (0.6 - rise))
            ctx.lineTo(x + w * b, y + h * (0.6 - rise))
            ctx.lineTo(x + w * (b + 0.05), y + h * 0.62)
            ctx.fill()
        }
        ctx.fillStyle = near
        ctx.fillRect(x, y + h * 0.6, w, h * 0.4)
        ctx.fillStyle = land
        ctx.beginPath()
        ctx.moveTo(x + w * 0.5, y + h * 0.6)
        ctx.lineTo(x + w * 0.53, y + h * 0.6)
        ctx.lineTo(x + w * 0.78, y + h)
        ctx.lineTo(x + w * 0.3, y + h)
        ctx.fill()
        ctx.restore()
        ctx.fillStyle = '#e9a13b'
        ctx.font = `600 ${2.1 * mm}px ${FACE}`
        ctx.fillText(`RCNG 400   ${i + 11}`, i * frame + 4 * mm, 34.4 * mm)
    })
    // Eight holes to the frame, each side
    ctx.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 32; i++)
        for (const y of [2, 30.2]) {
            ctx.beginPath()
            ctx.roundRect((i + 0.28) * (frame / 8), y * mm, 2.1 * mm, 2.8 * mm, 0.5 * mm)
            ctx.fill()
        }
    return texture(element, { repeat: true })
}

/** The studio's posters, four side by side: RCNG's own, and one for each lap past the desk (Red Mesa, Mars, the Moon). Seen only out of focus (room.ts). */
export function posters(): THREE.CanvasTexture {
    const [W, H] = [384, 512]
    const [element, ctx] = canvas(W * 4, H)
    const words = (text: string, x: number, y: number, size: number, ink: string) => {
        ctx.fillStyle = ink
        ctx.font = `800 ${size}px ${FACE}`
        ctx.textAlign = 'center'
        ctx.fillText(text, x, y)
    }
    const shape = (fill: string, points: [number, number][], x: number) => {
        ctx.fillStyle = fill
        ctx.beginPath()
        points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, py) : ctx.moveTo(x + px, py)))
        ctx.fill()
    }
    const round = (fill: string, x: number, y: number, r: number) => {
        ctx.fillStyle = fill
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
    }
    ctx.fillStyle = RED
    ctx.fillRect(0, 0, W, H)
    words('RCNG', W / 2, H / 2 + 42, 122, PAPER)
    const lap = (cell: number, sky: string, disc: string, far: string, near: string) => {
        const x = cell * W
        ctx.fillStyle = PAPER
        ctx.fillRect(x, 0, W, H)
        ctx.save()
        ctx.beginPath()
        ctx.rect(x + 22, 22, W - 44, H - 44)
        ctx.clip()
        ctx.fillStyle = sky
        ctx.fillRect(x, 0, W, H)
        round(disc, x + W * 0.64, 168, 62)
        shape(far, [[0, 350], [60, 250], [170, 250], [205, 330], [384, 300], [384, 512], [0, 512]], x)
        shape(near, [[0, 430], [150, 390], [384, 440], [384, 512], [0, 512]], x)
        ctx.restore()
    }
    lap(1, '#efb26a', '#f6e3b8', '#b5502a', '#7a2f1d')
    lap(2, '#e8824f', '#ffd9a8', '#9c3a22', '#4f1c17')
    lap(3, '#191b24', '#5f93c9', '#8d9096', '#c9cbd0')
    return texture(element)
}
