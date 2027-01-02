// What a desk lap is made of: a desktop and the things lying on it, each at its real size. Sizes are
// in the game's metres; 1 cm of desk is 1.5 m (CM), so a 2.7 cm toy car is the game's 4 m car.
// Everything lies the way it would on a real desk: flat, resting on what's under it.

/** Metres of game per centimetre of desk. */
export const CM = 1.5

/** Where a thing lies: its middle on the desk (m), its turn (°), and the height it rests at. */
export interface Lie {
    x: number
    z: number
    /** Degrees, counter-clockwise from above. */
    yaw?: number
    /** What it rests on (m above the desktop). Default 0. */
    y?: number
}

export interface BookDef extends Lie {
    /** Across the cover from the spine (m), along the spine, and its thickness. The spine is on its −x side. */
    width: number
    depth: number
    height: number
    cover: string
    /** Printed on the cover and the spine. */
    title?: string
    ink?: string
    /** A road runs over it: this surface. */
    surface?: 'asphalt'
}

export interface PencilDef extends Lie {
    color: string
    /** Share of a new pencil's 18 cm left. Default 1. */
    length?: number
}

export interface SheetDef extends Lie {
    size: 'A3' | 'A4' | 'A5'
    print?: 'blank' | 'dots' | 'plan' | 'type'
    color?: string
}

/** A spill of glue (mud to a tyre) or a loose sheet of acetate (ice), lying over the road or beside it. */
export interface SpillDef extends Lie {
    /** Half its length and half its width (m). */
    radius: [number, number]
}

/** A 35 mm film canister, standing on its end, or lying with `lying` or `film` (m of it pulled out along local +x). */
export interface RollDef extends Lie {
    color: string
    lying?: boolean
    film?: number
}

/** A distance along the lap: metres past a control point. */
export type Along = [point: number, offset: number]

/** The second desk, mid-job: a dirt road of brown paper with foam, pencils and an open book across it (worktable.ts). */
export interface TableDef {
    desk: { x: number; z: number; width: number; depth: number }
    /** Brown paper from x to x, the rest still on its roll (radius) at the far end. */
    kraft: { from: number; to: number; z: number; depth: number; roll: number }
    foam: { from: Along; to: Along; width: number }
    /** Pencils side by side across the road. */
    raft: { from: Along; count: number }
    /** An open book, its spine across the road; `edge`: how far its pages fan out at each end (m). */
    spread: { from: Along; to: Along; depth: number; edge: number; cover: string }
    mug: Lie
    spill: SpillDef
    sharpener: Lie
    /** Drawn on the paper in the same marker as the road. */
    doodles: { kind: 'cactus' | 'mesa' | 'sun'; x: number; z: number; size: number }[]
    /** Crumpled paper, loose. */
    balls: { x: number; z: number; radius: number; color: string }[]
    /** Pencil sharpenings, loose, each heap spread over an oval. */
    shavings: { x: number; z: number; radius: [number, number]; count: number }[]
}

/** Steel rules side by side from one stack of books to another, hung on string lights (bridge.ts). Along x. */
export interface SpanDef {
    /** The rules' two ends (x), the first on the far stack. */
    from: number
    to: number
    z: number
    /** How many, and how wide each is (m). */
    rules: number
    width: number
    /** How far they hang at the middle. */
    sag: number
    /** Where they leave each stack: x, and the height of its top. */
    free: [[x: number, y: number], [x: number, y: number]]
    /** The ink bottles at each end: x, and what they stand on; `out`: how far either side of the middle. */
    pylons: [x: number, y: number][]
    out: number
}

export interface DeskDef {
    /** The desktop's middle and its size (m): x and z. */
    x: number
    z: number
    width: number
    depth: number
    mat: Lie & { width: number; depth: number; height: number; color: string; print: string }
    books: BookDef[]
    /** Foam-board ramps, built under the road from one distance to another, both measured from a control point. `base`: what it stands on; `chevrons`: arrows of red tape on it. */
    ramps: { from: Along; to: Along; base?: number; chevrons?: number }[]
    /** Steel rules carrying the road: their middle and their two ends' undersides. */
    ruler: { from: [x: number, y: number, z: number]; to: [x: number, y: number, z: number]; width: number }
    laptop: Lie & { width: number; depth: number; height: number }
    /** A drawing tablet lying flat, the road over its screen. */
    tablet?: Lie & { width: number; depth: number; height: number }
    lamps: (Lie & { elbow: [x: number, y: number, z: number]; aim: [x: number, z: number]; head: [x: number, y: number, z: number] })[]
    span?: SpanDef
    /** 35 mm film cameras, standing on their base, the lens toward local +z. */
    cameras: Lie[]
    rolls: RollDef[]
    /** Photo prints, 10 × 15 cm: `shot` is a frame of public/models/worlds/desk-photos.webp. */
    photos: (Lie & { shot: number })[]
    sheets: SheetDef[]
    pencils: PencilDef[]
    pens: (Lie & { color: string })[]
    glue: SpillDef[]
    acetate: SpillDef[]
    bottles: Lie[]
    erasers: (Lie & { color: string })[]
    tapes: (Lie & { color: string })[]
    clips: (Lie & { color: string })[]
    table?: TableDef
}
