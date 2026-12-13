export type SurfaceId = 'asphalt' | 'dirt' | 'sand' | 'mud' | 'snow' | 'ice'

export interface SurfaceSpec {
    id: SurfaceId
    name: string
    /** Multiplier on the wheel's base friction slip (how much the ground can hold). */
    grip: number
    /** 0..1 — how freely a wheel rolls. Scales engine force and top speed; low = boggy. */
    flow: number
    color: string
}

export const surfaces: Record<SurfaceId, SurfaceSpec> = {
    asphalt: { id: 'asphalt', name: 'Asphalt', grip: 1.0, flow: 1.0, color: '#55565c' },
    dirt: { id: 'dirt', name: 'Dirt', grip: 0.8, flow: 0.88, color: '#9a6b43' },
    sand: { id: 'sand', name: 'Sand', grip: 0.6, flow: 0.55, color: '#e0c38c' },
    mud: { id: 'mud', name: 'Mud', grip: 0.45, flow: 0.5, color: '#5a3f2e' },
    snow: { id: 'snow', name: 'Snow', grip: 0.42, flow: 0.8, color: '#eef2f6' },
    ice: { id: 'ice', name: 'Ice', grip: 0.08, flow: 1.0, color: '#b9e0f0' },
}

export const surfaceIds = Object.keys(surfaces) as SurfaceId[]
