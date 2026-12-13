import type { SurfaceId } from './surfaces'

export type TireId = 'street' | 'allTerrain' | 'mudTerrain' | 'sandPaddle'
export type TreadStyle = 'street' | 'allTerrain' | 'mudTerrain' | 'paddle'

export interface TireSpec {
    id: TireId
    /** Card code, in the spirit of the vintage stat cards on the Paper board. */
    code: string
    name: string
    tagline: string
    /** Metres. Drives both the physics wheel radius and the visual scale. */
    radius: number
    width: number
    /** Per-surface multiplier on surface grip → wheel friction slip. */
    grip: Record<SurfaceId, number>
    /** Per-surface multiplier on surface flow → engine force & top speed (flotation / rolling). */
    flow: Record<SurfaceId, number>
    /** Multiplier on side-friction stiffness: stiff sidewalls corner harder, tall soft ones slide. */
    lateral: number
    tread: TreadStyle
    /** glTF exported from Blender. Falls back to a procedural tire while missing. */
    model?: string
}

export const tires: Record<TireId, TireSpec> = {
    street: {
        id: 'street',
        code: 'A1',
        name: 'Street',
        tagline: 'Sticky on tarmac, lost everywhere else.',
        radius: 0.38,
        width: 0.26,
        grip: { asphalt: 1.2, dirt: 0.75, sand: 0.55, mud: 0.45, snow: 0.6, ice: 0.9 },
        flow: { asphalt: 1.1, dirt: 0.95, sand: 0.7, mud: 0.6, snow: 0.85, ice: 1 },
        lateral: 1.2,
        tread: 'street',
        model: '/models/tires/street.glb',
    },
    allTerrain: {
        id: 'allTerrain',
        code: 'B2',
        name: 'All-Terrain',
        tagline: 'Never the best, never stuck.',
        radius: 0.42,
        width: 0.3,
        grip: { asphalt: 1.0, dirt: 1.0, sand: 0.9, mud: 0.85, snow: 1.0, ice: 1.0 },
        flow: { asphalt: 1.0, dirt: 1.0, sand: 0.9, mud: 0.85, snow: 1.0, ice: 1.0 },
        lateral: 1.0,
        tread: 'allTerrain',
        model: '/models/tires/allTerrain.glb',
    },
    mudTerrain: {
        id: 'mudTerrain',
        code: 'C3',
        name: 'Mud-Terrain',
        tagline: 'Deep lugs that dig and self-clean.',
        radius: 0.45,
        width: 0.33,
        grip: { asphalt: 0.85, dirt: 1.1, sand: 0.95, mud: 1.4, snow: 1.05, ice: 0.9 },
        flow: { asphalt: 0.92, dirt: 1.0, sand: 0.95, mud: 1.3, snow: 1.0, ice: 1.0 },
        lateral: 0.85,
        tread: 'mudTerrain',
        model: '/models/tires/mudTerrain.glb',
    },
    sandPaddle: {
        id: 'sandPaddle',
        code: 'D4',
        name: 'Sand Paddle',
        tagline: 'Scoops dunes, hates the road.',
        radius: 0.44,
        width: 0.38,
        grip: { asphalt: 0.6, dirt: 0.85, sand: 1.55, mud: 0.9, snow: 0.8, ice: 0.6 },
        flow: { asphalt: 0.85, dirt: 0.95, sand: 1.6, mud: 1.05, snow: 0.95, ice: 1.0 },
        lateral: 0.7,
        tread: 'paddle',
        model: '/models/tires/sandPaddle.glb',
    },
}

export const tireOrder: TireId[] = ['street', 'allTerrain', 'mudTerrain', 'sandPaddle']
