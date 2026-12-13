// Every lap as the garage sees it: name, length, what it's made of and its outline from above,
// read from the MapDef without building the world (no terrain, meshes or physics). The lap
// step's cards are drawn from these.

import type { SurfaceId } from '../../data/surfaces'
import { sampleTrack, trackMix } from '../map/Track'
import type { MapDef } from '../map/types'

type Point = [number, number]

export interface LapPreview {
    id: string
    name: string
    blurb: string
    /** Metres round. */
    length: number
    /** Gravity scale on a car in the air (1: Earth). */
    airGravity: number
    mix: Partial<Record<SurfaceId | 'whoops', number>>
    /**
     * The centre line from above, in metres (x, z): one closed run, or open runs that stop where
     * a gap leaves no road (a short gap is drawn a little wider, to show at a card's size).
     */
    outline: { runs: Point[][]; closed: boolean }
    /** The start line across the road (its two ends). */
    start: [Point, Point]
}

const previews = new Map<string, LapPreview>()

/** A lap's preview (sampled once, then kept). */
export function lapPreview(def: MapDef): LapPreview {
    const kept = previews.get(def.id)
    if (kept) return kept
    const { samples, length, spacing, segmentDistances } = sampleTrack(def.track)
    const m = samples.length
    // A gap is drawn at least 4% of the lap's extent (about 4 px on a card), so a 7 m rift still shows
    const xs = samples.map((s) => s.position.x)
    const zs = samples.map((s) => s.position.z)
    const least = 0.04 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
    const gaps = (def.track.gaps ?? []).map((gap) => {
        const shown = Math.max(gap.length, least)
        const from = segmentDistances[gap.point] + gap.offset - (shown - gap.length) / 2
        return { from: ((from % length) + length) % length, length: shown }
    })
    const inGap = (distance: number) => gaps.some((gap) => (distance - gap.from + length) % length <= gap.length)

    // Walk the lap once from just past a gap (if there is one), breaking the line at each gap
    const first = gaps.length ? (Math.round((gaps[0].from + gaps[0].length) / spacing) + 1) % m : 0
    const every = Math.max(1, Math.round(m / 160))
    const runs: Point[][] = []
    let run: Point[] | null = null
    for (let k = 0; k < m; k++) {
        const sample = samples[(first + k) % m]
        if (inGap(sample.distance)) {
            run = null
            continue
        }
        const next = samples[(first + k + 1) % m]
        const edge = !run || k === m - 1 || inGap(next.distance)
        if (!run) runs.push((run = []))
        if (edge || k % every === 0) run.push([round(sample.position.x), round(sample.position.z)])
    }

    const s = samples[0]
    const half = s.width / 2
    const preview: LapPreview = {
        id: def.id,
        name: def.name,
        blurb: def.blurb,
        length,
        airGravity: def.airGravity ?? 1,
        mix: trackMix(samples),
        outline: { runs, closed: gaps.length === 0 },
        start: [
            [round(s.position.x - s.right.x * half), round(s.position.z - s.right.z * half)],
            [round(s.position.x + s.right.x * half), round(s.position.z + s.right.z * half)],
        ],
    }
    previews.set(def.id, preview)
    return preview
}

const round = (value: number) => Math.round(value * 10) / 10
