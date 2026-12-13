import { driveModes, type DriveMode } from '../data/drivetrain'
import { turboCharges } from '../data/parts'
import { surfaces } from '../data/surfaces'
import type { VehiclePhysics } from '../physics/VehiclePhysics'
import './hud.css'

const wheelLabels = ['FR', 'FL', 'RR', 'RL']

/**
 * While driving: speed, drive mode and revs, turbo charges, what each wheel stands on, and the
 * controls.
 */
export class DriveHud {
    private readonly root: HTMLElement
    private readonly speedValue: HTMLElement
    private readonly drive: HTMLElement
    private readonly modeBadges: Record<DriveMode, HTMLElement>
    private readonly tach: HTMLElement
    private readonly rpm: HTMLElement
    private readonly boost: HTMLElement
    private readonly chargeCells: HTMLElement[]
    private readonly buildLine: HTMLElement
    private readonly wheelChips: HTMLElement[] = []
    private readonly status: HTMLElement
    private lastUpdate = 0
    private frames = 0
    private fps = 0

    constructor(parent: HTMLElement, private readonly backend: string) {
        parent.insertAdjacentHTML(
            'beforeend',
            `<div class="hud">
                <section class="hud-panel">
                    <div class="hud-speed"><span class="hud-speed-value">0</span><span class="hud-speed-unit">km/h</span></div>
                    <div class="hud-drive">
                        <span class="hud-modes">${(['high', 'low'] as DriveMode[]).map((id) => `<b data-mode="${id}" title="${driveModes[id].name}: ${driveModes[id].tagline}">${driveModes[id].code}</b>`).join('')}</span>
                        <span class="hud-tach"><i></i></span>
                        <span class="hud-rpm">0</span>
                    </div>
                    <div class="hud-boost"><span class="hud-boost-label">Turbo</span><span class="hud-charges">${'<i><em></em></i>'.repeat(turboCharges.perLap)}</span></div>
                    <div class="hud-build"></div>
                    <div class="hud-wheels"></div>
                    <div class="hud-status"></div>
                </section>
                <footer class="hud-help">
                    <span><b>WASD</b> drive</span><span><b>X</b> 2H / 4L</span><span><b>Shift</b> turbo ×${turboCharges.perLap}/lap</span><span><b>Space</b> jump</span>
                    <span><b>B</b> brake</span><span><b>B + steer</b> slide</span><span><b>R</b> respawn</span><span><b>C</b> camera</span><span><b>Drag</b> orbit</span>
                    <span class="hud-help-race"><b>Enter</b> restart lap</span><span><b>G</b> garage</span>
                    <span><b>F</b> gun</span><span><b>E</b> rockets</span><span><b>Q</b> bomb</span><span><b>M</b> mute</span>
                </footer>
            </div>`,
        )
        const root = parent.querySelector<HTMLElement>('.hud')!
        this.root = root
        this.speedValue = root.querySelector('.hud-speed-value')!
        this.drive = root.querySelector('.hud-drive')!
        this.modeBadges = {
            high: this.drive.querySelector('[data-mode="high"]')!,
            low: this.drive.querySelector('[data-mode="low"]')!,
        }
        this.tach = this.drive.querySelector('.hud-tach i')!
        this.rpm = this.drive.querySelector('.hud-rpm')!
        this.boost = root.querySelector('.hud-boost')!
        this.chargeCells = [...root.querySelectorAll<HTMLElement>('.hud-charges em')]
        this.buildLine = root.querySelector('.hud-build')!
        this.status = root.querySelector('.hud-status')!
        const wheels = root.querySelector('.hud-wheels')!
        for (const label of wheelLabels) {
            const chip = document.createElement('div')
            chip.className = 'hud-wheel'
            chip.innerHTML = `<span class="hud-wheel-pos">${label}</span><span class="hud-wheel-surface">—</span><span class="hud-wheel-grip"></span>`
            wheels.appendChild(chip)
            this.wheelChips.push(chip)
        }
    }

    setVisible(visible: boolean): void {
        this.root.classList.toggle('is-hidden', !visible)
    }

    /** One line naming what's fitted, e.g. "E3 Trumpet V8 · T3 Big Single · S2 Street Coilovers". */
    setBuild(line: string): void {
        this.buildLine.textContent = line
    }

    /** A press of boost: `lit` lit a charge, otherwise the tank was empty. A lap refill flashes too. */
    flashCharge(kind: 'lit' | 'empty' | 'refill'): void {
        const name = `is-${kind}`
        this.boost.classList.remove(name)
        void this.boost.offsetWidth // restart the animation
        this.boost.classList.add(name)
    }

    /** The transfer case moved: the incoming badge blinks for the shift. */
    flashShift(): void {
        this.drive.classList.remove('is-shift')
        void this.drive.offsetWidth // restart the animation
        this.drive.classList.add('is-shift')
    }

    update(vehicle: VehiclePhysics, elapsed: number, timeScale: number): void {
        // Drive mode and tach run every frame: the needle is the feel of the range
        for (const id of ['high', 'low'] as DriveMode[]) {
            this.modeBadges[id].classList.toggle('is-on', vehicle.mode === id)
            this.modeBadges[id].classList.toggle('is-advised', vehicle.advice === id)
        }
        this.drive.classList.toggle('is-low', vehicle.mode === 'low')
        this.drive.classList.toggle('is-shifting', vehicle.shifting > 0)
        this.drive.classList.toggle('is-limiting', vehicle.limiting || vehicle.revs > 1)
        this.tach.style.transform = `scaleX(${Math.min(vehicle.revs, 1).toFixed(3)})`

        // Charges run every frame: the burning one drains, a regained one fills (proving grid)
        const burning = vehicle.burn > 0
        this.chargeCells.forEach((cell, index) => {
            let fill = index < vehicle.charges ? 1 : 0
            if (index === vehicle.charges) fill = burning ? vehicle.burn / vehicle.burnLength : vehicle.regen
            cell.style.transform = `scaleX(${fill.toFixed(3)})`
            cell.classList.toggle('is-burning', burning && index === vehicle.charges)
            cell.classList.toggle('is-regen', !burning && index === vehicle.charges)
        })
        this.boost.classList.toggle('is-lit', vehicle.boostLevel > 0.98)

        this.frames++
        if (elapsed - this.lastUpdate < 0.1) return
        this.fps = this.frames / (elapsed - this.lastUpdate)
        this.frames = 0
        this.lastUpdate = elapsed

        // Folio's world runs at `timeScale`× real time; show what the player perceives
        this.speedValue.textContent = String(Math.round(Math.abs(vehicle.forwardSpeed) * timeScale * 3.6))
        // Revs read 0.12 at idle (VehiclePhysics): idle → 800 rpm, 1 → the family's redline
        const redline = vehicle.parts.engine.redline
        const rpm = 800 + ((redline - 800) * (Math.min(vehicle.revs, 1.08) - 0.12)) / 0.88
        this.rpm.textContent = (Math.round(rpm / 100) * 100).toLocaleString('en-US')

        vehicle.wheels.forEach((wheel, index) => {
            const chip = this.wheelChips[index]
            chip.style.setProperty('--surface', surfaces[wheel.surface].color)
            const spinning = wheel.inContact && wheel.driven && wheel.slip > 0.3
            const sliding = wheel.inContact && !spinning && index >= 2 && vehicle.slide > 0.35
            chip.classList.toggle('is-airborne', !wheel.inContact)
            chip.classList.toggle('is-driven', wheel.driven)
            chip.classList.toggle('is-spinning', spinning)
            chip.classList.toggle('is-sliding', sliding)
            chip.querySelector('.hud-wheel-surface')!.textContent = wheel.inContact ? surfaces[wheel.surface].name : 'Air'
            chip.querySelector('.hud-wheel-grip')!.textContent = spinning ? 'Spin' : sliding ? 'Slide' : wheel.inContact ? `${Math.round((wheel.grip / vehicle.spec.wheels.frictionSlip) * 100)}%` : ''
        })

        this.status.textContent = `${this.backend} · ${Math.round(this.fps)} fps${vehicle.flips ? ` · flips ${vehicle.flips}` : ''}`
    }
}
