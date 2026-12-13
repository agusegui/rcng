// The paddock builder: what you see in the tent. Built from the Paper board "Garage — Paddock ·
// v3 · declutter" (page UI — System), where every zone has one job:
//
//   rail   where you are: the part categories, the open one lit;
//   cards  what you have: the open category's parts, each with its lap fit and price;
//   sheet  what it does: the build's lap fit vs stock, by terrain, and its stats.
//
// A stepper over the scene says where you are in the flow (car → parts → race); the go key
// sits under the sheet. Hovering a card tries it on (the sheet previews it); clicking, or
// ← →, fits it. Nothing else is printed: no key hints, no captions.
//
// Every part is unlocked for now; prices are shown so the shop can slot in when races start
// paying out credits.

import { buildStats, statLabels, terrainLabels, tirePrices, trackFit, type Build, type StatId, type Terrain, type TrackMix } from '../data/build'
import { armorOrder, armors, bombOrder, bombs, gunOrder, guns, rocketOrder, rockets } from '../data/arsenal'
import { customPaintPrice, liveries, swatches, type PaintColors } from '../data/paint'
import { blockOrder, camOrder, families, intakeOrder, type EngineBuild } from '../data/engines'
import { shockOrder, shocks, turboOrder, turbos } from '../data/parts'
import { tireOrder, tires } from '../data/tires'
import type { VehicleId, VehicleSpec } from '../data/vehicles'
import { skins } from './kit/skins'
import './kit/tokens.css'
import './builder.css'

export type Category = 'car' | 'paint' | 'tire' | 'block' | 'cams' | 'intake' | 'turbo' | 'shocks' | 'gun' | 'rockets' | 'bombs' | 'armor'

/** In ↑ ↓ order. The car is step one, so it has no rail row; the parts sit in the rail's four groups. */
const categories: { id: Category; label: string; group?: 'body' | 'engine' | 'chassis' | 'arsenal' }[] = [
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
]

/** The engine categories are the hood ones: they open the bay. */
export const engineCategories: Category[] = ['block', 'cams', 'intake', 'turbo']

/** The board is drawn on a 960 × 540 screen: bigger windows scale it in quarter steps. */
const BOARD = { width: 960, height: 540 }

interface Change {
    car?: VehicleId
    build?: Partial<Build>
}

interface Card {
    name: string
    tagline: string
    thumb?: string
    /** The render fills the lightbox (cars) instead of sitting in it (parts). */
    cover?: boolean
    swatches?: string[]
    /** What the readout shows where a part shows its fit (a car's code). */
    tag?: string
    /** Null: not for sale (cars). */
    price: number | null
    fitted: boolean
    change: Change
    custom?: boolean
}

export interface BuilderOptions {
    cars: VehicleSpec[]
    /** The lap the build is judged against (null on the proving grid). */
    track: { name: string; mix: TrackMix } | null
    /** "Race" on a lap, "Drive" on the proving grid. */
    goLabel: string
    onSelectCar: (id: VehicleId) => void
    onChange: (change: Partial<Build>) => void
    onGo: () => void
    /** A category opened (the scene shows what it's about: the engine ones open the hood). */
    onCategory?: (category: Category) => void
    /** A card is hovered (its build change), or no longer (null): try it on without fitting it. */
    onPreview?: (change: Partial<Build> | null) => void
}

const credits = (value: number) => (value === 0 ? 'Stock' : `${value.toLocaleString('en-US')} cr`)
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
    private readonly steps: Record<'car' | 'parts', HTMLElement>
    private readonly cardRow: HTMLElement
    private readonly stats: HTMLElement
    private readonly fitTotal: HTMLElement | null
    private readonly fitRows: HTMLElement | null
    private category: Category = 'tire'
    /** The part category the PARTS step goes back to. */
    private partCategory: Category = 'tire'
    private car!: VehicleSpec
    private build!: Build
    private cards: Card[] = []
    private preview: Change | null = null

    constructor(parent: HTMLElement, private readonly options: BuilderOptions) {
        const go = options.goLabel
        parent.insertAdjacentHTML(
            'beforeend',
            `<div class="bd">
                <nav class="bd-rail bd-housing"></nav>
                <div class="bd-mid">
                    <nav class="bd-steps">
                        <div class="bd-steps-well">
                            <button class="bd-step" type="button" data-step="car"><small>01</small>Car</button>
                            <button class="bd-step" type="button" data-step="parts"><small>02</small>Parts</button>
                            <button class="bd-step" type="button" data-step="go"><small>03</small>${go}</button>
                        </div>
                    </nav>
                    <section class="bd-cards"></section>
                </div>
                <div class="bd-side">
                    <aside class="bd-sheet bd-housing">
                        ${
                            options.track
                                ? `<span class="bd-track">${options.track.name}</span>
                                <div class="bd-well bd-fit">
                                    <div class="bd-fit-head"><b class="bd-fit-total"></b><small>vs stock</small></div>
                                    <div class="bd-lines bd-fit-rows"></div>
                                </div>`
                                : ''
                        }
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
        this.fitTotal = root.querySelector('.bd-fit-total')
        this.fitRows = root.querySelector('.bd-fit-rows')
        this.steps = { car: root.querySelector('[data-step="car"]')!, parts: root.querySelector('[data-step="parts"]')! }

        this.steps.car.addEventListener('click', () => this.setCategory('car'))
        this.steps.parts.addEventListener('click', () => this.setCategory(this.partCategory))
        root.querySelector('[data-step="go"]')!.addEventListener('click', () => options.onGo())
        root.querySelector('.bd-go')!.addEventListener('click', () => options.onGo())

        const rail = root.querySelector('.bd-rail')!
        let group: HTMLElement | null = null
        for (const { id, label, group: name } of categories) {
            if (!name) continue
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
            if (card) this.apply(this.cards[Number(card.dataset.index)].change)
        })
        this.cardRow.addEventListener('pointerover', (event) => {
            const card = (event.target as HTMLElement).closest<HTMLElement>('.bd-card')
            const change = card ? this.cards[Number(card.dataset.index)].change : null
            if (change !== this.preview) this.setPreview(change)
        })
        this.cardRow.addEventListener('pointerleave', () => this.setPreview(null))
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
        if (!visible) this.setPreview(null)
    }

    /** Show a car and its build (call after any change). */
    setState(car: VehicleSpec, build: Build): void {
        this.car = car
        this.build = build
        this.applySkin(car.id)
        this.renderRail()
        this.renderCards()
        this.renderSheet()
    }

    /** The garage wears the car's own pod: its housing, wells, print and lamp. */
    private applySkin(id: VehicleId): void {
        const { pod, red } = skins[id]
        const vars: Record<string, string> = {
            '--sk-housing': pod.housing,
            '--sk-sheen': pod.sheen,
            '--sk-well': pod.well,
            '--sk-lip': pod.lip,
            '--sk-label': pod.label,
            '--sk-icon': pod.icon,
            '--sk-lamp': pod.accent,
            '--sk-red': red,
        }
        for (const [name, value] of Object.entries(vars)) this.root.style.setProperty(name, value)
    }

    /** Lay the board out at the window's scale: 1×, 1.25×, 1.5× … up to 2×. */
    private fitToWindow(): void {
        const fit = Math.min(window.innerWidth / BOARD.width, window.innerHeight / BOARD.height)
        const scale = Math.max(1, Math.min(2, Math.floor(fit * 4) / 4))
        this.root.style.zoom = String(scale)
        this.root.style.width = `${window.innerWidth / scale}px`
        this.root.style.height = `${window.innerHeight / scale}px`
    }

    get currentCategory(): Category {
        return this.category
    }

    setCategory(category: Category): void {
        this.category = category
        if (category !== 'car') this.partCategory = category
        this.setPreview(null)
        this.renderRail()
        this.rows.get(category)?.scrollIntoView({ block: 'nearest' }) // the rail scrolls on short screens
        this.renderCards()
        this.options.onCategory?.(category)
    }

    /** ↑ ↓: previous / next category (the car sits above Paint). */
    stepCategory(step: number): void {
        const index = categories.findIndex((c) => c.id === this.category)
        this.setCategory(categories[(index + step + categories.length) % categories.length].id)
    }

    /** ← →: fit the neighbouring card of the open category. */
    stepCard(step: number): void {
        if (this.category === 'car') return this.stepCar(step)
        const fitted = this.cards.findIndex((card) => card.fitted)
        const next = this.cards[(fitted + step + this.cards.length) % this.cards.length]
        if (next) this.apply(next.change)
    }

    private stepCar(step: number): void {
        const order = this.options.cars.map((car) => car.id)
        this.options.onSelectCar(order[(order.indexOf(this.car.id) + step + order.length) % order.length])
    }

    private apply(change: Change): void {
        this.preview = null
        this.options.onPreview?.(null)
        if (change.car) this.options.onSelectCar(change.car)
        if (change.build) this.options.onChange(change.build)
    }

    private setPreview(change: Change | null): void {
        this.preview = change
        this.renderSheet()
        this.options.onPreview?.(change?.build ?? null)
    }

    // ------------------------------------------------------------------ render

    private renderRail(): void {
        const onCar = this.category === 'car'
        this.steps.car.classList.toggle('is-active', onCar)
        this.steps.parts.classList.toggle('is-active', !onCar)
        for (const [id, row] of this.rows) row.classList.toggle('is-active', id === this.category)
        this.rows.get('cams')!.textContent = families[this.car.id].camLabel
    }

    private renderCards(): void {
        this.cards = this.cardsFor(this.category)
        // A part's fit: the lap with it fitted, vs stock. Printed only where it tells the cards apart.
        const mix = this.options.track?.mix
        const fits = mix && this.category !== 'car' ? this.cards.map((card) => trackFit(this.car.id, { ...this.build, ...card.change.build }, mix).total) : null
        const telling = !!fits && new Set(fits.map(percent)).size > 1
        this.cardRow.dataset.category = this.category
        this.cardRow.innerHTML = this.cards.map((card, index) => this.cardHtml(card, index, telling ? fits![index] : null)).join('')
        this.cardRow.querySelector('.is-fitted')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
        const left = fit !== null ? `<b class="${tone(fit)}">${percent(fit)}</b>` : card.tag ? `<b>${card.tag}</b>` : '<b></b>'
        const right = card.fitted ? '<span class="is-lit">Fitted</span>' : card.price !== null ? `<span>${credits(card.price)}</span>` : ''
        return `<div class="bd-card${card.fitted ? ' is-fitted' : ''}${card.custom ? ' is-custom' : ''}" role="button" tabindex="-1" data-index="${index}">
            ${box}
            <span class="bd-card-name">${card.name}</span>
            ${chips || `<p class="bd-tagline">${card.tagline}</p>`}
            <div class="bd-readout">${left}${right}</div>
        </div>`
    }

    private cardsFor(category: Category): Card[] {
        const build = this.build
        const car = this.car.id
        switch (category) {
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
        }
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

    private renderSheet(): void {
        if (!this.car) return
        const preview = this.preview
        const target: Build = preview?.build ? { ...this.build, ...preview.build } : this.build

        if (this.fitTotal && this.fitRows && this.options.track) {
            const { mix } = this.options.track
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

/** A part's card: what every catalogue part shares. */
function part(spec: { name: string; tagline: string }, thumb: string | undefined, price: number, fitted: boolean, build: Partial<Build>): Card {
    return { name: spec.name, tagline: spec.tagline, thumb, price, fitted, change: { build } }
}
