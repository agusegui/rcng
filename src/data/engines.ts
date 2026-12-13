// Engines: every car has its own engine family, matched to what the car is, and you build it
// up part by part: the block (cylinders and displacement), the cams (a rotary ports its
// housings instead) and the intake. The turbo (parts.ts) bolts onto whichever block is in.
//
//   Buggy 01   Iron Straight   front inline   torque for climbing out of anything
//   Safari 02  Aircooled Flat  rear flat      light, revvy, hangs out the back
//   Wedge 03   Wedge Rotary    front rotary   tiny, screams, all top end
//   Trail 04   Truck V8        front vee      grunt
//   Hatch 05   Twin-Cam Four   transverse     light in the nose, lives at the top of the revs
//   Ridge 06   Overland Four   transverse     long-stroke torque, not revs
//
// Like every part, an upgrade is a set of multipliers on the car's own spec, and the stock
// engine (b1 · street · carb) is the identity, so a stock build drives exactly like the bare
// spec. Blocks raise the ceiling (heavier ones cost turn-in); cams and intakes trade
// low-down pull for top end.
//
// Models: /models/engines/<car>.glb (art/engines/build_engines.py), one node per part:
// <car>_block_<b>, <car>_block_<b>_paint (tinted by the cams' `cover`), <car>_intake_<i>_<b>,
// <car>_turbo_<t>. Each family is built inside its own bay envelope and fit-checked.
// Thumbnails are renders of the same meshes (art/engines/render_thumbs.py).

import type { Tier } from './parts'
import type { VehicleId } from './vehicles'

export type BlockId = 'b1' | 'b2' | 'b3'
export type CamId = 'street' | 'rally' | 'race'
export type IntakeId = 'carb' | 'twin' | 'stacks'

/** The engine part of a build: one of each. */
export interface EngineBuild {
    block: BlockId
    cams: CamId
    intake: IntakeId
}

export const blockOrder: BlockId[] = ['b1', 'b2', 'b3']
export const camOrder: CamId[] = ['street', 'rally', 'race']
export const intakeOrder: IntakeId[] = ['carb', 'twin', 'stacks']
export const stockEngine: EngineBuild = { block: 'b1', cams: 'street', intake: 'carb' }

/** Multipliers on the car's drive (the stock part of each slot is all ones). */
interface Tune {
    torque: number
    power: number
    /** Multiplies the block's band (cams and intakes) or sets it (blocks). */
    band: number
    top: number
}

interface Upgrade {
    code: string
    name: string
    tagline: string
    tier: Tier
    /** Credits. 0 = stock. */
    price: number
}

export interface BlockSpec extends Upgrade, Tune {
    /** Steering multiplier: a heavier lump turns in lazier. */
    steer: number
    /** Display only. */
    layout: string
    hp: number
    nm: number
}

export interface CamSpec extends Upgrade, Tune {
    /** The painted part's colour (valve covers, fan shroud or rotor housings). */
    cover: string
}

export type IntakeSpec = Upgrade & Tune

export interface EngineFamily {
    name: string
    tagline: string
    /** The cams slot's name: a rotary has no cams, it ports its housings. */
    camLabel: string
    /** What the cams repaint, for the card text. */
    coverPart: string
    /** Rpm at the redline, for the tach (display only: the physics reads revs as 0..1). */
    redline: number
    blocks: Record<BlockId, BlockSpec>
    cams: Record<CamId, CamSpec>
    intakes: Record<IntakeId, IntakeSpec>
}

// Cams and intakes trade the same way in every family; only their names and colours change.
const camTunes: Record<CamId, Tune & { tier: Tier; price: number }> = {
    street: { torque: 1, power: 1, band: 1, top: 1, tier: 1, price: 0 },
    rally: { torque: 1.08, power: 0.97, band: 0.85, top: 1, tier: 2, price: 900 },
    race: { torque: 0.9, power: 1.16, band: 1.3, top: 1.04, tier: 3, price: 2200 },
}
const intakeTunes: Record<IntakeId, Tune & { tier: Tier; price: number }> = {
    carb: { torque: 1, power: 1, band: 1, top: 1, tier: 1, price: 0 },
    twin: { torque: 1.05, power: 1.07, band: 1, top: 1.01, tier: 2, price: 1100 },
    stacks: { torque: 0.95, power: 1.15, band: 1.12, top: 1.03, tier: 3, price: 2600 },
}

function cams(names: [string, string, string], taglines: [string, string, string], covers: [string, string, string]): Record<CamId, CamSpec> {
    const out = {} as Record<CamId, CamSpec>
    camOrder.forEach((id, i) => (out[id] = { code: `C${i + 1}`, name: names[i], tagline: taglines[i], cover: covers[i], ...camTunes[id] }))
    return out
}

function intakes(names: [string, string, string], taglines: [string, string, string]): Record<IntakeId, IntakeSpec> {
    const out = {} as Record<IntakeId, IntakeSpec>
    intakeOrder.forEach((id, i) => (out[id] = { code: `I${i + 1}`, name: names[i], tagline: taglines[i], ...intakeTunes[id] }))
    return out
}

const camTaglines: [string, string, string] = [
    'Smooth idle, even pull. The grind it came with.',
    'Fat midrange: drives out of slow corners and up climbs, gives a little at the top.',
    'Lumpy idle, flat below the band, screams above it.',
]

export const families: Record<VehicleId, EngineFamily> = {
    // A transverse long-stroke four for an overland crossover: torque low down, not revs. Intake
    // runners to the front, exhaust under a heat shield at the back; the blower hangs ahead of it.
    ridge06: {
        name: 'Overland Four',
        tagline: 'A long-stroke four laid across the bay. Pulls a loaded car up a wash without fuss.',
        camLabel: 'Cams',
        coverPart: 'cam cover',
        redline: 5600,
        blocks: {
            b1: { code: 'B1', name: 'Long-Stroke 2.4', tagline: 'Tall pistons, short revs: all its shove sits under 4,000.', tier: 1, price: 0, layout: 'I4 2.4', hp: 165, nm: 235, torque: 1.06, power: 0.96, band: 9, top: 0.98, steer: 1 },
            b2: { code: 'B2', name: 'Big-Bore 2.7', tagline: 'More bore on the same crank and a ribbed girdle to hold it: stronger everywhere, a touch heavier.', tier: 2, price: 2100, layout: 'I4 2.7', hp: 205, nm: 290, torque: 1.22, power: 1.08, band: 9.5, top: 1, steer: 0.98 },
            b3: { code: 'B3', name: 'Balance-Shaft 3.0', tagline: 'The biggest four they dared, smoothed with twin balance shafts and a deep sump. Tows a mountain.', tier: 3, price: 4400, layout: 'I4 3.0', hp: 240, nm: 350, torque: 1.36, power: 1.2, band: 10, top: 1.03, steer: 0.95 },
        },
        cams: cams(['Street Cams', 'Rally Cams', 'Race Cams'], camTaglines, ['#cf2a20', '#5f6b3a', '#d8ad40']),
        intakes: intakes(['Airbox', 'Snorkel Feed', 'Ram Intake'], [
            'The factory airbox. Quiet, clean, enough.',
            'A raised snorkel: cool dry air, a little more everywhere.',
            'A short ram tube straight to the throttle. Loud and eager.',
        ]),
    },
    // A transverse twin-cam four: light in the nose, lives at the top of the revs. Exhaust to the
    // front, intake at the back by the firewall, gearbox on the right.
    hatch05: {
        name: 'Twin-Cam Four',
        tagline: 'A sixteen-valve four sideways under a short hood. Rev it or lose it.',
        camLabel: 'Cams',
        coverPart: 'cam cover',
        redline: 8000,
        blocks: {
            b1: { code: 'B1', name: 'Sixteen-Valve 1.8', tagline: 'Twin cams, four valves a pot, a red line most engines never see.', tier: 1, price: 0, layout: 'I4 1.8 16v', hp: 150, nm: 170, torque: 0.94, power: 1.06, band: 11, top: 1.02, steer: 1.02 },
            b2: { code: 'B2', name: 'Big-Bore 2.0', tagline: 'Bored out, with an oil cooler up front: the same scream with something underneath it.', tier: 2, price: 2000, layout: 'I4 2.0 16v', hp: 195, nm: 215, torque: 1.08, power: 1.24, band: 12, top: 1.05, steer: 1 },
            b3: { code: 'B3', name: 'Rally Homologation 2.2', tagline: 'The one they built two hundred of to go rallying: dry sump, girdled bottom end. Brutal above 6,000.', tier: 3, price: 4800, layout: 'I4 2.2 16v', hp: 260, nm: 260, torque: 1.14, power: 1.48, band: 14, top: 1.1, steer: 0.98 },
        },
        cams: cams(['Street Cams', 'Rally Cams', 'Race Cams'], camTaglines, ['#cf2a20', '#e6e3d8', '#232428']),
        intakes: intakes(['Single Throttle', 'Twin Throttles', 'Individual Throttles'], [
            'One throttle body and an airbox. Quiet, tidy, enough.',
            'A throttle per pair: crisper everywhere.',
            'A trumpet per cylinder. Sharp, loud, wants revs.',
        ]),
    },
    buggy01: {
        name: 'Iron Straight',
        tagline: 'A cast-iron inline that pulls from nothing. Bolt on cylinders, not cleverness.',
        camLabel: 'Cams',
        coverPart: 'valve cover',
        redline: 5800,
        blocks: {
            b1: { code: 'B1', name: 'Iron Four', tagline: 'Four in a row, cast iron, unkillable.', tier: 1, price: 0, layout: 'I4 2.5', hp: 140, nm: 200, torque: 1, power: 1, band: 10, top: 1, steer: 1 },
            b2: { code: 'B2', name: 'Iron Six', tagline: 'Two more cylinders: low-down shove for days, a little nose weight.', tier: 2, price: 2200, layout: 'I6 4.0', hp: 190, nm: 300, torque: 1.25, power: 1.15, band: 10, top: 1.03, steer: 0.95 },
            b3: { code: 'B3', name: 'Stroker Six', tagline: 'Long crank, alloy block. Climbs walls, and the front knows it.', tier: 3, price: 4600, layout: 'I6 4.6 stroker', hp: 235, nm: 390, torque: 1.45, power: 1.26, band: 9.5, top: 1.05, steer: 0.92 },
        },
        cams: cams(['Street Cams', 'Rally Cams', 'Race Cams'], camTaglines, ['#cf2a20', '#2f5fae', '#d8ad40']),
        intakes: intakes(['Single Carb', 'Twin Sidedrafts', 'Throttle Bodies'], [
            'One carb and a chrome can. Honest.',
            'A carb per pair of cylinders: crisper everywhere.',
            'A throttle per cylinder. Sharp, loud, wants revs.',
        ]),
    },
    safari02: {
        name: 'Aircooled Flat',
        tagline: 'Fan on top, cylinders flat, all of it hung out past the rear axle.',
        camLabel: 'Cams',
        coverPart: 'fan shroud',
        redline: 6800,
        blocks: {
            b1: { code: 'B1', name: 'Flat Four', tagline: 'Light, simple, even pull. The one it came with.', tier: 1, price: 0, layout: 'F4 2.0', hp: 140, nm: 180, torque: 1, power: 1, band: 10, top: 1, steer: 1 },
            b2: { code: 'B2', name: 'Flat Six', tagline: 'Two more pots and a bigger fan. Loves to rev.', tier: 2, price: 2600, layout: 'F6 2.7', hp: 210, nm: 255, torque: 1.1, power: 1.28, band: 12, top: 1.06, steer: 0.98 },
            b3: { code: 'B3', name: 'Rally Six', tagline: 'Big bores and an oil cooler. Wild at the top, and the tail swings wider.', tier: 3, price: 5400, layout: 'F6 3.2 rally', hp: 280, nm: 300, torque: 1.18, power: 1.48, band: 14, top: 1.1, steer: 0.96 },
        },
        cams: cams(['Street Cams', 'Rally Cams', 'Race Cams'], camTaglines, ['#e3d8b8', '#2a2b2f', '#cf2a20']),
        intakes: intakes(['Twin Singles', 'Twin Chokes', 'Stack Injection'], [
            'A small carb per bank under oil-bath filters.',
            'A twin-choke carb per bank: more breath everywhere.',
            'A trumpet per cylinder. Peaky, and it sings.',
        ]),
    },
    wedge03: {
        name: 'Wedge Rotary',
        tagline: 'No pistons, no valves: spinning rotors in a lump small enough to hide under that nose.',
        camLabel: 'Ports',
        coverPart: 'rotor housings',
        redline: 9000,
        blocks: {
            b1: { code: 'B1', name: 'Twin Rotor', tagline: 'Two rotors. Smooth as a turbine, short on low-down.', tier: 1, price: 0, layout: '2-rotor 1.3', hp: 190, nm: 210, torque: 1, power: 1, band: 10, top: 1, steer: 1 },
            b2: { code: 'B2', name: 'Triple Rotor', tagline: 'A third rotor: a lot more top end for very little weight.', tier: 2, price: 3000, layout: '3-rotor 2.0', hp: 280, nm: 290, torque: 1.12, power: 1.32, band: 13, top: 1.07, steer: 0.98 },
            b3: { code: 'B3', name: 'Quad Rotor', tagline: 'Four rotors. Soft off the line, then the horizon arrives.', tier: 3, price: 6200, layout: '4-rotor 2.6', hp: 380, nm: 370, torque: 1.22, power: 1.6, band: 16, top: 1.13, steer: 0.94 },
        },
        cams: cams(['Street Port', 'Bridge Port', 'Peripheral Port'], [
            'Factory ports. Idles, pulls, behaves.',
            'Bridged ports: a fatter middle, a rougher idle.',
            'Ports through the housing walls: nothing below the band, everything above it.',
        ], ['#b8bbbf', '#2a2b2f', '#d8ad40']),
        intakes: intakes(['Downdraft', 'Long Runners', 'Trumpet Throttles'], [
            'One four-barrel under an oval can.',
            'Long cast runners into a plenum: torque without losing the top.',
            'A throttle per rotor, straight off the side ports.',
        ]),
    },
    trail04: {
        name: 'Truck V8',
        tagline: 'Iron vee, orange covers, enough torque to tow the hill.',
        camLabel: 'Cams',
        coverPart: 'valve covers',
        redline: 5200,
        blocks: {
            b1: { code: 'B1', name: 'Work V6', tagline: 'The farm motor. Pulls all day, never complains.', tier: 1, price: 0, layout: 'V6 4.3', hp: 190, nm: 330, torque: 1, power: 1, band: 10, top: 1, steer: 1 },
            b2: { code: 'B2', name: 'Small-Block V8', tagline: 'Two more cylinders and the sound to go with them.', tier: 2, price: 2800, layout: 'V8 5.7', hp: 300, nm: 470, torque: 1.32, power: 1.18, band: 10, top: 1.03, steer: 0.93 },
            b3: { code: 'B3', name: 'Big-Block V8', tagline: 'Walks up anything, through anything. Turns in like a barge.', tier: 3, price: 5800, layout: 'V8 7.4 big-block', hp: 390, nm: 640, torque: 1.62, power: 1.32, band: 9, top: 1.05, steer: 0.86 },
        },
        cams: cams(['Street Cams', 'Rally Cams', 'Race Cams'], camTaglines, ['#e0642a', '#232428', '#dfe2e6']),
        intakes: intakes(['Four-Barrel', 'Dual Quads', 'Stack Injection'], [
            'One four-barrel under an oval cleaner.',
            'Two four-barrels side by side. Thirsty, eager.',
            'Eight trumpets out of the valley.',
        ]),
    },
}

/** What the physics needs, plus what the screen shows. */
export interface EngineTune {
    torque: number
    power: number
    /** Sim speed units over which torque blends into power (×7.2 = km/h). */
    band: number
    top: number
    steer: number
    /** Rpm at the redline (the family's), for the tach. */
    redline: number
    name: string
    layout: string
    hp: number
    nm: number
}

export const stockTune: EngineTune = { torque: 1, power: 1, band: 10, top: 1, steer: 1, redline: 6000, name: 'Stock', layout: '', hp: 0, nm: 0 }

const round5 = (value: number) => Math.round(value / 5) * 5

export function engineTune(car: VehicleId, engine: EngineBuild): EngineTune {
    const family = families[car]
    const block = family.blocks[engine.block]
    const cam = family.cams[engine.cams]
    const intake = family.intakes[engine.intake]
    return {
        torque: block.torque * cam.torque * intake.torque,
        power: block.power * cam.power * intake.power,
        band: block.band * cam.band * intake.band,
        top: block.top * cam.top * intake.top,
        steer: block.steer,
        redline: family.redline,
        name: `${family.name} ${block.layout}`,
        layout: block.layout,
        hp: round5(block.hp * cam.power * intake.power),
        nm: round5(block.nm * cam.torque * intake.torque),
    }
}

export const enginePrice = (car: VehicleId, engine: EngineBuild) =>
    families[car].blocks[engine.block].price + families[car].cams[engine.cams].price + families[car].intakes[engine.intake].price

export const isStockEngine = (engine: EngineBuild) =>
    engine.block === stockEngine.block && engine.cams === stockEngine.cams && engine.intake === stockEngine.intake

/** A saved engine, checked (an old single-id engine, or junk, becomes stock). */
export function readEngine(saved: unknown): EngineBuild {
    const engine = { ...stockEngine }
    if (saved && typeof saved === 'object') {
        const value = saved as Partial<Record<keyof EngineBuild, string>>
        if (blockOrder.includes(value.block as BlockId)) engine.block = value.block as BlockId
        if (camOrder.includes(value.cams as CamId)) engine.cams = value.cams as CamId
        if (intakeOrder.includes(value.intake as IntakeId)) engine.intake = value.intake as IntakeId
    }
    return engine
}

/** Every engine combination (27), for stat ranges. */
export function* everyEngine(): Generator<EngineBuild> {
    for (const block of blockOrder) for (const cams of camOrder) for (const intake of intakeOrder) yield { block, cams, intake }
}
