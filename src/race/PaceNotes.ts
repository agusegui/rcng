// Pace notes: the lap read as a co-driver would call it. Every bend of the track's centre
// line becomes a call on the rally scale (1 = the tightest, 6 = a flat-out kink) and a
// direction: "2R" is a 2-rated right. Computed once per track from the samples' curvature;
// the pod's nav eye then asks which call is next from wherever the car is.
//
//   curvature ─ smooth (±6 m) ─ runs of one hand (hysteresis on radius; same-hand runs a few
//   metres apart join) ─ split a run where it opens up between two tighter peaks (a long
//   sweeper is called as several corners) ─ drop nudges under 20° ─ grade
//
// Grading is by the tightest radius, which is what sets the speed through the bend.

/** What pace notes need from a track: curvature and distance along it, every `spacing` m. */
export interface CurvedPath {
    readonly samples: readonly { curvature: number; distance: number }[]
    readonly spacing: number
    readonly length: number
}

export interface Corner {
    /** Metres from the start line: where the bend starts, its tightest point, where it ends. */
    entry: number
    apex: number
    exit: number
    /** 1 (hairpin) .. 6 (kink). */
    severity: number
    direction: 'L' | 'R'
    /** "2R". */
    call: string
    /** Degrees turned through the whole bend. */
    angle: number
    /** Tightest radius, metres. */
    radius: number
}

/** A bend starts under this radius, and lasts while under the second (hysteresis). */
const RADIUS_IN = 110
const RADIUS_OUT = 150
const SMOOTH = 6
/** Same-hand bends closer than this are one corner. */
const MERGE = 14
/** Peaks closer than this are one peak. */
const PEAK_WINDOW = 12
/** Two peaks stay two corners only if the bend opens up between them to this share of the lower one's curvature. */
const VALLEY = 0.6
/** …or to this share, when the two peaks are two or more grades apart. */
const VALLEY_GRADES = 0.9
/** Less than this and it's a nudge, not a corner. */
const MIN_ANGLE = 20
/** Upper radius of each grade, 1..5; anything wider is a 6. */
const GRADES = [16, 26, 40, 58, 82]

export const gradeOf = (radius: number): number => {
    const index = GRADES.findIndex((limit) => radius < limit)
    return index < 0 ? 6 : index + 1
}

export function paceNotes(path: CurvedPath): Corner[] {
    const { samples, spacing } = path
    const count = samples.length
    if (count < 8) return []

    // Smooth over ±SMOOTH metres (a box filter round the loop)
    const half = Math.max(1, Math.round(SMOOTH / spacing))
    const smooth = new Float64Array(count)
    for (let i = 0; i < count; i++) {
        let sum = 0
        for (let k = -half; k <= half; k++) sum += samples[(i + k + count) % count].curvature
        smooth[i] = sum / (2 * half + 1)
    }

    // Walk from the straightest sample, so no bend straddles the wrap; `k[step]` is signed
    let start = 0
    for (let i = 1; i < count; i++) if (Math.abs(smooth[i]) < Math.abs(smooth[start])) start = i
    const k = Array.from({ length: count }, (_, step) => smooth[(start + step) % count])

    // Runs of one hand under RADIUS_OUT that reach RADIUS_IN somewhere; same-hand runs a few
    // metres apart are one run (the split below decides whether they're one corner)
    interface Run { from: number; to: number; sign: number }
    const runs: Run[] = []
    let open: (Run & { tight: boolean }) | null = null
    for (let step = 0; step <= count; step++) {
        const value = step < count ? k[step] : 0
        const sign = Math.sign(value)
        if (open && (Math.abs(value) < 1 / RADIUS_OUT || sign !== open.sign)) {
            if (open.tight) runs.push(open)
            open = null
        }
        if (!open && Math.abs(value) >= 1 / RADIUS_OUT && step < count) open = { from: step, to: step, sign, tight: false }
        if (open) {
            open.to = step
            if (Math.abs(value) > 1 / RADIUS_IN) open.tight = true
        }
    }
    const joined: Run[] = []
    for (const run of runs) {
        const last = joined[joined.length - 1]
        if (last && last.sign === run.sign && (run.from - last.to) * spacing < MERGE) last.to = run.to
        else joined.push({ from: run.from, to: run.to, sign: run.sign })
    }

    // A long bend is several corners where it opens up between two tighter stretches: keep
    // each local peak, and fold a peak into its neighbour when the valley between them stays
    // within VALLEY of the lower one
    const window = Math.max(1, Math.round(PEAK_WINDOW / spacing))
    interface Bend { from: number; to: number; sign: number; apex: number; peak: number }
    const bends: Bend[] = []
    for (const run of joined) {
        const tight = (step: number) => Math.abs(k[step]) * (Math.sign(k[step]) === run.sign ? 1 : 0)
        let peaks: number[] = []
        for (let step = run.from; step <= run.to; step++) {
            const value = tight(step)
            if (value < 1 / RADIUS_IN) continue
            let top = true
            for (let j = Math.max(run.from, step - window); j <= Math.min(run.to, step + window) && top; j++) if (tight(j) > value) top = false
            if (top && (!peaks.length || step - peaks[peaks.length - 1] > window)) peaks.push(step)
        }
        if (!peaks.length) continue
        const valley = (a: number, b: number) => {
            let low = a
            for (let j = a; j <= b; j++) if (tight(j) < tight(low)) low = j
            return low
        }
        for (let changed = true; changed && peaks.length > 1; ) {
            changed = false
            for (let p = 0; p < peaks.length - 1; p++) {
                const [a, b] = [peaks[p], peaks[p + 1]]
                // A sweeper that tightens into a hairpin is two calls even if it barely opens up
                const apart = Math.abs(gradeOf(1 / tight(a)) - gradeOf(1 / tight(b))) >= 2
                if (tight(valley(a, b)) > (apart ? VALLEY_GRADES : VALLEY) * Math.min(tight(a), tight(b))) {
                    peaks = peaks.filter((step) => step !== (tight(a) >= tight(b) ? b : a))
                    changed = true
                    break
                }
            }
        }
        let from = run.from
        peaks.forEach((apex, p) => {
            const to = p < peaks.length - 1 ? valley(apex, peaks[p + 1]) : run.to
            bends.push({ from, to, sign: run.sign, apex, peak: tight(apex) })
            from = to + 1
        })
    }

    const at = (step: number) => samples[(start + step) % count].distance
    const turned = (bend: Bend) => {
        let sum = 0
        for (let step = bend.from; step <= bend.to; step++) sum += Math.abs(k[step])
        return (sum * spacing * 180) / Math.PI
    }
    return bends
        .filter((bend) => turned(bend) >= MIN_ANGLE)
        .map((bend) => {
            const radius = 1 / bend.peak
            const severity = gradeOf(radius)
            // Curvature is positive turning left
            const direction = bend.sign > 0 ? 'L' : 'R'
            return {
                entry: at(bend.from),
                apex: at(bend.apex),
                exit: at(bend.to),
                severity,
                direction,
                call: `${severity}${direction}`,
                angle: Math.round(turned(bend)),
                radius: Math.round(radius),
            } satisfies Corner
        })
        .sort((a, b) => a.apex - b.apex)
}

export interface Upcoming {
    corner: Corner
    /** Metres along the track to its apex. */
    distance: number
}

/**
 * The next calls from `distance` (metres from the start line): the first corner whose apex
 * is still ahead, then the one after. A corner stays "next" until the car is past its apex.
 */
export function upcoming(corners: readonly Corner[], distance: number, length: number, out: Upcoming[] = []): Upcoming[] {
    out.length = 0
    if (!corners.length) return out
    let first = corners.findIndex((corner) => corner.apex > distance)
    if (first < 0) first = 0
    for (let k = 0; k < Math.min(2, corners.length); k++) {
        const corner = corners[(first + k) % corners.length]
        let ahead = corner.apex - distance
        while (ahead < 0) ahead += length
        out.push({ corner, distance: ahead })
    }
    return out
}
