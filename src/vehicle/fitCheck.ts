// Dev check: does every engine combination fit its bay? Assembles each block × intake ×
// turbo exactly as the car would (PartsVisual, plumbing included) and tests every vertex,
// in chassis space, against the bay's envelope (vehicles.ts `bay.fit`): its rear and front
// walls, the side walls, and the closed hood's underside. Pipes are allowed through the
// floor (that's where downpipes go), nothing else is. The cams only repaint, so street
// cams stand in for all three.
//
//   await rcng.fitCheck()            every car: one line each, the closest any part comes to each surface
//   await rcng.fitCheck('wedge03')   one car

import * as THREE from 'three/webgpu'
import { blockOrder, families, intakeOrder } from '../data/engines'
import { turboOrder, turbos } from '../data/parts'
import { vehicleOrder, vehicles, type VehicleId } from '../data/vehicles'
import { loadEngines } from './assets'
import { PartsVisual } from './PartsVisual'

function table(points: [number, number][], x: number): number {
    if (x <= points[0][0]) return points[0][1]
    for (let i = 1; i < points.length; i++) {
        const [x0, y0] = points[i - 1]
        const [x1, y1] = points[i]
        if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
    return points[points.length - 1][1]
}

/** Chassis terms: the rear wall is the firewall up front, the tail in the Safari's rear bay. */
const surfaces = ['hood', 'side wall', 'rear wall', 'front wall', 'floor'] as const

export interface FitResult {
    car: VehicleId
    combos: number
    /** Smallest clearance found to each surface (m; negative = poking through by that much), and where. */
    clearance: Record<(typeof surfaces)[number], { gap: number; where: string }>
    clashes: string[]
}

const point = new THREE.Vector3()

export async function fitCheck(only?: VehicleId): Promise<FitResult[]> {
    const results: FitResult[] = []
    for (const car of only ? [only] : vehicleOrder) {
        const spec = vehicles[car]
        const fit = spec.bay?.fit
        const library = await loadEngines(car)
        if (!fit || !library) continue
        const visual = new PartsVisual(library, spec)
        const root = new THREE.Group()
        root.add(visual.mount)
        const clearance = Object.fromEntries(surfaces.map((surface) => [surface, { gap: Infinity, where: '' }])) as FitResult['clearance']
        const result: FitResult = { car, combos: 0, clearance, clashes: [] }
        for (const block of blockOrder)
            for (const intake of intakeOrder)
                for (const turboId of turboOrder) {
                    const engine = { block, cams: 'street' as const, intake }
                    visual.set(engine, turbos[turboId], families[car].cams.street.cover)
                    root.updateMatrixWorld(true)
                    result.combos++
                    const combo = `${block}/${intake}/${turboId}`
                    let worst = Infinity
                    let worstPart = ''
                    visual.mount.traverse((child) => {
                        const mesh = child as THREE.Mesh
                        if (!mesh.isMesh) return
                        const pipes = mesh.name === 'plumbing'
                        const position = mesh.geometry.getAttribute('position')
                        for (let i = 0; i < position.count; i++) {
                            point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
                            const gaps = [
                                table(fit.ceiling, point.x) - point.y,
                                table(fit.half, point.x) - Math.abs(point.z),
                                point.x - fit.x[0],
                                fit.x[1] - point.x,
                                pipes ? Infinity : point.y - (spec.bay!.engine.y - 0.001),
                            ]
                            const part = mesh.name || mesh.parent?.name || '?'
                            gaps.forEach((value, k) => {
                                const best = clearance[surfaces[k]]
                                if (value < best.gap) Object.assign(best, { gap: value, where: `${combo}: ${part}` })
                            })
                            const gap = Math.min(...gaps)
                            if (gap < worst) {
                                worst = gap
                                worstPart = `${part} (${surfaces[gaps.indexOf(gap)]})`
                            }
                        }
                    })
                    if (worst < 0) result.clashes.push(`${combo}: ${worstPart} by ${(-worst * 100).toFixed(1)} cm`)
                }
        results.push(result)
        const gaps = surfaces.map((surface) => `${surface} ${(clearance[surface].gap * 100).toFixed(1)}`).join(' · ')
        console.log(`[fit] ${car}: ${result.combos} combos, ${result.clashes.length ? `${result.clashes.length} CLASH` : 'all clear'}; closest (cm) ${gaps}`)
        for (const clash of result.clashes) console.warn(`[fit] ${car} ${clash}`)
    }
    return results
}
