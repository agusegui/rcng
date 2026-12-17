// The road cameras' settings. Each road view (C flips chase ↔ iso) keeps its own: how steeply it
// looks down at the car, from how far, through how wide a lens, how low the car sits on the screen
// (the road ahead gets the rest) and how far round from behind it looks. The camera panel (Esc on
// the road) sets them by orbiting the live view; this device remembers only what differs from the
// defaults, so a better default still reaches every setting nobody touched.

export type DriveView = 'iso' | 'chase'

export interface RoadView {
    /** Down to the car (°): 0 level with it, 90 straight overhead. */
    pitch: number
    /** From the car (m). */
    distance: number
    /** The lens, top to bottom (°). */
    fov: number
    /** How low the car sits: 0 mid-screen, 1 on the bottom edge. The road ahead gets the screen above it. */
    ahead: number
    /** Round from straight behind the car (chase) or from the map's diagonal (iso), ° (+: to its right). */
    side: number
}

export type ViewSetting = keyof RoadView

export const viewDefaults: Readonly<Record<DriveView, Readonly<RoadView>>> = {
    // ~40° down from 54 m through a 22° lens: it reads nearly flat
    iso: { pitch: 39.6, distance: 54, fov: 22, ahead: 0, side: 0 },
    // Low and long: the car in the lower third, the road out to the haze above it
    chase: { pitch: 22, distance: 12.5, fov: 48, ahead: 0.42, side: 0 },
}

/** What each setting can be set to, per view: [min, max]. */
export const viewRange: Readonly<Record<DriveView, Readonly<Record<ViewSetting, readonly [number, number]>>>> = {
    iso: { pitch: [20, 80], distance: [30, 90], fov: [14, 40], ahead: [0, 0.7], side: [-180, 180] },
    chase: { pitch: [4, 70], distance: [5, 30], fov: [30, 80], ahead: [0, 0.75], side: [-90, 90] },
}

const KEY = 'rcng.camera'
const settings: ViewSetting[] = ['pitch', 'distance', 'fov', 'ahead', 'side']

/** A setting held to its range (the iso view's side wraps round). */
export function fitSetting(kind: DriveView, name: ViewSetting, value: number): number {
    const [min, max] = viewRange[kind][name]
    if (name === 'side' && max - min >= 360) return ((((value - min) % 360) + 360) % 360) + min
    return Math.min(max, Math.max(min, value))
}

/** Both views as this device left them: the defaults, with what was changed on top. */
export function loadViews(): Record<DriveView, RoadView> {
    const views = { iso: { ...viewDefaults.iso }, chase: { ...viewDefaults.chase } }
    let saved: Partial<Record<DriveView, Partial<RoadView>>> = {}
    try {
        saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
    } catch {
        saved = {}
    }
    for (const kind of ['iso', 'chase'] as const) {
        for (const name of settings) {
            const value = saved[kind]?.[name]
            if (typeof value === 'number' && Number.isFinite(value)) views[kind][name] = fitSetting(kind, name, value)
        }
    }
    return views
}

/** Remember what differs from the defaults (nothing stored when nothing does). */
export function saveViews(views: Record<DriveView, RoadView>): void {
    const changed: Partial<Record<DriveView, Partial<RoadView>>> = {}
    for (const kind of ['iso', 'chase'] as const) {
        for (const name of settings) {
            if (Math.abs(views[kind][name] - viewDefaults[kind][name]) < 1e-6) continue
            ;(changed[kind] ??= {})[name] = Math.round(views[kind][name] * 1000) / 1000
        }
    }
    try {
        if (Object.keys(changed).length) localStorage.setItem(KEY, JSON.stringify(changed))
        else localStorage.removeItem(KEY)
    } catch {
        // private mode: the settings last as long as the page
    }
}

/** Is the view as it ships? */
export function isDefault(kind: DriveView, view: RoadView): boolean {
    return settings.every((name) => Math.abs(view[name] - viewDefaults[kind][name]) < 1e-6)
}
