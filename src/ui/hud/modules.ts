// The dash as modules. A housing (the pod, the race console) is a shape with named slots; a
// module is one job on the dash (the tach, the LCD, the map …), drawn once into its place in a
// slot and fed its slice of the signals; a layout says which modules fill which slot. Swapping a
// module is a layout change, not a redraw of the housing. (Paper: "Dash — Modules · slots and
// layouts".)
//
// A slot holds one module (an eye), or columns of stacked ones:
//   middle: ['switch', 'lcd', 'hull', '|', 'arms']
// stacks the switch, the LCD and the hull down the first column, `gap.row` apart, then starts the
// next column `gap.column` past the widest of them.

export interface Size {
    w: number
    h: number
}

/** Where a module draws: the element it draws into, and its top-left on the sheet (whole px). */
export interface Place {
    parent: Element
    x: number
    y: number
}

/** One job on a dash. `Face` is what its housing gives every module (the sheet, the skin …). */
export interface Module<Face> {
    readonly size: Size
    /** Draw into its place: once per face (a new car, seat or redline on the pod). */
    draw(face: Face, at: Place): void
}

/** A housing's slot: its box on the sheet, and the gaps between the modules it stacks. */
export interface Slot extends Size {
    x: number
    y: number
    gap?: { row: number; column: number }
}

/** What fills a slot: one module, or columns of them ('|' starts the next column). */
export type Fill<Id extends string> = Id | readonly (Id | '|')[]

/** A housing's slots, each filled (a slot left out stays empty). */
export type Layout<Slots extends string, Id extends string> = Partial<Record<Slots, Fill<Id>>>

/** Each module's top-left in its slot, in drawing order. */
export function arrange<Id extends string>(slot: Slot, fill: Fill<Id>, size: (id: Id) => Size): { id: Id; x: number; y: number }[] {
    const gap = slot.gap ?? { row: 0, column: 0 }
    const placed: { id: Id; x: number; y: number }[] = []
    let x = slot.x
    let y = slot.y
    let width = 0
    for (const id of typeof fill === 'string' ? [fill as Id] : fill) {
        if (id === '|') {
            x += width + gap.column
            y = slot.y
            width = 0
            continue
        }
        const { w, h } = size(id)
        placed.push({ id, x, y })
        y += h + gap.row
        width = Math.max(width, w)
    }
    return placed
}
