// The paddock builder: what you see in the tent. Built from the Paper board "Garage — Paddock ·
// v3 · declutter" (page UI — System), where every zone has one job:
//
//   rail   where you are: the part categories, the open one lit;
//   cards  what you have: the open category's parts, each with its lap fit and price;
//   sheet  what it does: the build's lap fit vs stock, by terrain, and its stats.
//
// A stepper over the scene says where you are in the flow (mode → lap → car → parts → race); the go
// key sits under the sheet, and the dock under the rail holds how the game runs (QUALITY: its
// cards are the tiers, its sheet the frame rate now and what a tier changes; CONTROLS: the pad or the
// keyboard drawn over the scene, ControlsPanel). The mode step picks Free Range or Tournament (it reloads too). The lap step's cards are the laps: picking one loads that world
// (main.ts reloads the page into its paddock), and hovering one judges the build against it. Hovering a card tries it on (the sheet previews it); clicking, or
// ← →, fits it. Nothing else is printed: no key hints, no captions.
//
// The shop (the cup's money, src/data/economy.ts): with `shop`, a part you don't own only tries on.
// ← → (or a click) stops on it and its readout offers it (B BUY, or NEED what's short); B (✕ on a pad) or a
// second click pays and fits it. B (□) on a fitted part arms a sale (SELL +half?), B again sells it and
// the slot goes back to stock. The vault's credits sit at the top of the sheet. Without `shop`
// (Free Range) every part is open and no card has a price.

import { modeNames, partIn, priceOf, sellPrice, type GameMode, type Slot } from '../data/economy'
import { buildStats, statLabels, terrainLabels, tirePrices, trackFit, type Build, type StatId, type Terrain, type TrackMix } from '../data/build'
import { armorOrder, armors, bombOrder, bombs, gunOrder, guns, rocketOrder, rockets } from '../data/arsenal'
import { customPaintPrice, liveries, swatches, type PaintColors } from '../data/paint'
import { blockOrder, camOrder, families, intakeOrder, type EngineBuild } from '../data/engines'
import { shockOrder, shocks, turboOrder, turbos } from '../data/parts'
import { tireOrder, tires } from '../data/tires'
import type { Station } from '../data/music'
import type { VehicleId, VehicleSpec } from '../data/vehicles'
import { modeOrder, pixelRatio, tierPixels, tiers, type QualityMode, type QualityTier } from '../render/quality'
import type { LapPreview } from '../world/maps/laps'
import type { LapPick, StationCard } from '../audio/Music'
import type { Device } from '../core/Inputs'
import { ControlsPanel, type ControlsOptions } from './ControlsPanel'
import { formatTime } from './hud/messages'
import { boardScale } from './kit/board'
import { skinVars } from './kit/skins'
import './kit/tokens.css'
import './builder.css'

export type Category = 'mode' | 'lap' | 'car' | 'paint' | 'tire' | 'block' | 'cams' | 'intake' | 'turbo' | 'shocks' | 'gun' | 'rockets' | 'bombs' | 'armor' | 'quality' | 'radio' | 'controls'

/** In ↑ ↓ order. The mode, the lap and the car are steps, so they have no rail row; the parts sit in the rail's four groups, the settings in the dock. */
const categories: { id: Category; label: string; group?: 'body' | 'engine' | 'chassis' | 'arsenal' }[] = [
    { id: 'mode', label: 'Mode' },
    { id: 'lap', label: 'Lap' },
    { id: 'car', label: 'Car' },
    { id: 'paint', label: 'Paint', group: 'body' },
    { id: 'tire', label: 'Tires', group: 'body' },
    { id: 'block', label: 'Block', group: 'engine' },
    { id: 'cams', label: 'Cams', group: 'engine' },
    { id: 'intake', label: 'Intake', group: 'engine' },
    { id: 'turbo', label: 'Turbo', group: 'chassis' },
    { id: 'shocks', label: 'Shocks', group: 'chassis' },
    { id: 'gun', label: 'Gun', group: 'arsenal' },
    { id: 'rockets', label: 'Rockets', group: 'arsenal' },
    { id: 'bombs', label: 'Bombs', group: 'arsenal' },
    { id: 'armor', label: 'Armor', group: 'arsenal' },
    { id: 'quality', label: 'Quality' },
    { id: 'radio', label: 'Radio' },
    { id: 'controls', label: 'Controls' },
]

/** The settings: rows in the dock, not the rail. */
type Setting = 'quality' | 'radio' | 'controls'
const settings: Category[] = ['quality', 'radio', 'controls'] satisfies Setting[]

/** The steps before the parts. */
const flowSteps: Category[] = ['mode', 'lap', 'car']

/** The engine categories are the hood ones: they open the bay. */
export const engineCategories: Category[] = ['block', 'cams', 'intake', 'turbo']

interface Change {
    mode?: GameMode
    lap?: string
    car?: VehicleId
    build?: Partial<Build>
    quality?: QualityMode
    radio?: Station
}

interface Card {
    name: string
    tagline: string
    thumb?: string
    /** The render fills the lightbox (cars) instead of sitting in it (parts). */
    cover?: boolean
    swatches?: string[]
    /** A lap's outline (SVG), inked on the lightbox in place of a render. */
    outline?: string
    /** Several renders side by side (Free Range: what's open). */
    thumbs?: string[]
    /** A quality tier's cost on this screen, as lit cells of 16, inked on the lightbox. */
    meter?: number
    /** A song's loudness over its length, as columns of lit cells (0–8), inked on the lightbox. */
    shape?: number[]
    /** What the readout shows where a part shows its fit (a car's code). */
    tag?: string
    /** The tag unlit (OFF's length). */
    dim?: boolean
    /** Null: not for sale (cars). */
    price: number | null
    /** The readout's right side in place of the price (a lap's best time); lit on the fitted card. */
    note?: string
    fitted: boolean
    change: Change
    custom?: boolean
    /** Another player's car: shown, not picked. */
    taken?: boolean
}

export interface BuilderOptions {
    cars: VehicleSpec[]
    /** The lap the build is judged against (null on the proving grid). */
    track: { name: string; mix: TrackMix } | null
    /** Every lap, for the lap step (none: no lap step). Their mixes count only the terrains the build is judged on. */
    laps?: LapOption[]
    /** The lap that's loaded (null on the proving grid). */
    lapId?: string | null
    /** A car's best lap there (seconds), or null. */
    bestLap?: (lapId: string, car: VehicleId) => number | null
    /** A lap was picked (it may be the one that's loaded). */
    onSelectLap?: (id: string) => void
    /** Free Range or Tournament (none: no mode step). */
    mode?: ModeOptions
    /** "Race" on a lap, "Drive" on the proving grid. */
    goLabel: string
    onSelectCar: (id: VehicleId) => void
    onChange: (change: Partial<Build>) => void
    onGo: () => void
    /** A category opened (the scene shows what it's about: the engine ones open the hood). */
    onCategory?: (category: Category) => void
    /** A card is hovered (its build change), or no longer (null): try it on without fitting it. */
    onPreview?: (change: Partial<Build> | null) => void
    /** The QUALITY dock row (none: no row). */
    quality?: QualityOptions
    /** The RADIO dock row (none: no row). */
    radio?: RadioOptions
    /** The CONTROLS dock row (none: no row). */
    controls?: ControlsOptions & {
        /** What the player at the bench is holding. */
        device: () => Device
        /** Two players on the keyboard. */
        split: () => boolean
    }
    /** The cup's shop (none: Free Range, every part open). */
    shop?: ShopOptions
    /** Split screen: who's at the bench (their tag and colour), or null alone. */
    seat?: () => { tag: string; color: string } | null
    /** A car another player is driving: their tag (its card can't be picked), or null. */
    takenBy?: (car: VehicleId) => string | null
}

export interface ModeOptions {
    current: GameMode
    /** Where the cup is: its laps in order, and the round to race next (0-based). */
    cup: { number: number; round: number; laps: string[] }
    /** A mode was picked (it may be the one that's on). */
    onPick: (mode: GameMode) => void
}

export interface ShopOptions {
    /** Credits in the vault now. */
    credits: () => number
    /** The vault well's caption: the cup and the round ('Cup 1 · round 2 of 3'). */
    caption: () => string
    owns: (car: VehicleId, slot: Slot, id: string) => boolean
    /** Pay for a part and fit it (`change`); false when the credits don't reach. */
    buy: (slot: Slot, id: string, change: Partial<Build>) => boolean
    /** Sell the fitted part back for half; its slot goes back to stock. */
    sell: (slot: Slot, id: string) => void
    /** The glyphs that buy and sell, for whoever is at the bench: B, or ✕ and □ on a pad. */
    keys?: () => { buy: string; sell: string }
}

/** The categories whose cards are parts for sale: each one is its slot. */
const shopSlots: Category[] = ['paint', 'tire', 'block', 'cams', 'intake', 'turbo', 'shocks', 'gun', 'rockets', 'bombs', 'armor']

export interface RadioOptions {
    /** The stations, in card order, and the lap's pick. */
    cards: () => StationCard[]
    station: () => Station
    /** The dock's value: LOCAL, DUST, ALL, OFF. */
    short: () => string
    /** The lap whose pick it is, and every lap's pick. */
    lap: () => string
    picks: () => LapPick[]
    onPick: (station: Station) => void
}

export interface QualityOptions {
    /** What's picked, and what's drawn (Auto's current tier, or the pick). */
    mode: () => QualityMode
    tier: () => QualityTier
    /** Frames a second now, for the sheet. */
    frameRate: () => number
    onPick: (mode: QualityMode) => void
}

/** A lap on the lap step's card: the preview, its mix cut to the terrains a build is judged on. */
export type LapOption = Omit<LapPreview, 'mix'> & { mix: TrackMix }

const credits = (value: number) => (value === 0 ? 'Stock' : `${value.toLocaleString('en-US')} cr`)
const number = (value: number) => value.toLocaleString('en-US')
/** A fit ratio as a signed percentage: +15%, −3%, ±0%. */
function percent(ratio: number): string {
    const value = Math.round((ratio - 1) * 100)
    return value === 0 ? '±0%' : `${value > 0 ? '+' : '−'}${Math.abs(value)}%`
}
const tone = (ratio: number) => (Math.round((ratio - 1) * 100) < 0 ? 'is-down' : '')
/** Segment cells on the 6 px pitch (4 lit, 2 dark): the width that ends on the nth cell's edge. */
const cellWidth = (n: number) => (n > 0 ? n * 6 - 2 : 0)
const clamp01 = (value: number) => Math.max(0, Math.min(1, value))

export class Builder {
    private readonly root: HTMLElement
    private readonly rows = new Map<Category, HTMLElement>()
    private readonly steps: Partial<Record<'mode' | 'lap' | 'car' | 'parts', HTMLElement>>
    private readonly trackName: HTMLElement
    private readonly fitWell: HTMLElement
    private readonly cardRow: HTMLElement
    private readonly stats: HTMLElement
    private readonly fitTotal: HTMLElement
    private readonly fitRows: HTMLElement
    private readonly fitNote: HTMLElement
    private readonly songWell: HTMLElement
    private readonly docks = new Map<Category, HTMLElement>()
    private readonly controls: ControlsPanel | null = null
    private category: Category = 'tire'
    /** The part category the PARTS step goes back to. */
    private partCategory: Category = 'tire'
    private car!: VehicleSpec
    private build!: Build
    private cards: Card[] = []
    private preview: Change | null = null
    /** The shop: the card ← → or a click stopped on that isn't owned (it's tried on, not fitted). */
    private focus: number | null = null
    /** The shop: B was pressed on the fitted part; B again sells it. */
    private selling = false
    private readonly vaultCredits: HTMLElement | null = null
    private readonly vaultCaption: HTMLElement | null = null
    private readonly vaultSeat: HTMLElement | null = null
    private readonly vaultKeys: HTMLElement | null = null

    constructor(parent: HTMLElement, private readonly options: BuilderOptions) {
        const go = options.goLabel
        const laps = !!options.laps?.length
        let count = 0
        const step = (name: string, label: string) =>
            `<button class="bd-step" type="button" data-step="${name}"><small>${String(++count).padStart(2, '0')}</small>${label}</button>`
        parent.insertAdjacentHTML(
            'beforeend',
            `<div class="bd">
                <div class="bd-left">
                    <nav class="bd-rail bd-housing"></nav>
                    ${options.quality || options.radio || options.controls ? '<nav class="bd-dock bd-housing"></nav>' : ''}
                </div>
                <div class="bd-mid">
                    <nav class="bd-steps">
                        <div class="bd-steps-well">
                            ${options.mode ? step('mode', 'Mode') : ''}
                            ${laps ? step('lap', 'Lap') : ''}
                            ${step('car', 'Car')}
                            ${step('parts', 'Parts')}
                            ${step('go', go)}
                        </div>
                    </nav>
                    <section class="bd-cards"></section>
                </div>
                <div class="bd-side">
                    <aside class="bd-sheet bd-housing">
                        ${options.shop ? '<div class="bd-well bd-vault"><div class="bd-vault-head"><span><i class="bd-vault-seat"></i><span class="bd-vault-word">Vault</span></span><small class="bd-vault-cup"></small></div><div class="bd-vault-row"><b class="bd-vault-cr"></b><small>cr</small></div><small class="bd-vault-keys">B buy · B B sell</small></div>' : ''}
                        <span class="bd-track"></span>
                        <div class="bd-well bd-fit">
                            <div class="bd-fit-head"><b class="bd-fit-total"></b><small class="bd-fit-note">vs stock</small></div>
                            <div class="bd-lines bd-fit-rows"></div>
                        </div>
                        <div class="bd-well bd-song"><b class="bd-song-name"></b><div class="bd-song-shape"></div></div>
                        <div class="bd-well bd-lines bd-stats"></div>
                    </aside>
                    <div class="bd-go-housing bd-housing"><button class="bd-go" type="button">${go}</button></div>
                </div>
            </div>`,
        )
        const root = parent.querySelector<HTMLElement>('.bd')!
        this.root = root
        this.cardRow = root.querySelector('.bd-cards')!
        this.stats = root.querySelector('.bd-stats')!
        this.trackName = root.querySelector('.bd-track')!
        this.fitWell = root.querySelector('.bd-fit')!
        this.fitTotal = root.querySelector('.bd-fit-total')!
        this.fitRows = root.querySelector('.bd-fit-rows')!
        this.fitNote = root.querySelector('.bd-fit-note')!
        this.songWell = root.querySelector('.bd-song')!
        this.vaultCredits = root.querySelector('.bd-vault-cr')
        this.vaultCaption = root.querySelector('.bd-vault-cup')
        this.vaultSeat = root.querySelector('.bd-vault-seat')
        this.vaultKeys = root.querySelector('.bd-vault-keys')
        this.steps = {
            mode: root.querySelector<HTMLElement>('[data-step="mode"]') ?? undefined,
            lap: root.querySelector<HTMLElement>('[data-step="lap"]') ?? undefined,
            car: root.querySelector<HTMLElement>('[data-step="car"]')!,
            parts: root.querySelector<HTMLElement>('[data-step="parts"]')!,
        }

        if (options.controls) this.controls = new ControlsPanel(this.cardRow.parentElement!, options.controls)

        this.steps.mode?.addEventListener('click', () => this.setCategory('mode'))
        this.steps.lap?.addEventListener('click', () => this.setCategory('lap'))
        this.steps.car!.addEventListener('click', () => this.setCategory('car'))
        this.steps.parts!.addEventListener('click', () => this.setCategory(this.partCategory))
        root.querySelector('[data-step="go"]')!.addEventListener('click', () => options.onGo())
        root.querySelector('.bd-go')!.addEventListener('click', () => options.onGo())

        const rail = root.querySelector('.bd-rail')!
        let group: HTMLElement | null = null
        for (const { id, label, group: name } of categories) {
            if (!name) continue // the steps, and the dock's settings
            if (group?.dataset.group !== name) {
                group = document.createElement('div')
                group.className = 'bd-group'
                group.dataset.group = name
                rail.appendChild(group)
            }
            const row = document.createElement('button')
            row.type = 'button'
            row.className = 'bd-row'
            row.textContent = label
            row.addEventListener('click', () => this.setCategory(id))
            group.appendChild(row)
            this.rows.set(id, row)
        }

        const dock = root.querySelector('.bd-dock')
        for (const id of dock ? settings.filter((id) => options[id as Setting]) : []) {
            const row = document.createElement('button')
            row.type = 'button'
            row.className = 'bd-row bd-setting'
            row.innerHTML = `<span>${categories.find((c) => c.id === id)!.label}</span><b></b>`
            row.addEventListener('click', () => this.setCategory(id))
            dock!.appendChild(row)
            this.docks.set(id, row)
        }
        // The frame rate on the sheet, while QUALITY is open
        if (options.quality) setInterval(() => this.category === 'quality' && !this.root.classList.contains('is-hidden') && this.renderSheet(), 500)

        // One delegated listener set for the cards (they are re-rendered often)
        this.cardRow.addEventListener('click', (event) => {
            const target = event.target as HTMLElement
            const chip = target.closest<HTMLElement>('[data-channel]')
            if (chip) {
                const channel = chip.dataset.channel as keyof PaintColors
                this.options.onChange({ livery: 'custom', custom: { ...this.build.custom, [channel]: chip.dataset.color! } })
                return
            }
            const card = target.closest<HTMLElement>('.bd-card')
            if (card) this.pick(Number(card.dataset.index))
        })
        this.cardRow.addEventListener('pointerover', (event) => {
            const card = (event.target as HTMLElement).closest<HTMLElement>('.bd-card')
            const change = card ? this.cards[Number(card.dataset.index)].change : null
            if (change !== this.preview) this.setPreview(change)
        })
        // Off the cards: back to the card the keys stopped on (if it's one you don't own), else the build
        this.cardRow.addEventListener('pointerleave', () => this.setPreview(this.focus !== null ? (this.cards[this.focus]?.change ?? null) : null))
        this.cardRow.addEventListener('scroll', () => this.markOverflow(), { passive: true })

        this.fitToWindow()
        window.addEventListener('resize', () => {
            this.fitToWindow()
            this.markOverflow()
        })
    }

    // ------------------------------------------------------------------ state

    setVisible(visible: boolean): void {
        this.root.classList.toggle('is-hidden', !visible)
        this.showControls(visible)
        if (!visible) this.setPreview(null)
        else if (this.car && this.options.shop) {
            // Back from a race: the vault and the prices it can pay have moved
            this.renderCards()
            this.renderSheet()
        }
    }

    /** Show a car and its build (call after any change). */
    setState(car: VehicleSpec, build: Build): void {
        this.car = car
        this.build = build
        this.focus = null
        this.selling = false
        this.applySkin(car.id)
        this.renderRail()
        this.renderCards()
        this.renderSheet()
    }

    /** The garage wears the car's own pod: its housing, wells, print and lamp. */
    private applySkin(id: VehicleId): void {
        for (const [name, value] of Object.entries(skinVars(id))) this.root.style.setProperty(name, value)
    }

    /** Lay the board out at the window's scale: 1×, 1.25×, 1.5× … up to 2×. */
    private fitToWindow(): void {
        const scale = boardScale()
        this.root.style.zoom = String(scale)
        this.root.style.width = `${window.innerWidth / scale}px`
        this.root.style.height = `${window.innerHeight / scale}px`
    }

    get currentCategory(): Category {
        return this.category
    }

    setCategory(category: Category): void {
        this.category = category
        this.focus = null
        this.selling = false
        if (!flowSteps.includes(category) && !settings.includes(category)) this.partCategory = category
        this.setPreview(null)
        this.renderRail()
        this.rows.get(category)?.scrollIntoView({ block: 'nearest' }) // the rail scrolls on short screens
        this.renderCards()
        this.showControls(true)
        this.options.onCategory?.(category)
    }

    /** CONTROLS open: the drawing takes the cards' place (over the scene) and the sheet's. */
    private showControls(visible: boolean): void {
        const controls = this.options.controls
        if (!this.controls || !controls) return
        const open = visible && this.category === 'controls'
        this.root.classList.toggle('is-controls', open)
        if (open && !this.controls.isOpen) this.controls.open(controls.device(), controls.split())
        else if (!open) this.controls.close()
    }

    /** L1 / R1: the previous / next step of the flow (mode, lap, car, parts). */
    stepFlow(step: number): void {
        const flow: Category[] = [...(this.options.mode ? (['mode'] as const) : []), ...(this.options.laps?.length ? (['lap'] as const) : []), 'car', this.partCategory]
        if (settings.includes(this.category)) return this.leaveSettings()
        const at = flow.indexOf(this.category)
        const next = flow[Math.max(0, Math.min(flow.length - 1, at + step))]
        if (next !== this.category) this.setCategory(next)
    }

    /**
     * ✕ / A: go on. It buys the card you've stopped on (or sells, if that's the question), else it's
     * the next step: mode, lap, car, parts, and off to the race. From a setting, back to the parts.
     */
    confirm(): void {
        if (this.focus !== null || this.selling) return this.trade()
        if (settings.includes(this.category)) return this.leaveSettings()
        if (flowSteps.includes(this.category)) return this.stepFlow(1)
        this.options.onGo()
    }

    /** From a setting, back to the parts. */
    leaveSettings(): void {
        this.setCategory(this.partCategory)
    }

    /** ○ / B: let go of the card you've stopped on, or of an armed sale. False when there was nothing to let go of. */
    cancel(): boolean {
        if (this.focus === null && !this.selling) return false
        this.focus = null
        this.selling = false
        this.setPreview(null)
        this.renderCards()
        return true
    }

    /** ↑ ↓: previous / next category (the car sits above Paint). */
    stepCategory(step: number): void {
        const order = categories.filter((c) => (c.id !== 'mode' || this.options.mode) && (c.id !== 'lap' || this.options.laps?.length) && (!settings.includes(c.id) || this.docks.has(c.id)))
        const index = order.findIndex((c) => c.id === this.category)
        this.setCategory(order[(index + step + order.length) % order.length].id)
    }

    /** ← →: fit the neighbouring card of the open category. */
    stepCard(step: number): void {
        if (this.category === 'mode') return this.options.mode?.onPick(this.options.mode.current === 'free' ? 'cup' : 'free')
        if (this.category === 'lap') return this.stepLap(step)
        if (this.category === 'car') return this.stepCar(step)
        if (this.category === 'quality') return this.stepQuality(step)
        if (this.category === 'controls') return this.controls?.step(step)
        const from = this.focus ?? this.cards.findIndex((card) => card.fitted)
        const index = (from + step + this.cards.length) % this.cards.length
        const next = this.cards[index]
        if (!next) return
        this.selling = false
        if (this.owned(next)) {
            this.focus = null
            this.apply(next.change)
        } else {
            // Not yours: try it on, and offer it
            this.focus = index
            this.setPreview(next.change)
            this.renderCards()
        }
    }

    /** A click on a card: an owned one fits; one you don't own is tried on, and a second click buys it. */
    private pick(index: number): void {
        const card = this.cards[index]
        if (!card || card.taken) return
        if (this.owned(card)) {
            if (this.selling && card.fitted) return this.trade() // the armed sale, confirmed
            this.focus = null
            this.selling = false
            return this.apply(card.change)
        }
        if (this.focus === index) return this.trade()
        this.focus = index
        this.selling = false
        this.setPreview(card.change)
        this.renderCards()
    }

    /**
     * B (✕ buys and □ sells on a pad): buy the card the keys stopped on, if the vault reaches; on the fitted part, arm a sale,
     * then sell. Nothing without a shop, or on a stock part.
     */
    trade(): void {
        const shop = this.options.shop
        if (!shop || !this.car) return
        if (this.focus !== null) {
            const card = this.cards[this.focus]
            const part = card && this.partOf(card)
            if (!part || !card.change.build) return
            if (!shop.buy(part.slot, part.id, card.change.build)) this.renderCards() // short: the readout says by how much
            return
        }
        const fitted = this.cards.find((card) => card.fitted)
        const part = fitted && this.partOf(fitted)
        if (!part || priceOf(this.car.id, part.slot, part.id) === 0) return
        if (!this.selling) {
            this.selling = true
            return this.renderCards()
        }
        this.selling = false
        shop.sell(part.slot, part.id)
    }

    /** The part a card puts on the car, where the open category is a shop slot. */
    private partOf(card: Card): { slot: Slot; id: string } | null {
        if (!shopSlots.includes(this.category) || !card.change.build) return null
        const slot = this.category as Slot
        const change = card.change.build
        return { slot, id: partIn({ ...this.build, ...change, engine: { ...this.build.engine, ...change.engine } }, slot) }
    }

    /** Owned, stock, or not for sale (no shop: everything's open). */
    private owned(card: Card): boolean {
        const shop = this.options.shop
        const part = shop ? this.partOf(card) : null
        return !shop || !part || shop.owns(this.car.id, part.slot, part.id)
    }

    private stepCar(step: number): void {
        // The next car no other player is driving
        const order = this.options.cars.map((car) => car.id).filter((id) => id === this.car.id || !this.options.takenBy?.(id))
        this.options.onSelectCar(order[(order.indexOf(this.car.id) + step + order.length) % order.length])
    }

    /** ← →: draw at the neighbouring quality (Auto first). */
    private stepQuality(step: number): void {
        const quality = this.options.quality
        if (!quality) return
        const at = modeOrder.indexOf(quality.mode())
        quality.onPick(modeOrder[(at + step + modeOrder.length) % modeOrder.length])
    }

    /** ← →: load the neighbouring lap. */
    private stepLap(step: number): void {
        const laps = this.options.laps ?? []
        const at = laps.findIndex((lap) => lap.id === this.options.lapId)
        const next = laps[(at + step + laps.length) % laps.length]
        if (next) this.options.onSelectLap?.(next.id)
    }

    private apply(change: Change): void {
        this.preview = null
        this.options.onPreview?.(null)
        if (change.mode) this.options.mode?.onPick(change.mode)
        if (change.lap) this.options.onSelectLap?.(change.lap)
        if (change.car) this.options.onSelectCar(change.car)
        if (change.build) this.options.onChange(change.build)
        if (change.quality) this.options.quality?.onPick(change.quality)
        if (change.radio) this.options.radio?.onPick(change.radio)
    }

    /** After a quality change (a pick, or Auto stepping down): the dock, the cards, the sheet. */
    refreshQuality(): void {
        if (!this.car) return
        this.renderRail()
        if (this.category === 'quality') this.renderCards()
        this.renderSheet()
    }

    /** Someone picked up another device: the dock's word and the shop's buttons. */
    refreshDevice(): void {
        if (!this.car) return
        this.renderRail()
        this.renderCards()
        this.renderSheet()
    }

    /** After a station change (a card, or Y): the dock, the cards, the sheet. */
    refreshRadio(): void {
        if (!this.car) return
        this.renderRail()
        if (this.category === 'radio') this.renderCards()
        this.renderSheet()
    }

    private setPreview(change: Change | null): void {
        this.preview = change
        this.renderSheet()
        this.options.onPreview?.(change?.build ?? null)
    }

    // ------------------------------------------------------------------ render

    private renderRail(): void {
        const on = flowSteps.includes(this.category) ? this.category : settings.includes(this.category) ? null : 'parts'
        for (const [name, button] of Object.entries(this.steps)) button?.classList.toggle('is-active', name === on)
        for (const [id, row] of this.rows) row.classList.toggle('is-active', id === this.category)
        for (const [id, row] of this.docks) row.classList.toggle('is-active', id === this.category)
        const quality = this.options.quality
        const value = this.docks.get('quality')?.querySelector('b')
        if (quality && value) value.textContent = quality.mode() === 'auto' ? 'Auto' : tiers[quality.mode() as keyof typeof tiers].name
        const radio = this.docks.get('radio')?.querySelector('b')
        if (radio && this.options.radio) radio.textContent = this.options.radio.short()
        const controls = this.docks.get('controls')?.querySelector('b')
        if (controls && this.options.controls) controls.textContent = this.options.controls.device() === 'keys' ? 'Keys' : 'Pad'
        this.rows.get('cams')!.textContent = families[this.car.id].camLabel
    }

    private renderCards(): void {
        this.cards = this.cardsFor(this.category)
        // A part's fit: the lap with it fitted, vs stock. Printed only where it tells the cards apart.
        const mix = this.options.track?.mix
        const fits =
            this.category === 'lap'
                ? this.cards.map((card) => trackFit(this.car.id, this.build, this.lap(card.change.lap)!.mix).total) // the build on each lap
                : mix && !flowSteps.includes(this.category) && !settings.includes(this.category)
                  ? this.cards.map((card) => trackFit(this.car.id, { ...this.build, ...card.change.build }, mix).total)
                  : null
        const telling = !!fits && new Set(fits.map(percent)).size > 1
        this.cardRow.dataset.category = this.category
        this.cardRow.innerHTML = this.cards.map((card, index) => this.cardHtml(card, index, telling ? fits![index] : null)).join('')
        ;(this.cardRow.querySelector('.is-focus') ?? this.cardRow.querySelector('.is-fitted'))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        this.markOverflow()
    }

    /** More cards than room: the row scrolls, and fades on the side that has more. */
    private markOverflow(): void {
        const row = this.cardRow
        const end = row.scrollWidth - row.clientWidth
        row.classList.toggle('is-more-before', end > 1 && row.scrollLeft > 1)
        row.classList.toggle('is-more-after', end > 1 && row.scrollLeft < end - 1)
    }

    private cardHtml(card: Card, index: number, fit: number | null): string {
        const box = card.swatches
            ? `<div class="bd-box is-paint">${card.swatches.map((color) => `<i style="background:${color}"></i>`).join('')}</div>`
            : card.thumbs
              ? `<div class="bd-box is-many">${card.thumbs.map((src) => `<img src="${src}" alt="" draggable="false">`).join('')}</div>`
            : card.outline
              ? `<div class="bd-box is-lap">${card.outline}</div>`
              : card.meter !== undefined
                ? `<div class="bd-box is-meter"><i class="bd-cells is-ink"><em style="width:${cellWidth(card.meter)}px"></em></i></div>`
              : card.shape
                ? `<div class="bd-box is-shape">${shapeSvg(card.shape)}</div>`
              : `<div class="bd-box${card.cover ? ' is-cover' : ''}">${card.thumb ? `<img src="${card.thumb}" alt="" draggable="false">` : ''}</div>`
        const chips =
            card.custom && card.fitted
                ? `<div class="bd-chips">${(Object.keys(swatches) as (keyof PaintColors)[])
                      .map(
                          (channel) =>
                              `<div class="bd-chip-row"><span>${channel}</span>${swatches[channel]
                                  .map((color) => `<i data-channel="${channel}" data-color="${color}" class="${this.build.custom[channel] === color ? 'is-on' : ''}" style="background:${color}"></i>`)
                                  .join('')}</div>`,
                      )
                      .join('')}</div>`
                : ''
        const left = fit !== null ? `<b class="${tone(fit)}">${percent(fit)}</b>` : card.tag ? `<b class="${card.dim ? 'is-dim' : ''}">${card.tag}</b>` : '<b></b>'
        const shop = this.options.shop
        const part = shop ? this.partOf(card) : null
        const focused = this.focus === index
        // The shop's word on the right: owned or not, what it costs, and what B would do here
        let readout = ''
        let right: string
        if (card.note !== undefined) right = `<span class="${card.fitted ? 'is-lit' : ''}">${card.note}</span>`
        else if (card.fitted && this.selling && part) {
            readout = ' is-sell'
            right = `<span>${shop?.keys?.().sell ?? 'B'} sell +${number(sellPrice(this.car.id, part.slot, part.id))}?</span>`
        } else if (card.fitted) right = '<span class="is-lit">Fitted</span>'
        else if (shop && part && card.price && !shop.owns(this.car.id, part.slot, part.id)) {
            const short = card.price - shop.credits()
            if (focused && short > 0) right = `<span class="is-alert">Need ${number(short)}</span>`
            else if (focused) {
                readout = ' is-buy'
                right = `<span>${shop.keys?.().buy ?? 'B'} buy ${number(card.price)}</span>`
            } else right = `<span class="${short > 0 ? 'is-short' : ''}">${credits(card.price)}</span>`
        } else if (shop && part && card.price) right = '<span>Owned</span>'
        else right = shop || !shopSlots.includes(this.category) ? '' : '<span>Open</span>' // Free Range: no prices
        return `<div class="bd-card${card.fitted ? ' is-fitted' : ''}${focused ? ' is-focus' : ''}${card.custom ? ' is-custom' : ''}${card.taken ? ' is-taken' : ''}" role="button" tabindex="-1" data-index="${index}">
            ${box}
            <span class="bd-card-name">${card.name}</span>
            ${chips || `<p class="bd-tagline">${card.tagline}</p>`}
            <div class="bd-readout${readout}">${left}${right}</div>
        </div>`
    }

    private cardsFor(category: Category): Card[] {
        const build = this.build
        const car = this.car.id
        switch (category) {
            case 'mode':
                return this.modeCards()
            case 'lap':
                return (this.options.laps ?? []).map((lap) => ({
                    name: lap.name,
                    tagline: `${this.roundOf(lap.id)}${Math.round(lap.length)} m · ${lap.blurb}`,
                    outline: lapOutline(lap),
                    price: null,
                    note: formatTime(this.options.bestLap?.(lap.id, car) ?? null, 1),
                    fitted: lap.id === this.options.lapId,
                    change: { lap: lap.id },
                }))
            case 'car':
                return this.options.cars.map((spec) => ({
                    name: spec.name,
                    tagline: spec.tagline,
                    thumb: `/ui/parts/car-${spec.id}.jpg`,
                    cover: true,
                    tag: spec.code,
                    price: null,
                    fitted: spec.id === car,
                    change: { car: spec.id },
                    // Another player's car: theirs while they're at the screen
                    ...(spec.id !== car && this.options.takenBy?.(spec.id) ? { note: `${this.options.takenBy(spec.id)}'s`, taken: true } : {}),
                }))
            case 'paint': {
                const cards: Card[] = liveries(car).map((livery) => ({
                    name: livery.name,
                    tagline: livery.price === 0 ? `${this.car.name}'s factory colours.` : 'Body, accent and stripe.',
                    swatches: [livery.body, livery.accent, livery.stripe],
                    price: livery.price,
                    fitted: build.livery === livery.id,
                    change: { build: { livery: livery.id } },
                }))
                cards.push({
                    name: 'Custom',
                    tagline: 'Pick each colour.',
                    swatches: [build.custom.body, build.custom.accent, build.custom.stripe],
                    price: customPaintPrice,
                    fitted: build.livery === 'custom',
                    change: { build: { livery: 'custom' } },
                    custom: true,
                })
                return cards
            }
            case 'tire':
                return tireOrder.map((id) => part(tires[id], `/ui/parts/tire-${id}.jpg`, tirePrices[id], build.tire === id, { tire: id }))
            case 'block':
                return this.engineCards(blockOrder.map((id) => [families[car].blocks[id], `block-${id}`, { ...build.engine, block: id }]))
            case 'cams':
                return this.engineCards(camOrder.map((id) => [families[car].cams[id], `cams-${id}`, { ...build.engine, cams: id }]))
            case 'intake':
                return this.engineCards(intakeOrder.map((id) => [families[car].intakes[id], `intake-${id}`, { ...build.engine, intake: id }]))
            case 'turbo':
                return turboOrder.map((id) => part(turbos[id], `/ui/parts/${car}-turbo-${id}.jpg`, turbos[id].price, build.turbo === id, { turbo: id }))
            case 'shocks':
                return shockOrder.map((id) => part(shocks[id], shocks[id].thumb, shocks[id].price, build.shocks === id, { shocks: id }))
            case 'gun':
                return gunOrder.map((id) => part(guns[id], `/ui/parts/arsenal-${id}.jpg`, guns[id].price, build.gun === id, { gun: id }))
            case 'rockets':
                return rocketOrder.map((id) => part(rockets[id], `/ui/parts/arsenal-${id}.jpg`, rockets[id].price, build.rockets === id, { rockets: id }))
            case 'bombs':
                return bombOrder.map((id) => part(bombs[id], `/ui/parts/arsenal-${id}.jpg`, bombs[id].price, build.bombs === id, { bombs: id }))
            case 'armor':
                return armorOrder.map((id) => part(armors[id], `/ui/parts/${car}-armor-${id}.jpg`, armors[id].price, build.armor === id, { armor: id }))
            case 'quality':
                return this.qualityCards()
            case 'radio':
                return this.radioCards()
            case 'controls':
                return []
        }
    }

    /** Free Range shows what's open; Tournament its laps in order, the ones raced already faint. */
    private modeCards(): Card[] {
        const mode = this.options.mode
        if (!mode) return []
        const { number, round, laps } = mode.cup
        const outlines = laps.map((id) => this.lap(id)).filter((lap) => lap !== null)
        return [
            {
                name: modeNames.free,
                tagline: 'Any lap, every part open. Find the setup that suits it.',
                thumbs: ['/ui/parts/tire-mudTerrain.jpg', `/ui/parts/${this.car.id}-turbo-single.jpg`, '/ui/parts/shock-coilover.jpg'],
                price: null,
                tag: 'ALL PARTS',
                fitted: mode.current === 'free',
                change: { mode: 'free' },
            },
            {
                name: modeNames.cup,
                tagline: 'Lap by lap for prize money. Arm the car as you win.',
                outline: outlines.map((lap, i) => `<span class="${i < round ? 'is-raced' : ''}">${lapOutline(lap, 32)}</span>`).join(''),
                price: null,
                tag: `CUP ${number}`,
                note: `Round ${round + 1}/${laps.length}`,
                fitted: mode.current === 'cup',
                change: { mode: 'cup' },
            },
        ]
    }

    /** In a tournament, a lap's place in the cup, for its card: 'Round 2, up next · '. */
    private roundOf(lapId: string): string {
        const mode = this.options.mode
        const at = mode?.current === 'cup' ? mode.cup.laps.indexOf(lapId) : -1
        return at < 0 ? '' : `Round ${at + 1}${at === mode!.cup.round ? ', up next' : ''} · `
    }

    /**
     * The quality cards: Auto, then the tiers. Each one's meter is its GPU cost on this screen (its
     * cost a megapixel × the pixels it draws here) against the dearest, and its tag the lines it draws.
     */
    private qualityCards(): Card[] {
        const quality = this.options.quality
        if (!quality) return []
        const costOf = (tier: QualityTier) => tier.cost * tierPixels(tier)
        const dearest = Math.max(...Object.values(tiers).map(costOf))
        const meter = (tier: QualityTier) => Math.max(1, Math.round((16 * costOf(tier)) / dearest))
        const mode = quality.mode()
        const drawn = quality.tier()
        return modeOrder.map((id) => {
            const tier = id === 'auto' ? drawn : tiers[id]
            return {
                name: id === 'auto' ? 'Auto' : tier.name,
                tagline: id === 'auto' ? 'Steps down by itself when the frame rate drops.' : tier.tagline,
                meter: meter(tier),
                tag: id === 'auto' ? tier.name : lines(tier),
                price: null,
                fitted: id === mode,
                change: { quality: id },
            }
        })
    }

    /** The radio's cards: each station's shape and length; the picked one's ON, the rest say whose song it is. */
    private radioCards(): Card[] {
        const radio = this.options.radio
        if (!radio) return []
        const station = radio.station()
        return radio.cards().map((card) => ({
            name: card.name,
            tagline: card.tagline,
            shape: card.card,
            tag: card.length === null ? '-:--' : clock(card.length),
            dim: card.length === null,
            price: null,
            note: card.station === station ? (card.station === 'off' ? '' : 'On') : card.home,
            fitted: card.station === station,
            change: { radio: card.station },
        }))
    }

    /**
     * RADIO's sheet: the lap, the hovered (else picked) station's song and its shape, then every
     * lap's pick, this one's lit.
     */
    private renderRadioSheet(hovered: Station | undefined): void {
        const radio = this.options.radio!
        const cards = radio.cards()
        const shown = cards.find((card) => card.station === (hovered ?? radio.station())) ?? cards[0]
        this.trackName.style.display = ''
        this.fitWell.style.display = 'none'
        this.trackName.textContent = radio.lap()
        this.songWell.querySelector('.bd-song-name')!.textContent = shown.name
        this.songWell.querySelector('.bd-song-shape')!.innerHTML = shapeSvg(shown.sheet)
        this.stats.classList.add('is-picks')
        this.stats.innerHTML = radio
            .picks()
            .map((pick) => `<div class="bd-line${pick.here ? ' is-here' : ''}"><span>${pick.label}</span><b>${pick.pick}</b></div>`)
            .join('')
    }

    /** Cards for one engine part: the whole engine with that part in, the other two as fitted. */
    private engineCards(options: [{ name: string; tagline: string; price: number }, string, EngineBuild][]): Card[] {
        const fitted = this.build.engine
        return options.map(([spec, thumb, engine]) =>
            part(
                spec,
                `/ui/parts/${this.car.id}-${thumb}.jpg`,
                spec.price,
                engine.block === fitted.block && engine.cams === fitted.cams && engine.intake === fitted.intake,
                { engine },
            ),
        )
    }

    /**
     * QUALITY's sheet: the frame rate now, then what the shown tier draws (a hovered card's, else
     * the one drawn). A hovered tier's changes are lit: white where it draws more, red where less.
     */
    private renderQualitySheet(hovered: QualityMode | undefined): void {
        const quality = this.options.quality!
        const drawn = quality.tier()
        const shown = hovered ? (hovered === 'auto' ? drawn : tiers[hovered]) : drawn
        this.trackName.style.display = this.fitWell.style.display = ''
        this.trackName.textContent = hovered === 'auto' || (!hovered && quality.mode() === 'auto') ? `Auto · ${drawn.name}` : shown.name
        this.fitTotal.textContent = String(Math.round(quality.frameRate()))
        this.fitTotal.className = 'bd-fit-total'
        const rows: [string, (tier: QualityTier) => string, (tier: QualityTier) => number][] = [
            ['Resolution', (t) => lines(t), (t) => tierPixels(t)],
            ['Glow', (t) => (t.bloom ? 'On' : 'Off'), (t) => +t.bloom],
            ['Focus blur', (t) => (t.tilt ? 'On' : 'Off'), (t) => +t.tilt],
            ['Lamp light', (t) => ({ all: 'All', player: 'Yours', none: 'None' })[t.lamps], (t) => ['none', 'player', 'all'].indexOf(t.lamps)],
            ['Sun shadow', (t) => `${t.shadowMap / 1024}K`, (t) => t.shadowMap],
            ['Contact shadow', (t) => (t.ao ? 'On' : 'Off'), (t) => +t.ao],
            ['Dust', (t) => `${Math.round(t.dust * 100)}%`, (t) => t.dust],
        ]
        this.fitRows.innerHTML = rows
            .map(([label, value, rank]) => {
                const delta = rank(shown) - rank(drawn)
                const tone = Math.abs(delta) < 1e-6 ? '' : delta > 0 ? 'is-up' : 'is-down'
                return `<div class="bd-line"><span>${label}</span><b class="${tone}">${value(shown)}</b></div>`
            })
            .join('')
    }

    private lap(id: string | undefined): LapOption | null {
        return this.options.laps?.find((lap) => lap.id === id) ?? null
    }

    private renderSheet(): void {
        if (!this.car) return
        const shop = this.options.shop
        if (shop && this.vaultCredits && this.vaultCaption) {
            this.vaultCredits.textContent = number(shop.credits())
            this.vaultCaption.textContent = shop.caption()
            // Whose vault, with more than one at the screen: their tag in their colour
            const seat = this.options.seat?.() ?? null
            if (this.vaultSeat) {
                // The tag stands for the word (the head keeps to one line beside the cup)
                this.vaultSeat.textContent = seat?.tag ?? ''
                this.vaultSeat.closest('.bd-vault')?.classList.toggle('has-seat', !!seat)
                if (seat) this.vaultSeat.style.background = seat.color
            }
            if (this.vaultKeys) {
                const { buy, sell } = shop.keys?.() ?? { buy: 'B', sell: 'B' }
                this.vaultKeys.textContent = `${buy} buy · ${sell} ${sell} sell`
            }
        }
        const preview = this.preview
        const settingsOpen = settings.includes(this.category)
        const radioOpen = this.category === 'radio' && !!this.options.radio
        this.stats.style.display = settingsOpen && !radioOpen ? 'none' : ''
        this.songWell.style.display = radioOpen ? '' : 'none'
        this.stats.classList.remove('is-picks')
        this.fitNote.textContent = settingsOpen ? 'fps' : 'vs stock'
        if (this.category === 'quality' && this.options.quality) return this.renderQualitySheet(preview?.quality)
        if (radioOpen) return this.renderRadioSheet(preview?.radio)
        if (this.category === 'controls') return // the drawing says it all: only the vault stays
        const target: Build = preview?.build ? { ...this.build, ...preview.build } : this.build

        // The lap it's judged on: a hovered lap card's, else the loaded one's (none on the proving grid)
        const shown = (preview?.lap ? this.lap(preview.lap) : null) ?? this.options.track
        this.trackName.style.display = this.fitWell.style.display = shown ? '' : 'none'
        if (shown) {
            const { mix } = shown
            this.trackName.textContent = shown.name
            const fit = trackFit(this.car.id, target, mix)
            this.fitTotal.textContent = percent(fit.total)
            this.fitTotal.className = `bd-fit-total ${tone(fit.total)}`
            this.fitRows.innerHTML = (Object.entries(mix) as [Terrain, number][])
                .sort((a, b) => b[1] - a[1])
                .map(([terrain, share]) => {
                    const rating = fit.byTerrain[terrain] ?? 1
                    const lit = Math.max(1, Math.round(clamp01(share) * 10))
                    return `<div class="bd-line"><span>${terrainLabels[terrain]}</span><i class="bd-cells is-share"><em style="width:${cellWidth(lit)}px"></em></i><b class="${tone(rating)}">${percent(rating)}</b></div>`
                })
                .join('')
        }

        // 16 cells: what stays lit, then the cells a preview gains (white) or loses (red)
        const now = buildStats(this.car, this.build)
        const next = buildStats(this.car, target)
        this.stats.innerHTML = (Object.keys(statLabels) as StatId[])
            .map((id) => {
                const kept = Math.round(clamp01(Math.min(now[id], next[id])) * 16)
                const delta = next[id] - now[id]
                const moved = Math.abs(delta) > 0.005 ? Math.min(16 - kept, Math.max(1, Math.round(Math.abs(delta) * 16))) : 0
                const change = moved > 0 ? `<em class="${delta > 0 ? 'bd-gain' : 'bd-loss'}" style="left:${kept * 6}px;width:${cellWidth(moved)}px"></em>` : ''
                return `<div class="bd-line"><span>${statLabels[id]}</span><i class="bd-cells"><em style="width:${cellWidth(kept)}px"></em>${change}</i></div>`
            })
            .join('')
    }
}

/**
 * A lap from above, fitted into its lightbox (x right, z down, as the race map draws it before
 * it turns): a soft road under a fine line, broken where a gap leaves no road, and the start
 * line across it.
 */
function lapOutline(lap: LapOption, width = 96): string {
    const points = lap.outline.runs.flat()
    const xs = points.map(([x]) => x)
    const zs = points.map(([, z]) => z)
    const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    // The box draws at about 96 × 52 px: the start tick is 10 px long whatever the lap's size
    const perPixel = Math.max((maxX - minX) / width, (maxZ - minZ) / 52)
    const d = lap.outline.runs.map((run) => `M${run.map(([x, z]) => `${x} ${z}`).join(' L')}${lap.outline.closed ? 'Z' : ''}`).join(' ')
    const [[ax, az], [bx, bz]] = lap.start
    const [cx, cz] = [(ax + bx) / 2, (az + bz) / 2]
    const across = Math.hypot(bx - ax, bz - az) || 1
    const reach = (5 * perPixel) / across
    const tick = `M${cx - (bx - ax) * reach} ${cz - (bz - az) * reach} L${cx + (bx - ax) * reach} ${cz + (bz - az) * reach}`
    const pad = 6 * perPixel
    return `<svg viewBox="${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <path class="bd-lap-road" d="${d}" vector-effect="non-scaling-stroke"/>
        <path class="bd-lap-line" d="${d}" vector-effect="non-scaling-stroke"/>
        <path class="bd-lap-start" d="${tick}" vector-effect="non-scaling-stroke"/>
    </svg>`
}

/**
 * A song's shape: a column of cells (4 px on a 6 px pitch) per entry, lit from the foot. The
 * unlit cells show faint, so OFF is an empty grid.
 */
function shapeSvg(columns: number[]): string {
    const width = columns.length * 6 - 2
    const paths = columns
        .map((lit, i) => {
            const x = 2 + i * 6
            return `<path class="bd-shape-off" d="M${x} 46V0"/>${lit > 0 ? `<path class="bd-shape-on" d="M${x} 46V${48 - lit * 6}"/>` : ''}`
        })
        .join('')
    return `<svg width="${width}" height="46" viewBox="0 0 ${width} 46" aria-hidden="true">${paths}</svg>`
}

/** A length as m:ss. */
function clock(seconds: number): string {
    const whole = Math.round(seconds)
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** A tier's lines on this screen, as a video size: 720P, 1080P, 2400P. */
function lines(tier: QualityTier): string {
    return `${Math.round(window.innerHeight * pixelRatio(tier, window.innerWidth, window.innerHeight))}p`
}

/** A part's card: what every catalogue part shares. */
function part(spec: { name: string; tagline: string }, thumb: string | undefined, price: number, fitted: boolean, build: Partial<Build>): Card {
    return { name: spec.name, tagline: spec.tagline, thumb, price, fitted, change: { build } }
}
