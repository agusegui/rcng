import type { DrivenAxle } from './drivetrain'

export type SuspensionState = 'low' | 'mid' | 'high'

export interface Vec3 {
    x: number
    y: number
    z: number
}

export interface BoxCollider {
    halfExtents: [number, number, number]
    position: Vec3
    /** Only the first collider carries mass; the rest are shape-only (folio convention). */
    mass?: number
    centerOfMass?: Vec3
}

/**
 * Everything the physics needs to know about a vehicle body.
 * Defaults are folio-2025's tuning (Bruno Simon, MIT) — the feel we want to keep.
 */
export type VehicleId = 'buggy01' | 'safari02' | 'wedge03' | 'trail04' | 'hatch05' | 'ridge06'

export interface VehicleSpec {
    id: VehicleId
    /** Card code, like the tire cards (B = buggy, S = safari). */
    code: string
    name: string
    tagline: string
    /** One line for the garage card: where the engine sits, what the body is. */
    layout: string
    /** glTF of the body (no wheels). Falls back to a procedural placeholder while missing. */
    model?: string
    /**
     * The engine bay (docs/ASSET_CONTRACT.md, "Engine bay"): where the engine's origin sits
     * (its base centre on the bay floor, chassis space, y = height above ground − 1.085; yaw π
     * mounts it backwards, π/2 sideways with its front to the car's left), and how far the `<id>_hood` pivot turns about its local z to
     * open (+ lifts a front-hinged hood's nose, − lifts a rear lid's tail). `rear`: the
     * showroom turns the car round to show it.
     */
    bay?: {
        engine: { x: number; y: number; yaw: number }
        hoodOpen: number
        rear?: boolean
        /**
         * The space an engine may fill, chassis space: `x` firewall → front wall, `half` the
         * walls' inner faces ([x, half-width] stations), `ceiling` the closed hood's underside
         * ([x, y] stations). Every engine part is built inside it with 1 cm to spare
         * (art/engines/build_engines.py) and the assembled engine and pipes are re-checked
         * against it at runtime (`rcng.fitCheck()`).
         */
        fit: { x: [number, number]; half: [number, number][]; ceiling: [number, number][] }
    }
    /**
     * Where the exhaust leaves at the tail: chassis points at each pipe's open end (pipes
     * point backwards, −x), and their radius. Tips styled by the fitted turbo slide over
     * them (Plumbing.ts); `pipe` (m) draws a tailpipe that long for a body without one.
     */
    exhaust?: { tips: [number, number, number][]; radius: number; pipe?: number }
    /**
     * Arsenal hardpoints (data/arsenal.ts, docs/ASSET_CONTRACT.md "Arsenal"), chassis space: `gun` is
     * the swivel seat the gun turns on; `rockets` the clamp (bottom centre) of each pod, left then
     * right, pods pointing +x; `bombs` where a dropped bomb leaves the car. The brackets that carry
     * them are the car's own (`<id>_mount_*` in public/models/arsenal/<id>.glb).
     */
    arms?: { gun: [number, number, number]; rockets: [number, number, number][]; bombs: [number, number, number] }
    chassis: {
        friction: number
        colliders: BoxCollider[]
    }
    drive: {
        steeringAmplitude: number
        engineForceAmplitude: number
        /** Extra force while a turbo charge burns: ×(1 + boostMultiplier × turbo gain). */
        boostMultiplier: number
        /**
         * Soft top speed (folio units) off boost, and while a charge burns. The stock car is meant to
         * be quick by itself (raised with the force, the grip and the brakes on 2026-12-29); parts and
         * charges multiply from there.
         */
        topSpeed: number
        topSpeedBoost: number
        brakeAmplitude: number
        idleBrake: number
        reverseBrake: number
        /** Extra coasting brake on boggy ground, scaled by (1 - flow). */
        coastDrag: number
        /**
         * The axle the engine drives in 2H (data/drivetrain.ts); 4L locks the other one in too.
         * Rear on the inline, flat, rotary and vee layouts, front on the transverse fours.
         */
        axle: DrivenAxle
    }
    wheels: {
        /** +x forward, +y up, +z right. Mirrored to the four corners. */
        offset: Vec3
        frictionSlip: number
        maxSuspensionForce: number
        maxSuspensionTravel: number
        sideFrictionStiffness: number
        suspensionCompression: number
        suspensionRelaxation: number
        suspensionHeights: Record<SuspensionState, number>
        suspensionStiffness: Record<SuspensionState, number>
        /**
         * Jump (Space): upward velocity change along the chassis up axis, through the centre of
         * mass (a quarter for each wheel in contact), so every car hops level
         * (VehiclePhysics.jump). Replaces folio's 1 m suspension extension, which a visible
         * linkage can't follow.
         */
        jumpVelocity: number
        /** Visual wheel travel the suspension rig can follow, chassis space (metres). */
        visual: {
            /** Wheel-centre height at rest (chassis space). Matches the rig's kingpin in Blender. */
            restY: number
            bump: number
            droop: number
        }
    }
}

export const buggy01: VehicleSpec = {
    id: 'buggy01',
    code: 'B1',
    name: 'Buggy 01',
    tagline: 'Open-top, long travel, rides over everything.',
    layout: 'Front engine · open tub · 2.13 m wheelbase',
    model: '/models/buggy01.glb',
    // Bay floor 0.80 m, under a rear-hinged hood with a scoop (the blower sits under it, clear of the lid)
    bay: {
        engine: { x: 0.78, y: -0.285, yaw: 0 },
        hoodOpen: 1.05,
        fit: { x: [0.4, 1.16], half: [[0.4, 0.458], [1.2, 0.458]], ceiling: [[0.4, 0.129], [1.2, 0.08]] },
    },
    exhaust: { tips: [[-1.7, -0.465, 0.45]], radius: 0.03, pipe: 0.45 },
    arms: { gun: [-0.55, 0.72, 0], rockets: [[-0.92, 0.435, -0.8], [-0.92, 0.435, 0.8]], bombs: [-1.82, 0.065, 0] },
    chassis: {
        friction: 0.4,
        colliders: [
            // Tub. Folio's mass and low center of mass are kept; the box is stretched to the
            // Buggy 01 turnaround (≈3.2 m long, 2.0 m wheelbase).
            { halfExtents: [1.6, 0.36, 0.85], position: { x: 0, y: -0.12, z: 0 }, mass: 2.5, centerOfMass: { x: 0, y: -0.5, z: 0 } },
            // Roll cage — what the buggy lands on when it rolls
            { halfExtents: [0.6, 0.18, 0.62], position: { x: -0.3, y: 0.55, z: 0 } },
        ],
    },
    drive: {
        steeringAmplitude: 0.5,
        engineForceAmplitude: 377,
        boostMultiplier: 1.2,
        topSpeed: 12,
        topSpeedBoost: 20.8,
        brakeAmplitude: 48,
        idleBrake: 0.06,
        reverseBrake: 0.4,
        coastDrag: 0.35,
        axle: 'rear',
    },
    wheels: {
        // Measured from the Buggy 01 turnaround at a 0.42 m tire: wheelbase 2.13 m, track 1.67 m.
        // (Folio's toy car uses x 0.9, z 0.75.) Blender places the wheel arches on these points.
        offset: { x: 1.065, y: 0, z: 0.83 },
        frictionSlip: 1.26,
        maxSuspensionForce: 150,
        maxSuspensionTravel: 2,
        sideFrictionStiffness: 3,
        suspensionCompression: 10,
        suspensionRelaxation: 2.7,
        // low = folio's driving suspension (unchanged). mid/high are folio's hydraulics,
        // shortened so the extended equilibrium stays inside the rig's 0.34 m droop:
        // mid ≈ +0.24 m per corner (lowrider pose), high ≈ +0.29 m (jump crouch-and-hold).
        suspensionHeights: { low: 0.88, mid: 1.05, high: 1.06 },
        suspensionStiffness: { low: 20, mid: 30, high: 40 },
        // Tuned to folio's hop: apex ≈ 1.86 m above rest (measured in-sim, 2026-12-11).
        jumpVelocity: 6.15,
        visual: { restY: -0.665, bump: 0.2, droop: 0.34 },
    },
}

/**
 * Safari 02: a lifted rear-engine rally coupe (Paper board, Car 02). Same suspension
 * geometry and rest height as Buggy 01, so the rig and the tire lineup are shared; what
 * changes is the body: longer wheelbase, narrower track, a closed cabin, and the engine
 * behind the rear axle, which moves the centre of mass back. It's a little quicker and
 * steadier at speed and swings its tail more when provoked.
 */
export const safari02: VehicleSpec = {
    id: 'safari02',
    code: 'S2',
    name: 'Safari 02',
    tagline: 'Rear-engine rally coupe. Fast, and the tail wants to lead.',
    layout: 'Rear engine · steel coupe · 2.30 m wheelbase',
    model: '/models/safari02.glb',
    // Turned round behind the rear axle, a little small and sunk into the 0.60 m floor so a
    // blower stays under the fastback; the lid is hinged at the roof
    bay: {
        engine: { x: -1.63, y: -0.485, yaw: Math.PI },
        hoodOpen: -0.8,
        rear: true,
        fit: {
            x: [-1.948, -1.312],
            half: [[-1.96, 0.341], [-1.91, 0.408], [-1.76, 0.438], [-1.3, 0.438]],
            ceiling: [[-1.96, -0.054], [-1.91, -0.015], [-1.76, 0.025], [-1.3, 0.027]],
        },
    },
    exhaust: { tips: [[-2.07, -0.54, -0.52], [-2.07, -0.54, 0.52]], radius: 0.035 },
    arms: { gun: [-0.36, 0.795, 0], rockets: [[-0.4, 0.581, -0.53], [-0.4, 0.581, 0.53]], bombs: [-2.2, -0.565, 0] },
    chassis: {
        friction: 0.4,
        colliders: [
            // Lower body: bumper to bumper, floor to beltline. Centre of mass 0.15 m behind mid-wheelbase
            // (~57% on the rear axle): enough to swing the tail without sitting on the rear bump stops.
            { halfExtents: [2.02, 0.3, 0.86], position: { x: -0.07, y: -0.2, z: 0 }, mass: 2.5, centerOfMass: { x: -0.08, y: -0.5, z: 0 } },
            // Greenhouse up to the roof — what it lands on when it rolls (rack + spare ride above)
            { halfExtents: [0.75, 0.18, 0.62], position: { x: -0.35, y: 0.29, z: 0 } },
        ],
    },
    drive: {
        steeringAmplitude: 0.46,
        engineForceAmplitude: 402,
        boostMultiplier: 1.2,
        topSpeed: 13,
        topSpeedBoost: 22.5,
        brakeAmplitude: 48,
        idleBrake: 0.06,
        reverseBrake: 0.4,
        coastDrag: 0.35,
        axle: 'rear',
    },
    wheels: {
        // Measured from the Safari 02 turnaround: wheelbase 2.30 m, track 1.60 m.
        offset: { x: 1.15, y: 0, z: 0.8 },
        frictionSlip: 1.26,
        maxSuspensionForce: 150,
        maxSuspensionTravel: 2,
        sideFrictionStiffness: 3,
        suspensionCompression: 10,
        suspensionRelaxation: 2.7,
        suspensionHeights: { low: 0.88, mid: 1.05, high: 1.06 },
        suspensionStiffness: { low: 20, mid: 30, high: 40 },
        jumpVelocity: 6.15,
        visual: { restY: -0.665, bump: 0.2, droop: 0.34 },
    },
}

/**
 * Wedge 03: an 80s wedge off-road coupe (Paper board, Car 03) with a rotary up front. Same rest
 * height and rig layout as the others, but the widest track of the three (1.78 m, tyres
 * standing proud of the body) and a short 2.25 m wheelbase. The engine ahead of the front
 * axle loads the nose: it turns in a little lazily, never swaps ends, and has the best top end.
 */
export const wedge03: VehicleSpec = {
    id: 'wedge03',
    code: 'W3',
    name: 'Wedge 03',
    tagline: 'Rotary wedge. Wide, planted, flat out in a straight line.',
    layout: 'Front engine · wedge coupe · 2.25 m wheelbase',
    model: '/models/wedge03.glb',
    // Bay floor 0.60 m, x 1.13–1.795, ±0.40 wide (built by the Wedge 03 session)
    bay: {
        engine: { x: 1.43, y: -0.485, yaw: 0 },
        hoodOpen: 0.9,
        fit: { x: [1.145, 1.78], half: [[1.1, 0.385], [1.8, 0.385]], ceiling: [[1.13, 0.1322], [1.257, 0.129], [1.84, -0.041]] },
    },
    exhaust: { tips: [[-1.86, -0.42, -0.52], [-1.86, -0.42, 0.52]], radius: 0.032 },
    arms: { gun: [-0.25, 0.525, 0], rockets: [[-1.46, 0.465, -0.6], [-1.46, 0.465, 0.6]], bombs: [-1.95, -0.525, 0] },
    chassis: {
        friction: 0.4,
        colliders: [
            // Lower body: bumper to bumper, floor to belt. Centre of mass 0.13 m ahead of mid-wheelbase
            // (the rotary sits over the front axle).
            { halfExtents: [1.9, 0.3, 0.86], position: { x: 0.03, y: -0.2, z: 0 }, mass: 2.5, centerOfMass: { x: 0.1, y: -0.5, z: 0 } },
            // Canopy up to the roof — what it lands on when it rolls
            { halfExtents: [0.85, 0.16, 0.62], position: { x: -0.05, y: 0.32, z: 0 } },
        ],
    },
    drive: {
        steeringAmplitude: 0.44,
        engineForceAmplitude: 415,
        boostMultiplier: 1.2,
        topSpeed: 13.8,
        topSpeedBoost: 23.8,
        brakeAmplitude: 48,
        idleBrake: 0.06,
        reverseBrake: 0.4,
        coastDrag: 0.35,
        axle: 'rear',
    },
    wheels: {
        // Measured from the Wedge 03 turnaround: wheelbase 2.25 m, track 1.78 m.
        offset: { x: 1.125, y: 0, z: 0.89 },
        frictionSlip: 1.26,
        maxSuspensionForce: 150,
        maxSuspensionTravel: 2,
        sideFrictionStiffness: 3,
        suspensionCompression: 10,
        suspensionRelaxation: 2.7,
        suspensionHeights: { low: 0.88, mid: 1.05, high: 1.06 },
        suspensionStiffness: { low: 20, mid: 30, high: 40 },
        jumpVelocity: 6.15,
        visual: { restY: -0.665, bump: 0.2, droop: 0.34 },
    },
}

export const trail04: VehicleSpec = {
    id: 'trail04',
    code: 'T4',
    name: 'Trail 04',
    tagline: 'Open-top 4x4 pickup. Short, tall, and happiest off the road.',
    layout: 'Front engine · open pickup · 2.30 m wheelbase',
    model: '/models/trail04.glb',
    // Bay floor 0.80 m, x 0.64–1.64, ±0.44 wide; hood hinged at the cowl (built by the Trail 04 session)
    bay: {
        engine: { x: 1.1, y: -0.285, yaw: 0 },
        hoodOpen: 0.9,
        fit: { x: [0.655, 1.62], half: [[0.6, 0.425], [1.7, 0.425]], ceiling: [[0.67, 0.211], [1.1, 0.188], [1.5, 0.168], [1.62, 0.151]] },
    },
    exhaust: { tips: [[-1.86, -0.465, -0.6]], radius: 0.03 },
    arms: { gun: [-0.95, 0.905, 0], rockets: [[-0.25, 0.87, -0.63], [-0.25, 0.87, 0.63]], bombs: [-1.98, 0.195, 0] },
    chassis: {
        friction: 0.4,
        colliders: [
            // Tub and front clip: bumper to bumper, floor to the bed rails. Centre of mass a little ahead of
            // mid-wheelbase (engine up front, empty bed behind).
            { halfExtents: [1.84, 0.32, 0.86], position: { x: -0.01, y: -0.15, z: 0 }, mass: 2.5, centerOfMass: { x: 0.08, y: -0.5, z: 0 } },
            // Cab and roll cage up to the hoop — what it lands on when it rolls
            { halfExtents: [0.58, 0.32, 0.72], position: { x: -0.02, y: 0.52, z: 0 } },
        ],
    },
    drive: {
        steeringAmplitude: 0.48,
        engineForceAmplitude: 428,
        boostMultiplier: 1.2,
        topSpeed: 12.5,
        topSpeedBoost: 21.6,
        brakeAmplitude: 48,
        idleBrake: 0.06,
        reverseBrake: 0.4,
        coastDrag: 0.35,
        axle: 'rear',
    },
    wheels: {
        // Measured from the Trail 04 turnaround: wheelbase 2.30 m, track 1.60 m (Safari 02's hard points).
        offset: { x: 1.15, y: 0, z: 0.8 },
        frictionSlip: 1.32,
        maxSuspensionForce: 150,
        maxSuspensionTravel: 2,
        sideFrictionStiffness: 3,
        suspensionCompression: 10,
        suspensionRelaxation: 2.7,
        suspensionHeights: { low: 0.88, mid: 1.05, high: 1.06 },
        suspensionStiffness: { low: 20, mid: 30, high: 40 },
        jumpVelocity: 6.15,
        visual: { restY: -0.665, bump: 0.2, droop: 0.34 },
    },
}

/**
 * Hatch 05: an 80s three-door hot hatch built up for rally raids (Paper board, Car 05): lifted,
 * box flares, a four-lamp bar, skid plate and a roof basket with the spare. The longest
 * wheelbase (2.42 m) on a 1.70 m track and a light body: the engine over the front axle makes
 * it eager to turn in, and the long wheelbase keeps it calm at speed.
 */
export const hatch05: VehicleSpec = {
    id: 'hatch05',
    code: 'H5',
    name: 'Hatch 05',
    tagline: 'Rally-raid hot hatch. Light, eager, turns in on a dime.',
    layout: 'Front engine · 3-door hatch · 2.42 m wheelbase',
    model: '/models/hatch05.glb',
    // Bay floor 0.60 m, x 0.666–1.80, walls ±0.42 (inner faces ±0.405); hood hinged at the cowl, x 0.70
    // (art/hatch05/build_body.py). The Twin-Cam Four sits sideways (yaw π/2, pulleys to the left); the
    // front limit is the bumper valance's back face at x 1.70, h 0.70–0.78, not the 1.80 wall above it.
    bay: {
        engine: { x: 1.15, y: -0.485, yaw: Math.PI / 2 },
        hoodOpen: 0.9,
        fit: {
            x: [0.695, 1.69],
            half: [[0.65, 0.395], [1.8, 0.395]],
            ceiling: [[0.69, 0.225], [0.825, 0.22], [1.037, 0.188], [1.248, 0.157], [1.46, 0.118], [1.6, 0.086], [1.7, 0.063], [1.8, 0.043]],
        },
    },
    exhaust: { tips: [[-1.87, -0.455, 0.42]], radius: 0.03 },
    arms: { gun: [0, 0.865, 0], rockets: [[-0.925, 0.818, -0.63], [-0.925, 0.818, 0.63]], bombs: [-1.9, -0.545, 0] },
    chassis: {
        friction: 0.4,
        colliders: [
            // Lower body: bumper to bumper (lamp bar excluded), rockers to the belt. Centre of mass a little
            // ahead of mid-wheelbase (engine over the front axle, light hatch behind).
            { halfExtents: [1.885, 0.325, 0.86], position: { x: 0.045, y: -0.125, z: 0 }, mass: 2.5, centerOfMass: { x: 0.06, y: -0.5, z: 0 } },
            // Greenhouse up to the roof — what it lands on when it rolls
            { halfExtents: [0.92, 0.265, 0.72], position: { x: -0.47, y: 0.45, z: 0 } },
        ],
    },
    drive: {
        steeringAmplitude: 0.5,
        engineForceAmplitude: 409,
        boostMultiplier: 1.2,
        topSpeed: 13.3,
        topSpeedBoost: 23,
        brakeAmplitude: 48,
        idleBrake: 0.06,
        reverseBrake: 0.4,
        coastDrag: 0.35,
        axle: 'front',
    },
    wheels: {
        // Wheelbase 2.42 m (a real hatch's; the concept's tyres are drawn ~8 % small), track 1.70 m.
        offset: { x: 1.21, y: 0, z: 0.85 },
        frictionSlip: 1.28,
        maxSuspensionForce: 150,
        maxSuspensionTravel: 2,
        sideFrictionStiffness: 3,
        suspensionCompression: 10,
        suspensionRelaxation: 2.7,
        suspensionHeights: { low: 0.88, mid: 1.05, high: 1.06 },
        suspensionStiffness: { low: 20, mid: 30, high: 40 },
        jumpVelocity: 6.15,
        visual: { restY: -0.665, bump: 0.2, droop: 0.34 },
    },
}

/**
 * Ridge 06: a five-door crossover built up for overlanding (Paper board, Car 06): a light lift,
 * all-terrain tyres, black arch cladding, a light bar in the lower grille, red tow hook, roof box on
 * bars and a tailgate spoiler. The longest wheelbase (2.66 m) on a 1.70 m track and the tallest
 * body: steady and sure-footed, a little slower to turn in than the Hatch.
 */
export const ridge06: VehicleSpec = {
    id: 'ridge06',
    code: 'R6',
    name: 'Ridge 06',
    tagline: 'Overland crossover. Long legs, a roof box, and calm on rough ground.',
    layout: 'Front engine · 5-door crossover · 2.66 m wheelbase',
    model: '/models/ridge06.glb',
    // Bay floor 0.62 m, x 0.765–2.062, walls ±0.52 (inner faces ±0.505); hood hinged at the cowl, x 1.00
    // (art/ridge06/build_body.py). The ceiling behind x 0.98 is the cowl, ahead of it the hood's edge.
    // The Overland Four sits sideways (yaw π/2, pulleys to the left).
    bay: {
        engine: { x: 1.4, y: -0.465, yaw: Math.PI / 2 },
        hoodOpen: 0.9,
        fit: {
            x: [0.795, 2.045],
            half: [[0.75, 0.495], [2.07, 0.495]],
            ceiling: [
                [0.765, 0.146], [0.87, 0.137], [0.957, 0.125], [0.98, 0.211], [1.085, 0.197], [1.229, 0.181], [1.33, 0.17],
                [1.431, 0.158], [1.575, 0.137], [1.7, 0.115], [1.805, 0.091], [1.897, 0.071], [2.0, 0.033], [2.062, 0.005],
            ],
        },
    },
    exhaust: { tips: [[-2.16, -0.655, 0.45]], radius: 0.03 },
    arms: { gun: [-0.25, 1.125, 0], rockets: [[-0.625, 0.805, -0.52], [-0.625, 0.805, 0.52]], bombs: [-2.33, -0.615, 0] },
    chassis: {
        friction: 0.4,
        colliders: [
            // Lower body: bumper to bumper (light bar excluded), rockers to the belt. Centre of mass a little
            // ahead of mid-wheelbase (engine over the front axle, empty load bay behind).
            { halfExtents: [2.215, 0.325, 0.9], position: { x: 0.04, y: -0.14, z: 0 }, mass: 2.5, centerOfMass: { x: 0.06, y: -0.5, z: 0 } },
            // Greenhouse up to the roof — what it lands on when it rolls
            { halfExtents: [1.15, 0.25, 0.74], position: { x: -0.6, y: 0.435, z: 0 } },
            // Roof bars and box
            { halfExtents: [0.86, 0.185, 0.5], position: { x: -0.56, y: 0.9, z: 0 } },
        ],
    },
    drive: {
        steeringAmplitude: 0.48,
        engineForceAmplitude: 418,
        boostMultiplier: 1.2,
        topSpeed: 13,
        topSpeedBoost: 22.4,
        brakeAmplitude: 48,
        idleBrake: 0.06,
        reverseBrake: 0.4,
        coastDrag: 0.35,
        axle: 'front',
    },
    wheels: {
        // Wheelbase 2.66 m (a real compact crossover's), track 1.70 m (the Hatch's).
        offset: { x: 1.33, y: 0, z: 0.85 },
        frictionSlip: 1.31,
        maxSuspensionForce: 150,
        maxSuspensionTravel: 2,
        sideFrictionStiffness: 3,
        suspensionCompression: 10,
        suspensionRelaxation: 2.7,
        suspensionHeights: { low: 0.88, mid: 1.05, high: 1.06 },
        suspensionStiffness: { low: 20, mid: 30, high: 40 },
        jumpVelocity: 6.15,
        visual: { restY: -0.665, bump: 0.2, droop: 0.34 },
    },
}

export const vehicles: Record<VehicleId, VehicleSpec> = { buggy01, safari02, wedge03, trail04, hatch05, ridge06 }
export const vehicleOrder: VehicleId[] = ['buggy01', 'safari02', 'wedge03', 'trail04', 'hatch05', 'ridge06']
