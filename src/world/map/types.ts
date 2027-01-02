// Map definitions are plain data. The engine (World) turns one into terrain, road,
// scenery, physics and race gates. Inspired by folio-2025's world, which is authored in
// Blender with naming conventions; here a map is a TypeScript object for now, so a lap
// can be tweaked and reloaded instantly. The same shape could later be filled from
// Blender `ref*` empties or a path drawn in Paper.

import type { DeskDef } from '../desk/types'
import type { SurfaceId } from '../../data/surfaces'

/** A control point of the closed centre line. Attributes carry forward until changed. */
export interface TrackPoint {
    x: number
    z: number
    /** Road height (m). */
    y: number
    /** Road width (m). */
    width?: number
    /** Surface of the road from this point on. */
    surface?: SurfaceId
    /** Extra bank in degrees on top of the automatic corner banking (+ = right edge up). */
    bank?: number
    /** Rolling "whoops" from this point on: bump height (m). 0 turns them off. */
    whoops?: number
}

export interface KickerDef {
    /** Control point the ramp is placed relative to. */
    point: number
    /** Metres after (or before, if negative) that point where the ramp's lip sits. */
    offset: number
    /** Up-ramp length (m). */
    length: number
    height: number
    /** Flat deck after the lip (m). Default 2. */
    table?: number
    /** Landing ramp length (m). Default 1.6 × length. */
    landing?: number
}

/** A stretch of road carried over the ground (a canyon) instead of resting on it. */
export interface BridgeDef {
    /** Control point the span is placed relative to. */
    point: number
    /** Metres after (or before) that point where the span starts. */
    offset: number
    length: number
}

/**
 * A gap in the road: no deck and no road surface, so whatever the ground does there (a rift) is
 * open. Put a kicker before it: a car either clears it or drops in.
 */
export interface GapDef {
    /** Control point the gap is placed relative to. */
    point: number
    /** Metres after (or before) that point where the gap starts. */
    offset: number
    length: number
}

export interface SectorDef {
    name: string
    /** Control-point index where the sector starts (sector 0 starts at the start line). */
    fromPoint: number
}

export interface TrackDef {
    /**
     * The lap laid over things that are already there (The Desk): no road is drawn, only its two edges
     * as strips of tape this colour, and its relief, trails and kerbs stay off.
     */
    tape?: string
    /**
     * Exact heights along the lap, in place of the control points' `y`: straight runs between entries
     * (metres past a control point), so a ramp is a flat board and a book's cover is level.
     */
    profile?: { point: number; offset: number; y: number }[]
    /** A car this far (m) under the road has come off it. Default 4. */
    sunk?: number
    points: TrackPoint[]
    /** Metres after point 0 where the start/finish line sits. */
    startOffset: number
    /** Automatic banking: degrees per (1/m) of curvature, clamped to maxBank. */
    bankGain: number
    maxBank: number
    sectors: SectorDef[]
    kickers: KickerDef[]
    bridges?: BridgeDef[]
    gaps?: GapDef[]
    /** Road colours per surface, over the desert defaults (Track.ts `roadColors`). */
    colors?: Partial<Record<SurfaceId, string>>
    /** ?trail: stretches of the road with another surface (a mud hole in the dirt), metres from the start line. */
    patches?: { at: number; length: number; surface: SurfaceId }[]
    /** ?trail: nature standing in the trail (a rock outcrop, a cactus): the road splits round it. */
    islands?: IslandDef[]
}

export interface IslandDef {
    /** Metres from the start line. */
    distance: number
    /** Metres right of the centre line. */
    lateral: number
    /** How much room it takes (m): cars keep this far from its centre. */
    radius: number
    kind: 'outcrop' | 'saguaro' | 'barrel'
}

export interface MesaDef {
    x: number
    z: number
    radius: number
    height: number
}

export interface WaterwayDef {
    /** Polyline the creek follows; the last point may end in a pond. */
    points: [number, number][]
    width: number
    depth: number
    /** Water surface height. */
    level: number
    pond?: { x: number; z: number; radius: number; depth: number }
}

/** Smooth rounded hill (cosine falloff). */
export interface MoundDef {
    x: number
    z: number
    radius: number
    height: number
}

/** An impact crater: a bowl sunk `depth` below the ground inside a raised rim `rim` high. */
export interface CraterDef {
    x: number
    z: number
    /** Centre to the crest of the rim (m). */
    radius: number
    depth: number
    rim: number
}

/** A dry canyon carved along a polyline: steep walls, `depth` deep, `width` across the floor. */
export interface CanyonDef {
    points: [number, number][]
    width: number
    depth: number
    /** Fraction of its length each open end ramps up over. Default 0.22: shorter is steeper. */
    taper?: number
    /** Across how many metres each wall falls. Default 3, near-sheer; wider draws cleaner on the grid. */
    wall?: number
}

/** Parallel dune ridges inside a soft circle, crests running across `direction` (degrees). */
export interface DuneFieldDef {
    x: number
    z: number
    radius: number
    height: number
    wavelength: number
    direction: number
}

/** A frozen lake: ground levelled to `level` inside a wobbly outline, its cover `surface`. */
export interface LakeDef {
    x: number
    z: number
    radius: number
    level: number
    surface: SurfaceId
}

/** Off-road ground inside the circle reads as `surface` (soft-edged by noise). */
export interface ZoneDef {
    x: number
    z: number
    radius: number
    surface: SurfaceId
}

/** Terrain colours, over the desert defaults (Terrain.ts `palette`). */
export type TerrainColor = 'sand' | 'sandShade' | 'hardpan' | 'rock' | 'rockBand' | 'mesaTop' | 'mud' | 'ice' | 'snow' | 'basalt'

export interface TerrainDef {
    /** Side length of the square play area (m). */
    size: number
    /** Heightfield cells per side (physics and render share the grid). */
    cells: number
    hills: { amplitude: number; scale: number }
    /** Raised rim that closes the play area. */
    rim: { start: number; height: number }
    mesas: MesaDef[]
    mounds: MoundDef[]
    creek?: WaterwayDef
    craters?: CraterDef[]
    canyons?: CanyonDef[]
    dunes?: DuneFieldDef[]
    lakes?: LakeDef[]
    /** Ground-cover zones, checked before the base/patch cover. */
    zones?: ZoneDef[]
    /** Off-road ground cover. */
    ground: { base: SurfaceId; patches: SurfaceId; patchAmount: number }
    palette?: Partial<Record<TerrainColor, string>>
    /** No ground at all, neither drawn nor solid: the lap brings its own (MapDef.desk). */
    none?: boolean
}

export interface EnvironmentDef {
    /** In a room: no stars, moon or sun disc on the sky, a darker night for its lamps to light, and this much reflected from the room (World's environment map) by day. */
    indoor?: { reflection: number }
    skyTop: string
    skyHorizon: string
    fog: { color: string; near: number; far: number }
    sun: {
        color: string
        intensity: number
        direction: [number, number, number]
        /** How far off the light stands (m, default 40): taller things than that need more to cast whole shadows. */
        distance?: number
    }
    hemisphere: { sky: string; ground: string; intensity: number }
    /** Flat discs on the sky dome (a far sun, moons), by direction from the ground. */
    bodies?: { direction: [number, number, number]; size: number; color: string }[]
    /**
     * Whether the day turns here (render/DayCycle: system theme, clock, H). Default true; false keeps
     * this sky's own light, as on a world whose sun and moons are painted on its sky (`bodies`).
     */
    cycle?: boolean
}

export interface SceneryDef {
    rocks: number
    cacti: number
    shrubs: number
    palms: number
    backdropMesas: number
    /** Rock, backdrop and tyre-wall colours, over the desert ones. */
    rockColors?: string[]
    backdropColors?: string[]
    tireColors?: string[]
    /** The start straight's grandstand. Default true. */
    grandstand?: boolean
    /** Props from a Blender kit (/models/worlds/<kit>.glb), instanced. */
    kit?: KitDef
    /** ?trail: the props the trails bring (art/worlds/build_desert.py), in place of `kit` and the procedural cacti. */
    trailKit?: KitDef
}

/**
 * A world's prop kit: one glb whose top-level nodes are props, each placed by rules. `scatter`
 * spreads `count` of a prop over free ground (`near` keeps them within `radius` of a point);
 * `at` puts one at an exact spot (y from the terrain, `yaw` in degrees).
 */
export interface KitDef {
    url: string
    /** `along`: only within that many metres past `clearance` from the road edge, so nature lines the route */
    scatter?: { prop: string; count: number; clearance: number; scale: [number, number]; near?: { x: number; z: number; radius: number }; along?: number; collide?: boolean }[]
    at?: { prop: string; x: number; z: number; yaw: number; scale?: number; collide?: boolean }[]
}

export interface MapDef {
    id: string
    name: string
    /** One line of lore for the HUD. */
    tagline: string
    /** A few words for its card in the garage's lap step (two short lines at most). */
    blurb: string
    seed: number
    terrain: TerrainDef
    track: TrackDef
    environment: EnvironmentDef
    scenery: SceneryDef
    /** The garage tent, set back from the road and opening toward it. */
    paddock?: PaddockDef
    /** The lap's own start arch and paddock, built in Blender (src/world/sets.ts). Without it, the procedural gantry and tent. */
    sets?: SetsDef
    /** Gravity scale on a car with no wheel on the ground: < 1 floats the jumps (low-g worlds). */
    airGravity?: number
    /** The lap stands on a desk (src/world/desk): its top and the things on it, in place of terrain and scenery. */
    desk?: DeskDef
    /** Below `floor`, the car is wrecked before it goes back (the edge of a desk), not just put back. */
    deadly?: boolean
    /** A car below this height is out (a crater bowl, a canyon floor) and goes back on the road. Default −20. */
    floor?: number
}

export interface PaddockDef {
    /** Along the track from the start line (m). */
    distance: number
    /** -1 = left of the direction of travel, 1 = right. */
    side: -1 | 1
    /** From the road edge to the tent's centre (m). */
    offset: number
    /** The ground it stands on, where that isn't the road's height (m). */
    y?: number
    /** Turned from facing the road (°). */
    turn?: number
    /** The garage's view of the car, where the lap has a better one: how far down it looks (°) and from how far (m). */
    view?: { pitch: number; distance: number }
}

export interface SetsDef {
    /** /models/sets/<lap>.glb: top-level pieces 'arch' and 'paddock'. */
    url: string
    /** How bright the set's lamps burn where the day doesn't turn (`cycle: false`). Default 0; under the cycle, night lights them. */
    glow?: number
}

/** A circle of terrain levelled to one height (tent pads), blended back over `blend` m. */
export interface FlatPad {
    x: number
    z: number
    radius: number
    blend: number
    height: number
}
