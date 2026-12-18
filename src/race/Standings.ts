// The running order. Race tracks only the player's lap, so this keeps every car's own
// progress round the track: metres driven past the start line, unwrapped across laps.
// Each car is fed its track distance (0..length) every frame; a jump back (a respawn at the
// last gate) or the wrong way costs what it should. Cars still behind the line on the grid
// start slightly negative, so the order off the grid is the grid's.
//
// Gaps are times, not distances: each car logs when it first reached every metre of the
// race, so "how far behind" is how long ago the car ahead was where I am now.
//
// A car that has taken the flag (`finish`) ranks ahead of every car still racing, in the order
// they finished, whatever it does on its cool-down lap.

export interface Standing {
    id: number
    /** Metres since the start line, across laps. */
    progress: number
}

interface Entry {
    /** Track distance last frame (0..length). */
    last: number
    progress: number
    /** The furthest it has been, and the time of this frame. */
    furthest: number
    time: number
    /** When it first reached each whole metre, from ORIGIN. */
    reached: number[]
}

/** Progress starts at most half a lap behind the line: metre 0 of the log is that far back. */
export class Standings {
    private readonly entries = new Map<number, Entry>()
    private readonly origin: number
    private ranked: Standing[] = []
    /** Cars home, in flag order. */
    private readonly finished: number[] = []

    constructor(private readonly length: number) {
        this.origin = Math.ceil(length)
    }

    /** Back to the grid. */
    reset(): void {
        this.entries.clear()
        this.ranked = []
        this.finished.length = 0
    }

    /** This car took the flag: its place is fixed (behind any car already home). */
    finish(id: number): void {
        if (!this.finished.includes(id)) this.finished.push(id)
    }

    /** One car's track distance this frame, and the clock (seconds). */
    track(id: number, distance: number, time: number): void {
        const length = this.length
        const entry = this.entries.get(id)
        if (!entry) {
            const progress = distance > length / 2 ? distance - length : distance
            this.entries.set(id, { last: distance, progress, furthest: progress, time, reached: [] })
            return
        }
        let step = distance - entry.last
        if (step > length / 2) step -= length
        if (step < -length / 2) step += length
        const [from, then] = [entry.progress, entry.time]
        entry.progress += step
        entry.last = distance
        entry.time = time
        // Log each new metre, interpolated between the two frames
        if (entry.progress > entry.furthest) {
            for (let m = Math.floor(entry.furthest) + 1; m <= entry.progress; m++) {
                const share = step > 0 ? (m - from) / step : 1
                entry.reached[m + this.origin] = then + Math.max(0, Math.min(1, share)) * (time - then)
            }
            entry.furthest = entry.progress
        }
    }

    forget(id: number): void {
        this.entries.delete(id)
    }

    /** Re-rank (a few times a second is plenty). */
    rank(): Standing[] {
        const home = (id: number) => {
            const index = this.finished.indexOf(id)
            return index < 0 ? Infinity : index
        }
        this.ranked = [...this.entries]
            .map(([id, entry]) => ({ id, progress: entry.progress }))
            .sort((a, b) => {
                const [ha, hb] = [home(a.id), home(b.id)]
                return ha === Infinity && hb === Infinity ? b.progress - a.progress : ha - hb
            })
        return this.ranked
    }

    get order(): readonly Standing[] {
        return this.ranked
    }

    /** 1-based place, or null if the car isn't ranked yet. */
    positionOf(id: number): number | null {
        const index = this.ranked.findIndex((entry) => entry.id === id)
        return index < 0 ? null : index + 1
    }

    /** Metres since the start line, across laps (null if not tracked). */
    progressOf(id: number): number | null {
        return this.entries.get(id)?.progress ?? null
    }

    /** Where on the lap the car is (0..length), or null. */
    distanceOf(id: number): number | null {
        return this.entries.get(id)?.last ?? null
    }

    /** Seconds behind the car one place ahead (and that place), or null when leading or unknown. */
    gapAhead(id: number): { seconds: number; place: number } | null {
        const index = this.ranked.findIndex((entry) => entry.id === id)
        if (index <= 0) return null
        const me = this.entries.get(id)
        const ahead = this.entries.get(this.ranked[index - 1].id)
        if (!me || !ahead) return null
        const then = this.timeAt(ahead, me.progress)
        return then === null ? null : { seconds: Math.max(0, me.time - then), place: index }
    }

    /** Seconds ahead of the car one place behind, or null when last or unknown. */
    gapBehind(id: number): number | null {
        const index = this.ranked.findIndex((entry) => entry.id === id)
        if (index < 0 || index >= this.ranked.length - 1) return null
        const me = this.entries.get(id)
        const behind = this.entries.get(this.ranked[index + 1].id)
        if (!me || !behind) return null
        const then = this.timeAt(me, behind.progress)
        return then === null ? null : Math.max(0, behind.time - then)
    }

    /** A car's laps so far, line to line (seconds): the first starts as it crosses the line off the grid. */
    lapTimes(id: number, laps: number): number[] {
        const entry = this.entries.get(id)
        const out: number[] = []
        if (!entry) return out
        for (let k = 1; k <= laps; k++) {
            const from = this.timeAt(entry, (k - 1) * this.length)
            const to = entry.furthest >= k * this.length ? this.timeAt(entry, k * this.length) : null
            if (from === null || to === null) break
            out.push(to - from)
        }
        return out
    }

    private timeAt(entry: Entry, progress: number): number | null {
        const m = Math.floor(progress)
        const a = entry.reached[m + this.origin]
        const b = entry.reached[m + 1 + this.origin]
        if (a === undefined) return b ?? null
        return b === undefined ? a : a + (b - a) * (progress - m)
    }
}
